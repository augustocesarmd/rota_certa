import { z } from 'zod';
import { logger } from '../logger.js';
import type { ClientePortal } from './cliente-http.js';
import {
  esquemaEntrega,
  esquemaEntregaDetalhe,
  type Entrega,
  type EntregaDetalhe,
} from './esquemas.js';
import type { Prioridade } from './limitador.js';

// As duas perguntas que o coletor faz ao portal: a lista de entregas e o detalhe de uma.

const esquemaPagina = z.looseObject({
  itens: z.array(z.unknown()),
  pagina: z.number().int(),
  por_pagina: z.number().int(),
  total: z.number().int(),
  total_paginas: z.number().int(),
});

export type Ordenacao = 'atualizado_em' | '-atualizado_em' | '-criado_em';

export interface FiltroLista {
  pagina: number;
  porPagina: number;
  ordenar: Ordenacao;
  /** Data e hora com fuso (ISO 8601): só entregas alteradas a partir daí. */
  atualizadoDesde?: string;
}

export interface PaginaEntregas {
  entregas: Entrega[];
  pagina: number;
  /** O portal pode devolver menos itens por página do que o pedido: vale o que ele informa. */
  porPagina: number;
  total: number;
  totalPaginas: number;
}

export async function listarEntregas(
  cliente: ClientePortal,
  filtro: FiltroLista,
  prioridade: Prioridade,
): Promise<PaginaEntregas> {
  const parametros = new URLSearchParams({
    pagina: String(filtro.pagina),
    por_pagina: String(filtro.porPagina),
    ordenar: filtro.ordenar,
  });
  if (filtro.atualizadoDesde) parametros.set('atualizado_desde', filtro.atualizadoDesde);

  const resposta = await cliente.obterJson(`/api/_/v2/entregas?${parametros}`, prioridade);
  const pagina = esquemaPagina.parse(resposta);

  return {
    entregas: validarItens(pagina.itens),
    pagina: pagina.pagina,
    porPagina: pagina.por_pagina,
    total: pagina.total,
    totalPaginas: pagina.total_paginas,
  };
}

export async function buscarDetalhe(
  cliente: ClientePortal,
  codigoRastreio: string,
  prioridade: Prioridade,
): Promise<EntregaDetalhe> {
  const resposta = await cliente.obterJson(
    `/api/_/v2/entregas/${encodeURIComponent(codigoRastreio)}`,
    prioridade,
  );
  return esquemaEntregaDetalhe.parse(resposta);
}

/** Um item fora do formato esperado é registrado no log e pulado, sem derrubar a página inteira. */
function validarItens(itens: unknown[]): Entrega[] {
  const entregas: Entrega[] = [];
  for (const item of itens) {
    const resultado = esquemaEntrega.safeParse(item);
    if (resultado.success) {
      entregas.push(resultado.data);
    } else {
      logger.error(
        { item, problemas: resultado.error.issues.map((problema) => problema.path.join('.')) },
        'Entrega com formato inesperado ignorada',
      );
    }
  }
  return entregas;
}
