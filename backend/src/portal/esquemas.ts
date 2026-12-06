import { z } from 'zod';

// Formato dos dados do portal, descoberto na investigação.
// `looseObject` aceita campos novos sem erro: se o portal evoluir, nada quebra.

const dataHora = z.iso.datetime({ offset: true });

export const esquemaOcorrencia = z.looseObject({
  tipo: z.string(),
  descricao: z.string().nullable(),
  local: z.string().nullable(),
  ocorrido_em: dataHora,
});

export const esquemaEntrega = z.looseObject({
  codigo_rastreio: z.string().min(1),
  nota_fiscal: z.string().nullable(),
  pedido_cliente: z.string().nullable(),
  destinatario: z.looseObject({
    nome: z.string().nullable(),
    cidade: z.string().nullable(),
    uf: z.string().nullable(),
  }),
  origem: z.looseObject({
    cidade: z.string().nullable(),
    uf: z.string().nullable(),
  }),
  peso_kg: z.number().nullable(),
  volumes: z.number().int().nullable(),
  valor_mercadoria: z.number().nullable(),
  valor_frete: z.number().nullable(),
  // Texto livre, e não uma lista fechada: um status novo no portal não pode quebrar a sincronização.
  status: z.string().min(1),
  previsao_entrega: z.iso.date().nullable(),
  entregue_em: dataHora.nullable(),
  criado_em: dataHora,
  atualizado_em: dataHora,
  ultima_ocorrencia: esquemaOcorrencia.nullable(),
});

export const esquemaEntregaDetalhe = esquemaEntrega.extend({
  ocorrencias: z.array(esquemaOcorrencia),
});

export type Ocorrencia = z.infer<typeof esquemaOcorrencia>;
export type Entrega = z.infer<typeof esquemaEntrega>;
export type EntregaDetalhe = z.infer<typeof esquemaEntregaDetalhe>;
