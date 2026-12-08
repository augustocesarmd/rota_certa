import { createServer, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { esperar } from '../src/util/esperar.js';

// Um portal de mentira que imita as regras descobertas na investigação,
// para testar o cliente sem gastar requisições do portal real.

export interface RespostaFalsa {
  status: number;
  corpo?: unknown;
  html?: string;
  cabecalhos?: Record<string, string>;
  atrasoMs?: number;
}

export interface RequisicaoRegistrada {
  metodo: string;
  caminho: string;
  cabecalhos: IncomingHttpHeaders;
  corpo: string;
}

export const CREDENCIAIS = { login: 'empresa', senha: 'segredo' };
const COOKIE_RENOVACAO = 'rc_rt=renovacao-valida';

export function json(status: number, corpo: unknown, cabecalhos: Record<string, string> = {}) {
  return { status, corpo, cabecalhos };
}

export class PortalFalso {
  url = '';
  readonly requisicoes: RequisicaoRegistrada[] = [];
  /** Respostas forçadas para as próximas requisições de dados, em ordem. */
  private readonly respostasForcadas: RespostaFalsa[] = [];
  private tokenValido: string | null = null;
  private numeroDoToken = 0;
  renovacaoAceita = true;
  /** Versão do cabeçalho X-RC-Client que o portal aceita (o portal pode passar a exigir outra). */
  clienteExigido = 'portal-web/3.4.1';
  /** Validade do token em segundos, informada em `expira_em`. Nula: uma data já passada. */
  validadeDoTokenS: number | null = null;
  dados: (caminho: string) => unknown = () => ({ ok: true });

  private readonly servidor = createServer((requisicao, resposta) => {
    void this.atender(requisicao).then((r) => {
      resposta.writeHead(r.status, {
        'content-type': r.html !== undefined ? 'text/html' : 'application/json',
        ...r.cabecalhos,
      });
      resposta.end(r.html ?? (r.corpo === undefined ? '' : JSON.stringify(r.corpo)));
    });
  });

  async iniciar(): Promise<void> {
    await new Promise<void>((pronto) => this.servidor.listen(0, '127.0.0.1', pronto));
    const { port } = this.servidor.address() as AddressInfo;
    this.url = `http://127.0.0.1:${port}`;
  }

  async parar(): Promise<void> {
    this.servidor.closeAllConnections();
    await new Promise((fechado) => this.servidor.close(fechado));
  }

  forcarRespostas(...respostas: RespostaFalsa[]): void {
    this.respostasForcadas.push(...respostas);
  }

  /** Faz o token atual vencer, como acontece no portal real depois de uns 3 minutos. */
  vencerToken(): void {
    this.tokenValido = 'token-que-ninguem-tem';
  }

  quantas(caminho: string): number {
    return this.requisicoes.filter((r) => r.caminho.startsWith(caminho)).length;
  }

  private async atender(requisicao: IncomingMessage): Promise<RespostaFalsa> {
    const corpo = await lerCorpo(requisicao);
    const caminho = requisicao.url ?? '/';
    this.requisicoes.push({
      metodo: requisicao.method ?? 'GET',
      caminho,
      cabecalhos: requisicao.headers,
      corpo,
    });

    const resposta = this.responder(caminho, requisicao.headers, corpo);
    if (resposta.atrasoMs) await esperar(resposta.atrasoMs);
    return resposta;
  }

  private responder(
    caminho: string,
    cabecalhos: IncomingHttpHeaders,
    corpo: string,
  ): RespostaFalsa {
    if (cabecalhos['x-rc-client'] !== this.clienteExigido) {
      return json(400, { erro: 'cliente_nao_suportado' });
    }
    if (caminho === '/api/_/auth/sessao') {
      const { login, senha } = JSON.parse(corpo || '{}') as { login?: string; senha?: string };
      if (login !== CREDENCIAIS.login || senha !== CREDENCIAIS.senha) {
        return json(401, { erro: 'credenciais_invalidas' });
      }
      return this.emitirToken({ 'set-cookie': `${COOKIE_RENOVACAO}; HttpOnly; Path=/api/_/auth` });
    }
    if (caminho === '/api/_/auth/renovar') {
      const temCookie = (cabecalhos.cookie ?? '').includes(COOKIE_RENOVACAO);
      return this.renovacaoAceita && temCookie
        ? this.emitirToken()
        : json(401, { erro: 'sessao_invalida' });
    }

    const forcada = this.respostasForcadas.shift();
    if (forcada) return forcada;
    if (cabecalhos.authorization !== `Bearer ${this.tokenValido}`) {
      return json(401, { erro: 'token_expirado' });
    }
    return json(200, this.dados(caminho), { 'x-ratelimit-remaining': '19' });
  }

  private emitirToken(cabecalhos: Record<string, string> = {}): RespostaFalsa {
    this.numeroDoToken += 1;
    this.tokenValido = `token-${this.numeroDoToken}`;
    return json(
      200,
      {
        access_token: this.tokenValido,
        expira_em:
          this.validadeDoTokenS === null
            ? '2026-12-04T18:46:53-03:00'
            : new Date(Date.now() + this.validadeDoTokenS * 1000).toISOString(),
      },
      cabecalhos,
    );
  }
}

async function lerCorpo(requisicao: IncomingMessage): Promise<string> {
  let corpo = '';
  for await (const pedaco of requisicao) corpo += String(pedaco);
  return corpo;
}
