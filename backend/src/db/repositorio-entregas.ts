import type { Entrega, EntregaDetalhe } from '../portal/esquemas.js';
import { emTransacao, type Banco, type Executor } from './conexao.js';

// Upsert: insere a entrega nova ou atualiza a existente (mesmo código de rastreio).
// O WHERE impede que um dado mais antigo sobrescreva um mais novo,
// por exemplo uma página da lista que chegou depois de um detalhe mais recente.
const SQL_UPSERT_ENTREGA = `
  INSERT INTO entregas (
    codigo_rastreio, nota_fiscal, pedido_cliente,
    destinatario_nome, destinatario_cidade, destinatario_uf,
    origem_cidade, origem_uf, peso_kg, volumes, valor_mercadoria, valor_frete,
    status, previsao_entrega, entregue_em, criado_em, atualizado_em,
    ultima_ocorrencia, dados_portal
  ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
  ON CONFLICT (codigo_rastreio) DO UPDATE SET
    nota_fiscal         = EXCLUDED.nota_fiscal,
    pedido_cliente      = EXCLUDED.pedido_cliente,
    destinatario_nome   = EXCLUDED.destinatario_nome,
    destinatario_cidade = EXCLUDED.destinatario_cidade,
    destinatario_uf     = EXCLUDED.destinatario_uf,
    origem_cidade       = EXCLUDED.origem_cidade,
    origem_uf           = EXCLUDED.origem_uf,
    peso_kg             = EXCLUDED.peso_kg,
    volumes             = EXCLUDED.volumes,
    valor_mercadoria    = EXCLUDED.valor_mercadoria,
    valor_frete         = EXCLUDED.valor_frete,
    status              = EXCLUDED.status,
    previsao_entrega    = EXCLUDED.previsao_entrega,
    entregue_em         = EXCLUDED.entregue_em,
    criado_em           = EXCLUDED.criado_em,
    atualizado_em       = EXCLUDED.atualizado_em,
    ultima_ocorrencia   = EXCLUDED.ultima_ocorrencia,
    dados_portal        = EXCLUDED.dados_portal,
    sincronizado_em     = now()
  WHERE entregas.atualizado_em <= EXCLUDED.atualizado_em`;

function parametrosDaEntrega(entrega: Entrega): unknown[] {
  return [
    entrega.codigo_rastreio,
    entrega.nota_fiscal,
    entrega.pedido_cliente,
    entrega.destinatario.nome,
    entrega.destinatario.cidade,
    entrega.destinatario.uf,
    entrega.origem.cidade,
    entrega.origem.uf,
    entrega.peso_kg,
    entrega.volumes,
    entrega.valor_mercadoria,
    entrega.valor_frete,
    entrega.status,
    entrega.previsao_entrega,
    entrega.entregue_em,
    entrega.criado_em,
    entrega.atualizado_em,
    entrega.ultima_ocorrencia,
    entrega.dados_portal,
  ];
}

async function upsertEntrega(executor: Executor, entrega: Entrega): Promise<void> {
  await executor.query(SQL_UPSERT_ENTREGA, parametrosDaEntrega(entrega));
}

/** Grava um lote de entregas da lista do portal, sem duplicar. */
export async function salvarEntregas(banco: Banco, entregas: Entrega[]): Promise<void> {
  await emTransacao(banco, async (cliente) => {
    for (const entrega of entregas) await upsertEntrega(cliente, entrega);
  });
}

/**
 * Grava o detalhe de uma entrega com o histórico completo.
 * O histórico é apagado e regravado inteiro, porque as ocorrências não têm id.
 * Se já existe um histórico mais novo na base, o antigo não o substitui.
 */
export async function salvarHistorico(banco: Banco, detalhe: EntregaDetalhe): Promise<void> {
  await emTransacao(banco, async (cliente) => {
    await upsertEntrega(cliente, detalhe);

    const { rowCount } = await cliente.query(
      `UPDATE entregas SET historico_versao = $2
        WHERE codigo_rastreio = $1 AND (historico_versao IS NULL OR historico_versao <= $2)`,
      [detalhe.codigo_rastreio, detalhe.atualizado_em],
    );
    if (rowCount === 0) return;

    await cliente.query('DELETE FROM ocorrencias WHERE codigo_rastreio = $1', [
      detalhe.codigo_rastreio,
    ]);
    const ocorrencias = detalhe.ocorrencias.map((ocorrencia, ordem) => ({
      ordem,
      tipo: ocorrencia.tipo,
      descricao: ocorrencia.descricao,
      local: ocorrencia.local,
      ocorrido_em: ocorrencia.ocorrido_em,
      dados: ocorrencia,
    }));
    // Uma única consulta insere todas as ocorrências, a partir de uma lista em JSON.
    await cliente.query(
      `INSERT INTO ocorrencias (codigo_rastreio, ordem, tipo, descricao, local, ocorrido_em, dados_portal)
       SELECT $1, o.ordem, o.tipo, o.descricao, o.local, o.ocorrido_em, o.dados
         FROM jsonb_to_recordset($2::jsonb) AS o(
           ordem int, tipo text, descricao text, local text, ocorrido_em timestamptz, dados jsonb)`,
      [detalhe.codigo_rastreio, JSON.stringify(ocorrencias)],
    );
  });
}

/**
 * A fila de históricos: entregas cujo histórico nunca foi buscado ou ficou desatualizado.
 * Primeiro as que alguém pediu ao abrir o detalhe na tela (a mais antiga, que espera há mais tempo),
 * depois as que mudaram depois de já terem histórico (mudanças recentes no portal),
 * depois as que nunca tiveram, das mais recentes para as mais antigas.
 */
export async function listarPendentesDeHistorico(banco: Banco, limite: number): Promise<string[]> {
  const { rows } = await banco.query<{ codigo_rastreio: string }>(
    `SELECT codigo_rastreio FROM entregas
      WHERE historico_versao IS NULL OR historico_versao < atualizado_em
      ORDER BY (historico_pedido_em IS NULL), historico_pedido_em, (historico_versao IS NULL), atualizado_em DESC
      LIMIT $1`,
    [limite],
  );
  return rows.map((linha) => linha.codigo_rastreio);
}

/**
 * Tira uma entrega da fila de históricos sem gravar ocorrências.
 * Usado quando o portal diz que o detalhe não existe, para não pedir de novo para sempre.
 */
export async function marcarHistoricoComoBuscado(banco: Banco, codigo: string): Promise<void> {
  await banco.query(
    'UPDATE entregas SET historico_versao = atualizado_em WHERE codigo_rastreio = $1',
    [codigo],
  );
}

export interface ResumoDaBase {
  entregas: number;
  historicosPendentes: number;
}

/** Números para os logs do coletor e para a tela: quantas entregas e quantos históricos faltam. */
export async function resumirBase(banco: Banco): Promise<ResumoDaBase> {
  const { rows } = await banco.query<{ entregas: string; pendentes: string }>(
    `SELECT count(*) AS entregas,
            count(*) FILTER (WHERE historico_versao IS NULL OR historico_versao < atualizado_em) AS pendentes
       FROM entregas`,
  );
  return {
    entregas: Number(rows[0]?.entregas ?? 0),
    historicosPendentes: Number(rows[0]?.pendentes ?? 0),
  };
}

/** Chave do cursor da sincronização na tabela `estado_sincronizacao`. */
export const CHAVE_DO_CURSOR = 'cursor_atualizado_em';

export async function lerEstado(banco: Banco, chave: string): Promise<string | null> {
  const { rows } = await banco.query<{ valor: string }>(
    'SELECT valor FROM estado_sincronizacao WHERE chave = $1',
    [chave],
  );
  return rows[0]?.valor ?? null;
}

export async function gravarEstado(banco: Banco, chave: string, valor: string): Promise<void> {
  await banco.query(
    `INSERT INTO estado_sincronizacao (chave, valor) VALUES ($1, $2)
     ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()`,
    [chave, valor],
  );
}
