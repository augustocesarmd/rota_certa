import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarBanco, type Banco } from '../src/db/conexao.js';
import { aplicarMigracoes } from '../src/db/migracoes.js';
import {
  gravarEstado,
  lerEstado,
  listarPendentesDeHistorico,
  salvarEntregas,
  salvarHistorico,
} from '../src/db/repositorio-entregas.js';
import {
  lerDetalhe,
  lerEntrega,
  type Entrega,
  type EntregaDetalhe,
  type Ocorrencia,
} from '../src/portal/esquemas.js';

// Testes de integração: rodam contra um PostgreSQL de verdade.
const URL_TESTE =
  process.env.DATABASE_URL_TESTE ?? 'postgres://rotacerta:rotacerta@localhost:5432/rotacerta_teste';

let banco: Banco;

/** Entrega como o portal manda; passa pela mesma tradução usada em produção. */
function entregaDoPortal(dados: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    codigo_rastreio: 'RC0000000001',
    nota_fiscal: '912097',
    pedido_cliente: 'PED-859721',
    destinatario: { nome: 'Magazine Almeida S.A.', cidade: 'Maringá', uf: 'PR' },
    origem: { cidade: 'Goiânia', uf: 'GO' },
    peso_kg: 522.6,
    volumes: 10,
    valor_mercadoria: 39834.93,
    valor_frete: 1613.13,
    status: 'em_transferencia',
    previsao_entrega: '2026-12-10',
    entregue_em: null,
    criado_em: '2026-12-04T17:03:03-03:00',
    atualizado_em: '2026-12-04T18:00:00-03:00',
    ultima_ocorrencia: null,
    ...dados,
  };
}

function entrega(dados: Record<string, unknown> = {}): Entrega {
  const leitura = lerEntrega(entregaDoPortal(dados));
  if (!leitura.sucesso)
    throw new Error(`Entrega de teste inválida: ${leitura.problemas.join(', ')}`);
  return leitura.dados;
}

function ocorrencia(tipo: string, ocorridoEm: string): Ocorrencia {
  return { tipo, descricao: tipo, local: 'Maringá/PR', ocorrido_em: ocorridoEm };
}

function detalhe(dados: Record<string, unknown>, ocorrencias: Ocorrencia[]): EntregaDetalhe {
  const leitura = lerDetalhe({ ...entregaDoPortal(dados), ocorrencias });
  if (!leitura.sucesso)
    throw new Error(`Detalhe de teste inválido: ${leitura.problemas.join(', ')}`);
  return leitura.dados;
}

async function buscarEntrega(codigo: string) {
  const { rows } = await banco.query('SELECT * FROM entregas WHERE codigo_rastreio = $1', [codigo]);
  return rows;
}

async function buscarTiposDoHistorico(codigo: string): Promise<string[]> {
  const { rows } = await banco.query<{ tipo: string }>(
    'SELECT tipo FROM ocorrencias WHERE codigo_rastreio = $1 ORDER BY ordem',
    [codigo],
  );
  return rows.map((linha) => linha.tipo);
}

beforeAll(async () => {
  banco = criarBanco(URL_TESTE);
  await banco.query('DROP TABLE IF EXISTS ocorrencias, entregas, estado_sincronizacao, migracoes');
  await aplicarMigracoes(banco);
});

beforeEach(async () => {
  await banco.query('TRUNCATE entregas, ocorrencias, estado_sincronizacao');
});

afterAll(async () => {
  await banco.end();
});

describe('salvarEntregas', () => {
  it('grava uma entrega nova com os valores do portal', async () => {
    await salvarEntregas(banco, [entrega()]);

    const [linha] = await buscarEntrega('RC0000000001');
    expect(linha).toMatchObject({
      status: 'em_transferencia',
      destinatario_uf: 'PR',
      valor_frete: '1613.13',
      previsao_entrega: '2026-12-10',
    });
  });

  it('não duplica: a mesma entrega salva de novo atualiza a linha existente', async () => {
    await salvarEntregas(banco, [entrega()]);
    await salvarEntregas(banco, [
      entrega({ status: 'entregue', atualizado_em: '2026-12-04T19:00:00-03:00' }),
    ]);

    const linhas = await buscarEntrega('RC0000000001');
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ status: 'entregue' });
  });

  it('não deixa um dado mais antigo sobrescrever um mais novo', async () => {
    await salvarEntregas(banco, [
      entrega({ status: 'entregue', atualizado_em: '2026-12-04T19:00:00-03:00' }),
    ]);
    await salvarEntregas(banco, [entrega({ status: 'em_transferencia' })]);

    const [linha] = await buscarEntrega('RC0000000001');
    expect(linha).toMatchObject({ status: 'entregue' });
  });

  it('guarda campos novos do portal sem quebrar', async () => {
    await salvarEntregas(banco, [entrega({ motorista: 'João' })]);

    const [linha] = await buscarEntrega('RC0000000001');
    expect(linha?.dados_portal).toMatchObject({ motorista: 'João' });
  });
});

describe('salvarHistorico', () => {
  it('grava o histórico completo na ordem do portal', async () => {
    await salvarHistorico(
      banco,
      detalhe({}, [
        ocorrencia('entrega_registrada', '2026-12-04T17:03:03-03:00'),
        ocorrencia('coleta_realizada', '2026-12-04T17:30:00-03:00'),
      ]),
    );

    expect(await buscarTiposDoHistorico('RC0000000001')).toEqual([
      'entrega_registrada',
      'coleta_realizada',
    ]);
  });

  it('regrava o histórico inteiro: o que o portal removeu some da base', async () => {
    await salvarHistorico(
      banco,
      detalhe({}, [
        ocorrencia('entrega_registrada', '2026-12-04T17:03:03-03:00'),
        ocorrencia('ocorrencia_corrigida', '2026-12-04T17:10:00-03:00'),
      ]),
    );
    await salvarHistorico(
      banco,
      detalhe({ atualizado_em: '2026-12-04T19:00:00-03:00' }, [
        ocorrencia('entrega_registrada', '2026-12-04T17:03:03-03:00'),
        ocorrencia('coleta_realizada', '2026-12-04T18:30:00-03:00'),
      ]),
    );

    expect(await buscarTiposDoHistorico('RC0000000001')).toEqual([
      'entrega_registrada',
      'coleta_realizada',
    ]);
  });

  it('não troca um histórico mais novo por um mais antigo', async () => {
    await salvarHistorico(
      banco,
      detalhe({ atualizado_em: '2026-12-04T19:00:00-03:00' }, [
        ocorrencia('entrega_registrada', '2026-12-04T17:03:03-03:00'),
        ocorrencia('coleta_realizada', '2026-12-04T18:30:00-03:00'),
      ]),
    );
    await salvarHistorico(
      banco,
      detalhe({}, [ocorrencia('entrega_registrada', '2026-12-04T17:03:03-03:00')]),
    );

    expect(await buscarTiposDoHistorico('RC0000000001')).toEqual([
      'entrega_registrada',
      'coleta_realizada',
    ]);
  });
});

describe('listarPendentesDeHistorico', () => {
  it('põe primeiro as entregas que mudaram e tira as que já estão em dia', async () => {
    const semHistorico = 'RC_SEM_HIST';
    const emDia = 'RC_EM_DIA';
    const mudou = 'RC_MUDOU';

    await salvarEntregas(banco, [entrega({ codigo_rastreio: semHistorico })]);
    await salvarHistorico(banco, detalhe({ codigo_rastreio: emDia }, []));
    await salvarHistorico(banco, detalhe({ codigo_rastreio: mudou }, []));
    await salvarEntregas(banco, [
      entrega({ codigo_rastreio: mudou, atualizado_em: '2026-12-04T19:00:00-03:00' }),
    ]);

    expect(await listarPendentesDeHistorico(banco, 10)).toEqual([mudou, semHistorico]);
  });
});

describe('estado da sincronização', () => {
  it('lê e grava o cursor', async () => {
    expect(await lerEstado(banco, 'cursor')).toBeNull();

    await gravarEstado(banco, 'cursor', '2026-12-04T18:43:26-03:00');
    await gravarEstado(banco, 'cursor', '2026-12-04T18:50:00-03:00');

    expect(await lerEstado(banco, 'cursor')).toBe('2026-12-04T18:50:00-03:00');
  });
});
