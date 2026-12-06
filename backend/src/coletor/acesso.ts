import { logger } from '../logger.js';
import type { ClientePortal } from '../portal/cliente-http.js';
import { consultarEstadoDaConta } from '../portal/conta.js';
import { ErroCredenciaisRecusadas } from '../portal/erros.js';

// O acesso ao portal tem prazo. Depois dele, insistir só gera erros (e o portal observa o que o
// coletor faz). O vigia pergunta ao portal, de tempos em tempos, se o acesso continua em vigor.
// Acesso encerrado ou credenciais recusadas: o coletor entra em pausa (não desliga) e confere de
// novo a cada intervalo. Se o acesso for reaberto (ex.: para a demonstração), ele retoma sozinho.

export const INTERVALO_CHECAGEM_ACESSO_MS = 5 * 60_000;
/** Se a pergunta falhar, não prova nada: tenta de novo em um minuto. */
const ESPERA_APOS_FALHA_MS = 60_000;

export class VigiaDoAcesso {
  private proximaChecagemEm = 0;
  private pausado = false;

  constructor(
    private readonly cliente: ClientePortal,
    private readonly intervaloMs = INTERVALO_CHECAGEM_ACESSO_MS,
    private readonly agora: () => number = Date.now,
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
      'Portal recusou as credenciais; coletor em pausa, tentando de novo a cada 5 minutos',
    );
  }

  /** Devolve true se o coletor pode consultar o portal agora. Só pergunta de tempos em tempos. */
  async podeConsultar(): Promise<boolean> {
    if (this.agora() < this.proximaChecagemEm) return !this.pausado;
    try {
      const conta = await consultarEstadoDaConta(this.cliente);
      this.proximaChecagemEm = this.agora() + this.intervaloMs;
      this.mudarPausa(
        conta.encerrado,
        'O portal informa que o acesso terminou; coletor em pausa até o acesso ser reaberto',
      );
      if (!conta.encerrado) logger.info({ fimEm: conta.fimEm }, 'Acesso ao portal em vigor');
    } catch (erro) {
      if (erro instanceof ErroCredenciaisRecusadas) {
        this.credenciaisRecusadas();
      } else {
        this.proximaChecagemEm = this.agora() + ESPERA_APOS_FALHA_MS;
        logger.warn(
          { motivo: erro instanceof Error ? erro.message : String(erro) },
          'Não foi possível conferir se o acesso ao portal continua em vigor',
        );
      }
    }
    return !this.pausado;
  }

  private mudarPausa(pausar: boolean, motivo: string): void {
    if (pausar && !this.pausado) logger.warn(motivo);
    if (!pausar && this.pausado) logger.info('Acesso ao portal liberado de novo; coletor retomado');
    this.pausado = pausar;
  }
}
