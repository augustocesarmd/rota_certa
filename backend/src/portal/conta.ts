import { z } from 'zod';
import type { ClientePortal } from './cliente-http.js';
import { ErroPortal } from './erros.js';

// Estado da conta no portal: é o que o próprio site consulta para saber se o acesso já acabou.
// A resposta traz outros campos (inclusive o link pessoal de envio do repositório):
// só lemos o que precisamos e nada mais é guardado ou registrado no log.

const esquemaConta = z.looseObject({
  encerrado: z.boolean(),
  fim_em: z.string().nullish(),
});

export interface EstadoDaConta {
  /** O período de acesso aos dados das entregas terminou. */
  encerrado: boolean;
  /** Quando o acesso termina (ISO 8601), se o portal informar. */
  fimEm: string | null;
}

export async function consultarEstadoDaConta(cliente: ClientePortal): Promise<EstadoDaConta> {
  const resposta = await cliente.obterJson('/api/_/conta/estado', 'sincronizacao');
  const leitura = esquemaConta.safeParse(resposta);
  if (!leitura.success) {
    throw new ErroPortal(`Estado da conta em formato inesperado: ${leitura.error.message}`);
  }
  return { encerrado: leitura.data.encerrado, fimEm: leitura.data.fim_em ?? null };
}
