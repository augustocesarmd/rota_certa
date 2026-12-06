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
