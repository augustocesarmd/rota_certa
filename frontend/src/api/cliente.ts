import type { z } from 'zod';

/** Erro de uma chamada à API; `status` 404 permite à tela mostrar "não encontrada". */
export class ErroApi extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
  ) {
    super(mensagem);
    this.name = 'ErroApi';
  }
}

/** Busca um JSON na API e valida o formato antes de entregá-lo à tela. */
export async function buscarJson<T>(
  caminho: string,
  esquema: z.ZodType<T>,
  sinal?: AbortSignal,
): Promise<T> {
  const resposta = await fetch(caminho, { signal: sinal ?? null });
  if (!resposta.ok) {
    throw new ErroApi(`A API respondeu ${resposta.status} em ${caminho}`, resposta.status);
  }
  return esquema.parse(await resposta.json());
}
