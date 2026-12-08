/** Erro que tentar de novo não resolve (ex.: 404, credenciais erradas). */
export class ErroPortal extends Error {
  constructor(
    mensagem: string,
    readonly status?: number,
  ) {
    super(mensagem);
    this.name = 'ErroPortal';
  }
}

/** Falha passageira (portal instável, fora do ar, lento): vale tentar de novo depois. */
export class ErroTemporario extends ErroPortal {
  constructor(mensagem: string, status?: number) {
    super(mensagem, status);
    this.name = 'ErroTemporario';
  }
}

/**
 * O portal recusou o login (usuário ou senha errados, ou o acesso acabou).
 * Tentar de novo só repete o erro (e pode bloquear a conta): o coletor para de consultar o portal.
 */
export class ErroCredenciaisRecusadas extends ErroPortal {
  constructor(mensagem: string, status?: number) {
    super(mensagem, status);
    this.name = 'ErroCredenciaisRecusadas';
  }
}

export function eStatusTemporario(status: number): boolean {
  return status >= 500 && status <= 504;
}

const SIGNIFICADO_DO_STATUS: Record<number, string> = {
  400: 'o portal recusou o pedido como inválido',
  401: 'o portal não reconheceu a sessão',
  403: 'o portal negou o acesso',
  404: 'não existe no portal',
  429: 'limite de requisições atingido',
  500: 'erro interno do portal',
  502: 'o portal não conseguiu falar com o próprio servidor',
  503: 'portal indisponível no momento',
  504: 'o portal demorou demais para responder',
};

/** "503: portal indisponível no momento", para o log dizer o que o código significa. */
export function explicarStatus(status: number): string {
  return `${status}: ${SIGNIFICADO_DO_STATUS[status] ?? 'resposta inesperada do portal'}`;
}
