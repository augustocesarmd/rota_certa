import { z } from 'zod';

// Formato das respostas da nossa API. Campos desconhecidos são ignorados (o Zod descarta o que
// não está declarado), então um campo novo no back-end não quebra a tela.

const textoOuNulo = z.string().nullable();

export const esquemaItemEntrega = z.object({
  codigo_rastreio: z.string(),
  nota_fiscal: textoOuNulo,
  pedido_cliente: textoOuNulo,
  destinatario_nome: textoOuNulo,
  destinatario_cidade: textoOuNulo,
  destinatario_uf: textoOuNulo,
  origem_cidade: textoOuNulo,
  origem_uf: textoOuNulo,
  status: z.string(),
  previsao_entrega: textoOuNulo,
  entregue_em: textoOuNulo,
  atualizado_em: z.string(),
  historico_pendente: z.boolean(),
});

export const esquemaPaginaEntregas = z.object({
  itens: z.array(esquemaItemEntrega),
  pagina: z.number(),
  por_pagina: z.number(),
  total: z.number(),
  total_paginas: z.number(),
});

export const esquemaResumo = z.object({
  total: z.number(),
  historicos_pendentes: z.number(),
  ultima_gravacao: textoOuNulo,
  ultima_sincronizacao: textoOuNulo,
  por_status: z.record(z.string(), z.number()),
});

const esquemaOcorrencia = z.object({
  tipo: z.string(),
  descricao: textoOuNulo,
  local: textoOuNulo,
  ocorrido_em: z.string(),
});

// A última ocorrência vem do portal sem formato garantido: aceita o que tiver e ignora o resto.
const esquemaUltimaOcorrencia = esquemaOcorrencia.partial().nullable().catch(null);

export const esquemaDetalheEntrega = esquemaItemEntrega.extend({
  peso_kg: z.number().nullable(),
  volumes: z.number().nullable(),
  valor_mercadoria: z.number().nullable(),
  valor_frete: z.number().nullable(),
  criado_em: z.string(),
  outros_campos: z.record(z.string(), z.unknown()),
  ocorrencias: z.array(esquemaOcorrencia),
  ultima_ocorrencia: esquemaUltimaOcorrencia,
});

export type ItemEntrega = z.infer<typeof esquemaItemEntrega>;
export type PaginaEntregas = z.infer<typeof esquemaPaginaEntregas>;
export type Resumo = z.infer<typeof esquemaResumo>;
export type DetalheEntrega = z.infer<typeof esquemaDetalheEntrega>;
export type Ocorrencia = z.infer<typeof esquemaOcorrencia>;
