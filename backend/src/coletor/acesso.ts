import { logger } from '../logger.js';
import type { ClientePortal } from '../portal/cliente-http.js';
import { listarEntregas } from '../portal/api-portal.js';
import { consultarEstadoDaConta } from '../portal/conta.js';
import { ErroCredenciaisRecusadas, ErroTemporario } from '../portal/erros.js';

// O acesso ao portal tem prazo. Depois dele, insistir só gera erros (e o portal observa o que o
// coletor faz). O vigia pergunta ao portal, de tempos em tempos, se o acesso continua em vigor.
// Acesso encerrado ou credenciais recusadas: o coletor entra em pausa (não desliga) e confere de
// novo a cada intervalo. Se o acesso for reaberto (ex.: para a demonstração), ele retoma sozinho.
// O aviso "encerrado" não basta para parar: o portal pode reabrir os dados sem mudar esse aviso.
// Por isso, antes de pausar, o vigia pede uma entrega; se os dados responderem, o coletor segue.

export const INTERVALO_CHECAGEM_ACESSO_MS = 5 * 60_000;
/** Se a pergunta falhar, não prova nada: tenta de novo em um minuto. */
const ESPERA_APOS_FALHA_MS = 60_000;

/** Pede o mínimo possível ao portal (uma entrega) só para saber se os dados ainda respondem. */
export async function sondarDados(cliente: ClientePortal): Promise<void> {
  await listarEntregas(
    cliente,
    { pagina: 1, porPagina: 1, ordenar: '-atualizado_em' },
    'sincronizacao',
  );
}

export class VigiaDoAcesso {
  private proximaChecagemEm = 0;
  private pausado = false;

  constructor(
    private readonly cliente: ClientePortal,
    private readonly intervaloMs = INTERVALO_CHECAGEM_ACESSO_MS,
    private readonly agora: () => number = Date.now,
    private readonly sondar: (cliente: ClientePortal) => Promise<void> = sondarDados,
  ) {}

  /** O coletor deve ficar parado (acesso encerrado ou credenciais recusadas). */
  get emPausa(): boolean {
    return this.pausado;
  }

  /** Algo deu errado de um jeito que não é passageiro: confere o acesso na próxima oportunidade. */
  suspeitar(): void {
    if (!this.pausado) this.proximaChecagemEm = 0;
  }

  /** Um laço recebeu "credenciais recusadas": pausa e só tenta de novo no próximo intervalo. */
  credenciaisRecusadas(): void {
    this.proximaChecagemEm = this.agora() + this.intervaloMs;
    this.mudarPausa(
      true,
      'O portal recusou o usuário ou a senha do .env; coletor em pausa, sem insistir, tentando de novo a cada 5 minutos',
    );
  }

  /** Devolve true se o coletor pode consultar o portal agora. Só pergunta de tempos em tempos. */
  async podeConsultar(): Promise<boolean> {
    if (this.agora() < this.proximaChecagemEm) return !this.pausado;
    try {
      const conta = await consultarEstadoDaConta(this.cliente);
      this.proximaChecagemEm = this.agora() + this.intervaloMs;
      if (!conta.encerrado) {
        this.mudarPausa(false, '');
        logger.info(
          { fimEm: conta.fimEm },
          'Acesso ao portal em vigor: o coletor segue normalmente',
        );
      } else if (await this.dadosRespondem()) {
        this.mudarPausa(false, '');
        logger.warn(
          { fimEm: conta.fimEm },
          'O portal diz que o acesso terminou, mas os dados continuam respondendo; o coletor segue trabalhando',
        );
      } else {
        this.mudarPausa(
          true,
          'O portal informa que o acesso terminou e os dados não respondem; coletor em pausa, conferindo de novo a cada 5 minutos',
        );
      }
    } catch (erro) {
      if (erro instanceof ErroCredenciaisRecusadas) {
        this.credenciaisRecusadas();
      } else {
        this.proximaChecagemEm = this.agora() + ESPERA_APOS_FALHA_MS;
        logger.warn(
          { motivo: erro instanceof Error ? erro.message : String(erro) },
          'Não foi possível conferir se o acesso continua em vigor (isso não prova que acabou); nova conferência em 1 minuto',
        );
      }
    }
    return !this.pausado;
  }

  /**
   * Os dados respondem mesmo com o acesso marcado como encerrado? Uma instabilidade não prova
   * nada: nesse caso o estado atual é mantido até a próxima checagem.
   */
  private async dadosRespondem(): Promise<boolean> {
    try {
      await this.sondar(this.cliente);
      return true;
    } catch (erro) {
      if (erro instanceof ErroTemporario) return !this.pausado;
      if (erro instanceof ErroCredenciaisRecusadas) throw erro;
      return false;
    }
  }

  private mudarPausa(pausar: boolean, motivo: string): void {
    if (pausar && !this.pausado) logger.warn(motivo);
    if (!pausar && this.pausado) {
      logger.info('Acesso ao portal liberado de novo: o coletor voltou a sincronizar');
    }
    this.pausado = pausar;
  }
}
