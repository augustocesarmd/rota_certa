// Controle do limite de requisições do portal: um balde de fichas (token bucket).
// O portal permite rajadas de até 20 requisições e repõe 1 ficha a cada 3 segundos.
// Toda requisição pede uma ficha aqui antes de sair, então o coletor nunca estoura o limite.

export type Prioridade = 'sincronizacao' | 'historico';

export interface OpcoesLimitador {
  capacidade: number;
  intervaloRecargaMs: number;
  /** Fichas guardadas para a sincronização: o histórico só usa o que passar disso. */
  reservaSincronizacao: number;
}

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
  private fichas: number;
  private ultimaRecarga = Date.now();
  private pausadoAte = 0;
  private readonly fila: Pedido[] = [];
  private temporizador: NodeJS.Timeout | null = null;

  constructor(private readonly opcoes: OpcoesLimitador = LIMITE_DO_PORTAL) {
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
   * Ajusta a contagem local pelo `x-ratelimit-remaining` do portal.
   * Fica com o menor dos dois valores: o portal pode estar contando
   * requisições que não passaram por aqui (o navegador aberto, por exemplo).
   */
  registrarRestantes(restantes: number): void {
    this.recarregar();
    this.fichas = Math.min(this.fichas, restantes);
  }

  /** Para de liberar fichas por um tempo (ex.: o portal respondeu 429 com `Retry-After`). */
  pausar(ms: number): void {
    this.pausadoAte = Math.max(this.pausadoAte, Date.now() + ms);
    this.fichas = 0;
    this.processarFila();
  }

  private recarregar(): void {
    const agora = Date.now();
    const repostas = (agora - this.ultimaRecarga) / this.opcoes.intervaloRecargaMs;
    this.fichas = Math.min(this.opcoes.capacidade, this.fichas + repostas);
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
    const esperaPorFicha = Math.ceil(faltam * this.opcoes.intervaloRecargaMs);
    const esperaPorPausa = Math.max(0, this.pausadoAte - Date.now());
    const espera = Math.max(esperaPorFicha, esperaPorPausa, 1);
    this.temporizador = setTimeout(() => this.processarFila(), espera);
  }
}
