import { z } from 'zod';
import { logger } from '../logger.js';
import {
  ErroCredenciaisRecusadas,
  ErroPortal,
  ErroTemporario,
  eStatusTemporario,
} from './erros.js';

// Sessão com o portal, no mesmo formato que o próprio site usa:
// - o login devolve um token curto (cerca de 3 minutos) e grava um cookie de renovação;
// - quando o token vence, o cookie troca por um token novo, sem mandar a senha de novo;
// - se até a renovação falhar, faz login completo outra vez.
// O cookie de renovação (rc_rt, válido por 8 horas e trocado a cada renovação) tem
// Path=/api/_/auth: como o navegador faz, só o mandamos nas chamadas de autenticação.
// Diferente do site, o token é renovado um pouco antes de vencer (o portal informa `expira_em`):
// esperar o 401 gastaria uma requisição do limite a cada ~3 minutos. O 401 continua tratado.

/** O portal recusa requisições sem este cabeçalho (erro 400 "cliente_nao_suportado"). */
/** Valor padrão do cabeçalho X-RC-Client, o mesmo que o site manda (pode vir do .env). */
export const IDENTIFICACAO_DO_CLIENTE = 'portal-web/3.4.1';

const esquemaToken = z.looseObject({
  access_token: z.string().min(1),
  expira_em: z.string().optional(),
});

/** Renova quando faltar isto para o token vencer. */
const FOLGA_RENOVACAO_MS = 15_000;

export interface OpcoesSessao {
  baseUrl: string;
  login: string;
  senha: string;
  timeoutMs: number;
  /** Valor do cabeçalho X-RC-Client (padrão: IDENTIFICACAO_DO_CLIENTE). */
  identificacaoCliente?: string;
}

interface CookieGuardado {
  valor: string;
  /** Atributo Path do cookie: ele só acompanha requisições a endereços que começam por isto. */
  caminho: string;
}

export class Sessao {
  private token: string | null = null;
  /** Quando o token vence, no relógio local (nulo: o portal não informou). */
  private venceEm: number | null = null;
  private readonly cookies = new Map<string, CookieGuardado>();
  private renovacaoEmAndamento: Promise<void> | null = null;

  constructor(private readonly opcoes: OpcoesSessao) {}

  get tokenAtual(): string | null {
    return this.token;
  }

  /** Cabeçalhos que acompanham toda requisição de dados ao portal (os cookies vão só na autenticação). */
  cabecalhos(): Record<string, string> {
    const cabecalhos: Record<string, string> = {
      'X-RC-Client': this.opcoes.identificacaoCliente ?? IDENTIFICACAO_DO_CLIENTE,
      Accept: 'application/json',
    };
    if (this.token) cabecalhos.Authorization = `Bearer ${this.token}`;
    return cabecalhos;
  }

  /** Garante um token válido: faz login se não houver e renova se estiver para vencer. */
  async garantirLogin(): Promise<void> {
    if (!this.token) {
      await this.obterNovoToken();
      return;
    }
    if (this.venceEm === null || Date.now() < this.venceEm - FOLGA_RENOVACAO_MS) return;
    try {
      await this.obterNovoToken();
    } catch (erro) {
      // O token atual ainda vale alguns segundos; se vencer, o 401 leva a uma nova tentativa.
      if (!(erro instanceof ErroTemporario)) throw erro;
      logger.warn(
        { motivo: erro.message },
        'Não deu para renovar o token antes de vencer (portal instável); seguindo com o token atual, que ainda vale alguns segundos',
      );
    }
  }

  /**
   * Chamado quando uma requisição recebe "token expirado".
   * Se outra requisição já trocou o token nesse meio-tempo, não faz nada.
   */
  async tratarTokenExpirado(tokenUsado: string | null): Promise<void> {
    if (this.token !== tokenUsado) return;
    await this.obterNovoToken();
  }

  /** Descarta tudo e faz login completo (ex.: 401 que não é de token expirado). */
  async entrarDeNovo(): Promise<void> {
    this.token = null;
    this.venceEm = null;
    this.cookies.clear();
    await this.obterNovoToken();
  }

  /**
   * Uma única troca de token por vez: se várias requisições pedirem ao mesmo tempo,
   * todas esperam a mesma troca em vez de cada uma fazer a sua.
   */
  private obterNovoToken(): Promise<void> {
    this.renovacaoEmAndamento ??= this.renovarOuEntrar().finally(() => {
      this.renovacaoEmAndamento = null;
    });
    return this.renovacaoEmAndamento;
  }

  private async renovarOuEntrar(): Promise<void> {
    if (this.cookies.size > 0 && (await this.renovar())) return;
    await this.entrar();
  }

  private async renovar(): Promise<boolean> {
    const resposta = await this.enviar('/api/_/auth/renovar');
    if (eStatusTemporario(resposta.status)) {
      throw new ErroTemporario('Portal instável ao renovar a sessão', resposta.status);
    }
    if (!resposta.ok) {
      logger.warn(
        { status: resposta.status },
        'O portal recusou a renovação da sessão; fazendo login completo de novo com usuário e senha',
      );
      return false;
    }
    await this.guardarToken(resposta);
    logger.info('Sessão renovada: o token de acesso foi trocado por um novo antes de vencer');
    return true;
  }

  private async entrar(): Promise<void> {
    const resposta = await this.enviar('/api/_/auth/sessao', {
      login: this.opcoes.login,
      senha: this.opcoes.senha,
    });
    if (!resposta.ok) {
      const mensagem = `Login no portal falhou (status ${resposta.status})`;
      if (eStatusTemporario(resposta.status)) throw new ErroTemporario(mensagem, resposta.status);
      if (resposta.status === 401 || resposta.status === 403) {
        throw new ErroCredenciaisRecusadas(mensagem, resposta.status);
      }
      throw new ErroPortal(mensagem, resposta.status);
    }
    await this.guardarToken(resposta);
    logger.info('Login no portal feito: sessão nova aberta com o usuário do .env');
  }

  private async guardarToken(resposta: Response): Promise<void> {
    const dados = esquemaToken.parse(await resposta.json());
    this.token = dados.access_token;
    this.venceEm = calcularVencimento(dados.expira_em, resposta.headers.get('date'));
  }

  private async enviar(caminho: string, corpo?: object): Promise<Response> {
    // Igual ao site: a renovação leva o token vencido e o cookie; o login vai sem token.
    const cabecalhos = this.cabecalhos();
    const cookie = this.cookiesPara(caminho);
    if (cookie) cabecalhos.Cookie = cookie;
    if (corpo) {
      delete cabecalhos.Authorization;
      cabecalhos['Content-Type'] = 'application/json';
    }

    let resposta: Response;
    try {
      resposta = await fetch(new URL(caminho, this.opcoes.baseUrl), {
        method: 'POST',
        headers: cabecalhos,
        body: corpo ? JSON.stringify(corpo) : null,
        signal: AbortSignal.timeout(this.opcoes.timeoutMs),
      });
    } catch (erro) {
      throw new ErroTemporario(`Sem resposta do portal em ${caminho}: ${String(erro)}`);
    }
    this.guardarCookies(resposta);
    return resposta;
  }

  /** Cookies cujo Path cobre este endereço, no formato do cabeçalho Cookie. */
  private cookiesPara(caminho: string): string {
    return [...this.cookies]
      .filter(([, cookie]) => caminho.startsWith(cookie.caminho))
      .map(([nome, cookie]) => `${nome}=${cookie.valor}`)
      .join('; ');
  }

  private guardarCookies(resposta: Response): void {
    for (const cookie of resposta.headers.getSetCookie()) {
      const [par = '', ...atributos] = cookie.split(';');
      const separador = par.indexOf('=');
      if (separador <= 0) continue;
      const caminho = atributos
        .map((atributo) => atributo.trim())
        .find((atributo) => atributo.toLowerCase().startsWith('path='));
      this.cookies.set(par.slice(0, separador).trim(), {
        valor: par.slice(separador + 1).trim(),
        caminho: caminho ? caminho.slice('path='.length) : '/',
      });
    }
  }
}

/**
 * Converte o `expira_em` do portal para o relógio local. A validade é medida contra a hora do
 * próprio portal (cabeçalho Date), para não depender de os dois relógios estarem acertados.
 * Validade ausente, ilegível ou curta demais: nulo (fica valendo só a renovação pelo 401).
 */
export function calcularVencimento(expiraEm: string | undefined, dataDoPortal: string | null) {
  if (!expiraEm) return null;
  const vencimento = Date.parse(expiraEm);
  const agoraNoPortal = dataDoPortal ? Date.parse(dataDoPortal) : Date.now();
  const validadeMs = vencimento - (Number.isNaN(agoraNoPortal) ? Date.now() : agoraNoPortal);
  if (Number.isNaN(validadeMs) || validadeMs <= 2 * FOLGA_RENOVACAO_MS) return null;
  return Date.now() + validadeMs;
}
