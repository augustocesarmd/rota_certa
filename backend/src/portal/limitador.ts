import { logger } from '../logger.js';

// Controle do limite de requisições do portal: um balde de fichas (token bucket).
// Na investigação, o portal permitia rajadas de até 20 requisições e repunha 1 ficha a cada 3 s.
// Toda requisição de dados pede uma ficha aqui antes de sair, então o coletor não estoura o limite.
// Login e renovação da sessão ficam de fora (cerca de 1 chamada a cada 3 minutos; veja o README).
// O limite pode mudar: a cada resposta, o balde local se ajusta ao que o portal informa nos
// cabeçalhos x-ratelimit-limit (tamanho), x-ratelimit-remaining (fichas) e x-ratelimit-reset
// (segundos até encher).

export type Prioridade = 'sincronizacao' | 'historico';

export interface OpcoesLimitador {
  capacidade: number;
  intervaloRecargaMs: number;
  /** Fichas guardadas para a sincronização: o histórico só usa o que passar disso. */
  reservaSincronizacao: number;
}

/** O que o portal informa sobre o próprio balde em cada resposta (ausente = não informou). */
export interface EstadoDoLimite {
  limite?: number;
  restantes?: number;
  segundosAteEncher?: number;
}

/** Ritmo de reposição aceito, para um cabeçalho estranho não travar nem disparar o coletor. */
const RECARGA_MINIMA_MS = 200;
const RECARGA_MAXIMA_MS = 60_000;
/** Diferença a partir da qual o novo ritmo é adotado (evita trocar por arredondamento). */
const TOLERANCIA_RITMO = 0.1;

/** Valores medidos na investigação: o ponto de partida antes da primeira resposta do portal. */
export const LIMITE_DO_PORTAL: OpcoesLimitador = {
  capacidade: 20,
  intervaloRecargaMs: 3000,
  reservaSincronizacao: 2,
};

interface Pedido {
  prioridade: Prioridade;
  liberar: () => void;
}

export class Limitador {
  private capacidade: number;
  private intervaloRecargaMs: number;
  private fichas: number;
  private ultimaRecarga = Date.now();
  private pausadoAte = 0;
  private readonly fila: Pedido[] = [];
  private temporizador: NodeJS.Timeout | null = null;

  constructor(private readonly opcoes: OpcoesLimitador = LIMITE_DO_PORTAL) {
    this.capacidade = opcoes.capacidade;
    this.intervaloRecargaMs = opcoes.intervaloRecargaMs;
    this.fichas = opcoes.capacidade;
  }

  /** Espera até haver uma ficha disponível para esta prioridade e a consome. */
  adquirir(prioridade: Prioridade): Promise<void> {
    return new Promise((liberar) => {
      this.fila.push({ prioridade, liberar });
      this.processarFila();
    });
  }

  /**
   * Ajusta o balde local ao que o portal informou numa resposta.
   * - Tamanho: o do portal (`limite`).
   * - Ritmo: segundos até encher ÷ fichas que faltam (os dois vêm da mesma resposta).
   * - Fichas: só baixam até o valor do portal, nunca sobem por ele. O portal pode contar
   *   requisições que não passaram por aqui (o navegador aberto), e as que ainda estão em
   *   andamento já saíram do balde local, mas não da conta dele.
   */
  registrarEstado(estado: EstadoDoLimite): void {
    this.recarregar();
    const { limite, restantes, segundosAteEncher } = estado;
    if (limite !== undefined && limite > 0) this.ajustarCapacidade(limite);
    if (limite !== undefined && restantes !== undefined && segundosAteEncher !== undefined) {
      this.ajustarRitmo(limite - restantes, segundosAteEncher);
    }
    if (restantes !== undefined && restantes >= 0) this.fichas = Math.min(this.fichas, restantes);
    this.processarFila();
  }

  /** Para de liberar fichas por um tempo (ex.: o portal respondeu 429 com `Retry-After`). */
  pausar(ms: number): void {
    this.pausadoAte = Math.max(this.pausadoAte, Date.now() + ms);
    this.fichas = 0;
    this.processarFila();
  }

  private ajustarCapacidade(limite: number): void {
    if (limite === this.capacidade) return;
    logger.info(
      `Portal mudou o tamanho do limite: de ${this.capacidade} para ${limite} requisições seguidas; o coletor passa a usar ${limite}`,
    );
    this.capacidade = limite;
    this.fichas = Math.min(this.fichas, limite);
  }

  private ajustarRitmo(fichasQueFaltam: number, segundosAteEncher: number): void {
    if (fichasQueFaltam <= 0 || segundosAteEncher <= 0) return;
    const medido = (segundosAteEncher * 1000) / fichasQueFaltam;
    const ritmo = Math.min(RECARGA_MAXIMA_MS, Math.max(RECARGA_MINIMA_MS, medido));
    const diferenca = Math.abs(ritmo - this.intervaloRecargaMs) / this.intervaloRecargaMs;
    if (diferenca <= TOLERANCIA_RITMO) return;
    const emSegundos = (ms: number) =>
      (ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    logger.info(
      `Portal mudou o ritmo de reposição do limite: de 1 requisição a cada ${emSegundos(this.intervaloRecargaMs)} s para 1 a cada ${emSegundos(ritmo)} s; o coletor acompanha`,
    );
    this.intervaloRecargaMs = ritmo;
  }

  private recarregar(): void {
    const agora = Date.now();
    const repostas = (agora - this.ultimaRecarga) / this.intervaloRecargaMs;
    this.fichas = Math.min(this.capacidade, this.fichas + repostas);
    this.ultimaRecarga = agora;
  }

  private minimoPara(prioridade: Prioridade): number {
    return prioridade === 'historico' ? 1 + this.opcoes.reservaSincronizacao : 1;
  }

  /** Próximo pedido: sincronização na frente; dentro da mesma prioridade, por ordem de chegada. */
  private indiceDoProximo(): number {
    const sincronizacao = this.fila.findIndex((pedido) => pedido.prioridade === 'sincronizacao');
    return sincronizacao >= 0 ? sincronizacao : 0;
  }

  private processarFila(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = null;
    this.recarregar();

    while (this.fila.length > 0) {
      const indice = this.indiceDoProximo();
      const pedido = this.fila[indice];
      if (!pedido || !this.podeLiberar(pedido)) break;
      this.fila.splice(indice, 1);
      this.fichas -= 1;
      pedido.liberar();
    }

    if (this.fila.length > 0) this.agendarProximaTentativa();
  }

  private podeLiberar(pedido: Pedido): boolean {
    return Date.now() >= this.pausadoAte && this.fichas >= this.minimoPara(pedido.prioridade);
  }

  private agendarProximaTentativa(): void {
    const pedido = this.fila[this.indiceDoProximo()];
    if (!pedido) return;
    const faltam = Math.max(0, this.minimoPara(pedido.prioridade) - this.fichas);
    const esperaPorFicha = Math.ceil(faltam * this.intervaloRecargaMs);
    const esperaPorPausa = Math.max(0, this.pausadoAte - Date.now());
    const espera = Math.max(esperaPorFicha, esperaPorPausa, 1);
    this.temporizador = setTimeout(() => this.processarFila(), espera);
  }
}
