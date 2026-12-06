import type { Banco } from './conexao.js';
import { CHAVE_DO_CURSOR } from './repositorio-entregas.js';

// Consultas de leitura usadas pela API (e pela tela). Ficam separadas do repositório de escrita:
// quem grava é só o coletor; quem lê é só a API.

export interface FiltroConsulta {
  status?: string | undefined;
  busca?: string | undefined;
  pagina: number;
  porPagina: number;
}

const PENDENTE = '(historico_versao IS NULL OR historico_versao < atualizado_em)';

const COLUNAS_DA_LISTA = `
  codigo_rastreio, nota_fiscal, pedido_cliente,
  destinatario_nome, destinatario_cidade, destinatario_uf,
  origem_cidade, origem_uf, status, previsao_entrega, entregue_em, atualizado_em,
  ${PENDENTE} AS historico_pendente`;

// Campos do portal que já têm coluna própria; o resto aparece em `outros_campos`.
const CAMPOS_CONHECIDOS = new Set([
  'codigo_rastreio',
  'nota_fiscal',
  'pedido_cliente',
  'destinatario',
  'origem',
  'peso_kg',
  'volumes',
  'valor_mercadoria',
  'valor_frete',
  'status',
  'previsao_entrega',
  'previsao',
  'entregue_em',
  'criado_em',
  'atualizado_em',
  'ultima_ocorrencia',
]);

/** Escapa os curingas do LIKE, para que "%" digitado na busca seja procurado como texto. */
function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (caractere) => `\\${caractere}`);
}

function montarFiltro(filtro: FiltroConsulta): { onde: string; parametros: unknown[] } {
  const condicoes: string[] = [];
  const parametros: unknown[] = [];
  if (filtro.status) {
    parametros.push(filtro.status);
    condicoes.push(`status = $${parametros.length}`);
  }
  if (filtro.busca) {
    parametros.push(`%${escaparLike(filtro.busca)}%`);
    const termo = `$${parametros.length}`;
    condicoes.push(
      `(codigo_rastreio ILIKE ${termo} OR nota_fiscal ILIKE ${termo}
        OR pedido_cliente ILIKE ${termo} OR destinatario_nome ILIKE ${termo})`,
    );
  }
  return { onde: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', parametros };
}

export async function consultarEntregas(banco: Banco, filtro: FiltroConsulta) {
  const { onde, parametros } = montarFiltro(filtro);
  const contagem = await banco.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM entregas ${onde}`,
    parametros,
  );
  const total = contagem.rows[0]?.total ?? 0;

  const { rows } = await banco.query(
    `SELECT ${COLUNAS_DA_LISTA} FROM entregas ${onde}
      ORDER BY atualizado_em DESC, codigo_rastreio
      LIMIT $${parametros.length + 1} OFFSET $${parametros.length + 2}`,
    [...parametros, filtro.porPagina, (filtro.pagina - 1) * filtro.porPagina],
  );

  return {
    itens: rows,
    pagina: filtro.pagina,
    por_pagina: filtro.porPagina,
    total,
    total_paginas: Math.max(1, Math.ceil(total / filtro.porPagina)),
  };
}

interface LinhaDetalhe {
  peso_kg: string | null;
  valor_mercadoria: string | null;
  valor_frete: string | null;
  dados_portal: Record<string, unknown>;
  [coluna: string]: unknown;
}

function numeroOuNulo(valor: string | null): number | null {
  return valor === null ? null : Number(valor);
}

/**
 * Detalhe de uma entrega com o histórico completo, ou null se não existir.
 * Se o histórico ainda não foi buscado, deixa um pedido de prioridade no banco: o coletor
 * (único que fala com o portal) busca essa entrega antes das outras da fila.
 */
export async function consultarEntrega(banco: Banco, codigo: string) {
  await banco.query(
    `UPDATE entregas SET historico_pedido_em = now()
      WHERE codigo_rastreio = $1 AND ${PENDENTE} AND historico_pedido_em IS NULL`,
    [codigo],
  );
  const { rows } = await banco.query<LinhaDetalhe>(
    `SELECT *, ${PENDENTE} AS historico_pendente FROM entregas WHERE codigo_rastreio = $1`,
    [codigo],
  );
  const linha = rows[0];
  if (!linha) return null;

  const historico = await banco.query(
    `SELECT tipo, descricao, local, ocorrido_em FROM ocorrencias
      WHERE codigo_rastreio = $1 ORDER BY ocorrido_em, ordem`,
    [codigo],
  );

  const {
    dados_portal: dadosPortal,
    historico_versao: _versao,
    historico_pedido_em: _pedido,
    ...colunas
  } = linha;
  return {
    ...colunas,
    peso_kg: numeroOuNulo(linha.peso_kg),
    valor_mercadoria: numeroOuNulo(linha.valor_mercadoria),
    valor_frete: numeroOuNulo(linha.valor_frete),
    // Informações que o portal passou a mandar e que não têm coluna própria (ex.: canal_venda).
    outros_campos: Object.fromEntries(
      Object.entries(dadosPortal).filter(([campo]) => !CAMPOS_CONHECIDOS.has(campo)),
    ),
    ocorrencias: historico.rows,
  };
}

/** Números gerais para a tela: total, contagem por status e andamento da sincronização. */
export async function resumirParaTela(banco: Banco) {
  const geral = await banco.query<{
    total: number;
    historicos_pendentes: number;
    ultima_gravacao: Date | null;
  }>(
    `SELECT count(*)::int AS total,
            (count(*) FILTER (WHERE ${PENDENTE}))::int AS historicos_pendentes,
            max(sincronizado_em) AS ultima_gravacao
       FROM entregas`,
  );
  const porStatus = await banco.query<{ status: string; quantidade: number }>(
    'SELECT status, count(*)::int AS quantidade FROM entregas GROUP BY status ORDER BY status',
  );
  const sincronizacao = await banco.query<{ atualizado_em: Date }>(
    'SELECT atualizado_em FROM estado_sincronizacao WHERE chave = $1',
    [CHAVE_DO_CURSOR],
  );

  return {
    total: geral.rows[0]?.total ?? 0,
    historicos_pendentes: geral.rows[0]?.historicos_pendentes ?? 0,
    ultima_gravacao: geral.rows[0]?.ultima_gravacao ?? null,
    ultima_sincronizacao: sincronizacao.rows[0]?.atualizado_em ?? null,
    por_status: Object.fromEntries(porStatus.rows.map((linha) => [linha.status, linha.quantidade])),
  };
}
