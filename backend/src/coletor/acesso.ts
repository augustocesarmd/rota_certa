import { logger } from '../logger.js';
import type { ClientePortal } from '../portal/cliente-http.js';
import { consultarEstadoDaConta } from '../portal/conta.js';
import { ErroCredenciaisRecusadas } from '../portal/erros.js';

// O acesso ao portal tem prazo. Depois dele, insistir só gera erros (e o portal observa o que o
// coletor faz). O vigia pergunta ao portal, de tempos em tempos, se o acesso já acabou.

export const INTERVALO_CHECAGEM_ACESSO_MS = 5 * 60_000;
/** Se a pergunta falhar, não prova que o acesso acabou: tenta de novo em um minuto. */
const ESPERA_APOS_FALHA_MS = 60_000;

export class VigiaDoAcesso {
  private proximaChecagemEm = 0;

  constructor(
    private readonly cliente: ClientePortal,
    private readonly intervaloMs = INTERVALO_CHECAGEM_ACESSO_MS,
    private readonly agora: () => number = Date.now,
  ) {}

  /** Algo deu errado de um jeito que não é passageiro: confere o acesso na próxima oportunidade. */
  suspeitar(): void {
    this.proximaChecagemEm = 0;
  }

  /** Devolve true se o portal informa que o acesso acabou. Só pergunta de tempos em tempos. */
  async encerrou(): Promise<boolean> {
    if (this.agora() < this.proximaChecagemEm) return false;
    try {
      const conta = await consultarEstadoDaConta(this.cliente);
      this.proximaChecagemEm = this.agora() + this.intervaloMs;
      if (!conta.encerrado) logger.info({ fimEm: conta.fimEm }, 'Acesso ao portal em vigor');
      return conta.encerrado;
    } catch (erro) {
      if (erro instanceof ErroCredenciaisRecusadas) throw erro;
      this.proximaChecagemEm = this.agora() + ESPERA_APOS_FALHA_MS;
      logger.warn(
        { motivo: erro instanceof Error ? erro.message : String(erro) },
        'Não foi possível conferir se o acesso ao portal continua em vigor',
      );
      return false;
    }
  }
}
