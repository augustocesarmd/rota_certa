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

export function eStatusTemporario(status: number): boolean {
  return status >= 500 && status <= 504;
}
