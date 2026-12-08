import { z } from 'zod';
import { logger } from '../logger.js';

// Formato dos dados do portal e a tradução para o formato da nossa base.
//
// O portal não manda sempre o mesmo formato: para o coletor, algumas entregas chegam com
// campos renomeados (ex.: `destinatario.razao_social` em vez de `destinatario.nome`) e com
// campos novos (ex.: `canal_venda`). Por isso:
// - só é obrigatório o que o sistema não funciona sem: código, status e as datas do portal;
// - os demais campos, se faltarem ou vierem num tipo inesperado, ficam vazios (null);
// - nomes alternativos conhecidos são traduzidos (tabela de sinônimos abaixo);
// - a resposta original inteira fica guardada em `dados_portal`, então nada se perde.

const dataHora = z.iso.datetime({ offset: true });
const textoOpcional = z.string().nullish().catch(null);
const numeroOpcional = z.number().nullish().catch(null);
const dataOpcional = z.iso.date().nullish().catch(null);

export const esquemaOcorrencia = z.looseObject({
  tipo: z.string().min(1),
  descricao: textoOpcional,
  local: textoOpcional,
  ocorrido_em: dataHora,
});

const camposDaEntrega = {
  codigo_rastreio: z.string().min(1),
  status: z.string().min(1),
  criado_em: dataHora,
  atualizado_em: dataHora,
  nota_fiscal: textoOpcional,
  pedido_cliente: textoOpcional,
  destinatario: z
    .looseObject({
      nome: textoOpcional,
      razao_social: textoOpcional,
      cidade: textoOpcional,
      uf: textoOpcional,
    })
    .nullish()
    .catch(null),
  origem: z.looseObject({ cidade: textoOpcional, uf: textoOpcional }).nullish().catch(null),
  peso_kg: numeroOpcional,
  volumes: z.number().int().nullish().catch(null),
  valor_mercadoria: numeroOpcional,
  valor_frete: numeroOpcional,
  previsao_entrega: dataOpcional,
  previsao: dataOpcional,
  entregue_em: dataHora.nullish().catch(null),
  ultima_ocorrencia: esquemaOcorrencia.nullish().catch(null),
};

const esquemaEntregaDoPortal = z.looseObject(camposDaEntrega);
const esquemaDetalheDoPortal = z.looseObject({
  ...camposDaEntrega,
  ocorrencias: z.array(esquemaOcorrencia),
});

export type Ocorrencia = z.infer<typeof esquemaOcorrencia>;
type EntregaDoPortal = z.infer<typeof esquemaEntregaDoPortal>;

/** Entrega no formato da nossa base, independente do formato em que o portal mandou. */
export interface Entrega {
  codigo_rastreio: string;
  nota_fiscal: string | null;
  pedido_cliente: string | null;
  destinatario: { nome: string | null; cidade: string | null; uf: string | null };
  origem: { cidade: string | null; uf: string | null };
  peso_kg: number | null;
  volumes: number | null;
  valor_mercadoria: number | null;
  valor_frete: number | null;
  status: string;
  previsao_entrega: string | null;
  entregue_em: string | null;
  criado_em: string;
  atualizado_em: string;
  ultima_ocorrencia: Ocorrencia | null;
  /** A resposta original do portal, como chegou. */
  dados_portal: Record<string, unknown>;
}

export interface EntregaDetalhe extends Entrega {
  ocorrencias: Ocorrencia[];
}

// Tabela de sinônimos: nome alternativo que o portal usa → nome que a base usa.
const SINONIMOS = [
  { alternativo: 'destinatario.razao_social', padrao: 'destinatario.nome' },
  { alternativo: 'previsao', padrao: 'previsao_entrega' },
] as const;

const sinonimosJaAvisados = new Set<string>();

/** Avisa uma vez por nome alternativo, para o log não repetir a mesma coisa milhares de vezes. */
function avisarSinonimo(alternativo: (typeof SINONIMOS)[number]['alternativo']): void {
  if (sinonimosJaAvisados.has(alternativo)) return;
  sinonimosJaAvisados.add(alternativo);
  const padrao = SINONIMOS.find((s) => s.alternativo === alternativo)?.padrao;
  logger.warn(
    { alternativo, padrao },
    `O portal mandou o campo "${alternativo}" no lugar de "${padrao}"; o coletor traduz e nada se perde`,
  );
}

function escolher<T>(
  padrao: T | null | undefined,
  alternativo: T | null | undefined,
  nomeAlternativo: (typeof SINONIMOS)[number]['alternativo'],
): T | null {
  if (padrao != null) return padrao;
  if (alternativo != null) {
    avisarSinonimo(nomeAlternativo);
    return alternativo;
  }
  return null;
}

function normalizar(bruta: EntregaDoPortal, original: Record<string, unknown>): Entrega {
  return {
    codigo_rastreio: bruta.codigo_rastreio,
    nota_fiscal: bruta.nota_fiscal ?? null,
    pedido_cliente: bruta.pedido_cliente ?? null,
    destinatario: {
      nome: escolher(
        bruta.destinatario?.nome,
        bruta.destinatario?.razao_social,
        'destinatario.razao_social',
      ),
      cidade: bruta.destinatario?.cidade ?? null,
      uf: bruta.destinatario?.uf ?? null,
    },
    origem: { cidade: bruta.origem?.cidade ?? null, uf: bruta.origem?.uf ?? null },
    peso_kg: bruta.peso_kg ?? null,
    volumes: bruta.volumes ?? null,
    valor_mercadoria: bruta.valor_mercadoria ?? null,
    valor_frete: bruta.valor_frete ?? null,
    status: bruta.status,
    previsao_entrega: escolher(bruta.previsao_entrega, bruta.previsao, 'previsao'),
    entregue_em: bruta.entregue_em ?? null,
    criado_em: bruta.criado_em,
    atualizado_em: bruta.atualizado_em,
    ultima_ocorrencia: bruta.ultima_ocorrencia ?? null,
    dados_portal: original,
  };
}

export type ResultadoValidacao<T> =
  { sucesso: true; dados: T } | { sucesso: false; problemas: string[] };

function problemasDe(erro: z.ZodError): string[] {
  return erro.issues.map((problema) => problema.path.join('.') || '(raiz)');
}

/** Valida e traduz uma entrega da lista do portal. */
export function lerEntrega(item: unknown): ResultadoValidacao<Entrega> {
  const resultado = esquemaEntregaDoPortal.safeParse(item);
  if (!resultado.success) return { sucesso: false, problemas: problemasDe(resultado.error) };
  return { sucesso: true, dados: normalizar(resultado.data, item as Record<string, unknown>) };
}

/** Valida e traduz o detalhe de uma entrega, com o histórico. */
export function lerDetalhe(item: unknown): ResultadoValidacao<EntregaDetalhe> {
  const resultado = esquemaDetalheDoPortal.safeParse(item);
  if (!resultado.success) return { sucesso: false, problemas: problemasDe(resultado.error) };
  // O histórico vai para a tabela de ocorrências; não precisa ficar repetido em `dados_portal`.
  const { ocorrencias: _historico, ...semHistorico } = item as Record<string, unknown>;
  return {
    sucesso: true,
    dados: { ...normalizar(resultado.data, semHistorico), ocorrencias: resultado.data.ocorrencias },
  };
}
