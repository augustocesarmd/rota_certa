import { logger } from '../logger.js';
import { esperar } from '../util/esperar.js';
import { ErroPortal, ErroTemporario, eStatusTemporario, explicarStatus } from './erros.js';
import type { EstadoDoLimite, Limitador, Prioridade } from './limitador.js';
import type { Sessao } from './sessao.js';

// Toda requisição ao portal passa por aqui. Para cada uma:
// 1. garante a sessão e pede uma ficha ao limitador;
// 2. faz a requisição com timeout;
// 3. conforme a resposta: devolve os dados, renova a sessão, espera o limite,
//    espera a manutenção acabar ou tenta de novo com backoff.

export interface OpcoesCliente {
  baseUrl: string;
  timeoutMs: number;
  /** Quantas falhas temporárias seguidas antes de desistir desta requisição. */
  maxFalhas: number;
  backoffBaseMs: number;
  backoffMaximoMs: number;
  esperaManutencaoMs: number;
}

export const OPCOES_PADRAO_CLIENTE: Omit<OpcoesCliente, 'baseUrl'> = {
  timeoutMs: 15_000,
  maxFalhas: 6,
  backoffBaseMs: 1_000,
  backoffMaximoMs: 30_000,
  esperaManutencaoMs: 30_000,
};

const MAX_TROCAS_DE_SESSAO = 3;

type Desfecho =
  | { tipo: 'sucesso'; dados: unknown }
  | { tipo: 'token_expirado' }
  | { tipo: 'nao_autorizado' }
  | { tipo: 'limite'; esperaMs: number }
  | { tipo: 'manutencao' }
  | { tipo: 'temporario'; motivo: string }
  | { tipo: 'definitivo'; status: number; motivo: string };

export class ClientePortal {
  constructor(
    private readonly opcoes: OpcoesCliente,
    private readonly sessao: Sessao,
    private readonly limitador: Limitador,
  ) {}

  /** Faz um GET no portal e devolve o JSON, tentando de novo enquanto a falha for passageira. */
  async obterJson(caminho: string, prioridade: Prioridade): Promise<unknown> {
    let falhas = 0;
    let trocasDeSessao = 0;
    for (;;) {
      const desfecho = await this.tentar(caminho, prioridade);
      switch (desfecho.tipo) {
        case 'sucesso':
          return desfecho.dados;
        case 'token_expirado':
        case 'nao_autorizado':
          // Protege contra um laço infinito se o portal recusar até a sessão recém-criada.
          trocasDeSessao += 1;
          if (trocasDeSessao > MAX_TROCAS_DE_SESSAO) {
            throw new ErroPortal(`Portal recusou a sessão repetidamente em ${caminho}`, 401);
          }
          continue;
        case 'limite':
          logger.warn(
            { caminho, esperaMs: desfecho.esperaMs },
            `Limite de requisições atingido (429): o portal pediu para esperar ${segundos(desfecho.esperaMs)}; o coletor espera e continua de onde parou`,
          );
          this.limitador.pausar(desfecho.esperaMs);
          continue;
        case 'manutencao':
          logger.warn(
            { caminho, esperaMs: this.opcoes.esperaManutencaoMs },
            `Portal em manutenção programada (503 com página HTML): nova tentativa em ${segundos(this.opcoes.esperaManutencaoMs)}, sem contar como falha`,
          );
          await esperar(this.opcoes.esperaManutencaoMs);
          continue;
        case 'temporario':
          falhas += 1;
          await this.esperarAntesDeTentarDeNovo(caminho, falhas, desfecho.motivo);
          continue;
        case 'definitivo':
          throw new ErroPortal(`${desfecho.motivo} em ${caminho}`, desfecho.status);
      }
    }
  }

  private async tentar(caminho: string, prioridade: Prioridade): Promise<Desfecho> {
    try {
      await this.sessao.garantirLogin();
      await this.limitador.adquirir(prioridade);
      const tokenUsado = this.sessao.tokenAtual;
      const resposta = await this.requisitar(caminho);
      const desfecho = await interpretarResposta(resposta);

      if (desfecho.tipo === 'token_expirado') await this.sessao.tratarTokenExpirado(tokenUsado);
      if (desfecho.tipo === 'nao_autorizado') await this.sessao.entrarDeNovo();
      return desfecho;
    } catch (erro) {
      if (erro instanceof ErroTemporario) return { tipo: 'temporario', motivo: erro.message };
      throw erro;
    }
  }

  private async requisitar(caminho: string): Promise<Response> {
    let resposta: Response;
    try {
      resposta = await fetch(new URL(caminho, this.opcoes.baseUrl), {
        headers: this.sessao.cabecalhos(),
        signal: AbortSignal.timeout(this.opcoes.timeoutMs),
      });
    } catch (erro) {
      const motivo =
        erro instanceof DOMException && erro.name === 'TimeoutError'
          ? `o portal não respondeu em ${segundos(this.opcoes.timeoutMs)}`
          : `falha de rede ao falar com o portal: ${String(erro)}`;
      throw new ErroTemporario(motivo);
    }

    this.limitador.registrarEstado(lerEstadoDoLimite(resposta.headers));
    return resposta;
  }

  /** Backoff exponencial com jitter: 1 s, 2 s, 4 s... com um sorteio para não sincronizar tentativas. */
  private async esperarAntesDeTentarDeNovo(
    caminho: string,
    falhas: number,
    motivo: string,
  ): Promise<void> {
    if (falhas >= this.opcoes.maxFalhas) {
      throw new ErroTemporario(
        `Portal indisponível após ${falhas} tentativas em ${caminho}: ${motivo}`,
      );
    }
    const teto = Math.min(
      this.opcoes.backoffMaximoMs,
      this.opcoes.backoffBaseMs * 2 ** (falhas - 1),
    );
    const esperaMs = Math.round(teto / 2 + Math.random() * (teto / 2));
    logger.warn(
      { caminho },
      `Portal instável (${motivo}): nova tentativa em ${segundos(esperaMs)} (tentativa ${falhas} de ${this.opcoes.maxFalhas}); nada foi perdido`,
    );
    await esperar(esperaMs);
  }
}

async function interpretarResposta(resposta: Response): Promise<Desfecho> {
  if (resposta.ok) {
    try {
      return { tipo: 'sucesso', dados: await resposta.json() };
    } catch {
      return {
        tipo: 'temporario',
        motivo: 'o portal mandou uma resposta incompleta (JSON inválido)',
      };
    }
  }

  const tipoDeConteudo = resposta.headers.get('content-type') ?? '';
  if (resposta.status === 503 && tipoDeConteudo.includes('text/html'))
    return { tipo: 'manutencao' };

  const codigoDoErro = await lerCodigoDoErro(resposta);
  if (resposta.status === 401) {
    return codigoDoErro === 'token_expirado'
      ? { tipo: 'token_expirado' }
      : { tipo: 'nao_autorizado' };
  }
  if (resposta.status === 429) {
    const segundos = Number(resposta.headers.get('retry-after'));
    return {
      tipo: 'limite',
      esperaMs: Number.isFinite(segundos) && segundos > 0 ? segundos * 1000 : 3000,
    };
  }
  const motivo = `${explicarStatus(resposta.status)}${codigoDoErro ? ` [${codigoDoErro}]` : ''}`;
  if (eStatusTemporario(resposta.status)) return { tipo: 'temporario', motivo };
  return { tipo: 'definitivo', status: resposta.status, motivo };
}

/** Lê os cabeçalhos de limite; um cabeçalho ausente ou que não é número fica de fora. */
export function lerEstadoDoLimite(cabecalhos: Headers): EstadoDoLimite {
  const numero = (nome: string) => {
    const texto = cabecalhos.get(nome);
    const valor = texto === null ? Number.NaN : Number(texto);
    return Number.isFinite(valor) ? valor : undefined;
  };
  const estado: EstadoDoLimite = {};
  const limite = numero('x-ratelimit-limit');
  const restantes = numero('x-ratelimit-remaining');
  const segundosAteEncher = numero('x-ratelimit-reset');
  if (limite !== undefined) estado.limite = limite;
  if (restantes !== undefined) estado.restantes = restantes;
  if (segundosAteEncher !== undefined) estado.segundosAteEncher = segundosAteEncher;
  return estado;
}

/** Lê o campo `erro` do corpo `{ "erro": "...", "mensagem": "..." }`, se houver. */
async function lerCodigoDoErro(resposta: Response): Promise<string | null> {
  try {
    const corpo: unknown = await resposta.json();
    if (typeof corpo === 'object' && corpo !== null && 'erro' in corpo) {
      return typeof corpo.erro === 'string' ? corpo.erro : null;
    }
  } catch {
    // Corpo vazio ou que não é JSON: o status já diz o suficiente.
    return null;
  }
  return null;
}

/** 740 vira "0,7 s"; 30000 vira "30 s". */
function segundos(ms: number): string {
  return `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
}
