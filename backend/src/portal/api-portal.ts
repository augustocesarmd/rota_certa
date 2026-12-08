import { z } from 'zod';
import { logger } from '../logger.js';
import type { ClientePortal } from './cliente-http.js';
import { ErroPortal } from './erros.js';
import { lerDetalhe, lerEntrega, type Entrega, type EntregaDetalhe } from './esquemas.js';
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
  /** Data e hora com fuso (ISO 8601): só entregas alteradas a partir daí, contando o minuto inteiro. */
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
  if (filtro.atualizadoDesde) {
    parametros.set('atualizado_desde', paraFormatoDoFiltro(filtro.atualizadoDesde));
  }

  const resposta = await cliente.obterJson(`/api/_/v2/entregas?${parametros}`, prioridade);
  const leitura = esquemaPagina.safeParse(resposta);
  if (!leitura.success) {
    throw new ErroPortal(`Página da lista em formato inesperado: ${leitura.error.message}`);
  }
  const pagina = leitura.data;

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
  const leitura = lerDetalhe(resposta);
  if (!leitura.sucesso) {
    throw new ErroPortal(
      `Detalhe de ${codigoRastreio} em formato inesperado (campos: ${leitura.problemas.join(', ')})`,
    );
  }
  return leitura.dados;
}

const FORMATO_DO_FILTRO = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/**
 * Converte uma data ISO para o formato que o próprio site manda no filtro:
 * horário de Brasília, sem fuso e sem segundos (ex.: "2026-12-04T18:30").
 * Cortar os segundos só pode trazer entregas a mais, nunca a menos; o upsert resolve as repetidas.
 */
export function paraFormatoDoFiltro(dataIso: string): string {
  return FORMATO_DO_FILTRO.format(new Date(dataIso)).replace(' ', 'T');
}

/** Um item fora do formato esperado é registrado no log e pulado, sem derrubar a página inteira. */
function validarItens(itens: unknown[]): Entrega[] {
  const entregas: Entrega[] = [];
  for (const item of itens) {
    const leitura = lerEntrega(item);
    if (leitura.sucesso) {
      entregas.push(leitura.dados);
    } else {
      logger.error(
        { item, problemas: leitura.problemas },
        'Uma entrega veio sem dados essenciais e foi ignorada; as outras seguem normalmente',
      );
    }
  }
  return entregas;
}
