import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarServidor } from '../src/api/servidor.js';
import { criarBanco, type Banco } from '../src/db/conexao.js';
import { aplicarMigracoes } from '../src/db/migracoes.js';
import { salvarEntregas, salvarHistorico } from '../src/db/repositorio-entregas.js';
import { lerDetalhe, lerEntrega, type Entrega } from '../src/portal/esquemas.js';

const URL_TESTE =
  process.env.DATABASE_URL_TESTE ?? 'postgres://rotacerta:rotacerta@localhost:5432/rotacerta_teste';

let banco: Banco;
let app: Awaited<ReturnType<typeof criarServidor>>;

function doPortal(dados: Record<string, unknown>): Record<string, unknown> {
  return {
    nota_fiscal: '1000',
    pedido_cliente: 'PED-1',
    destinatario: { nome: 'Loja Padrão', cidade: 'Maringá', uf: 'PR' },
    origem: { cidade: 'Goiânia', uf: 'GO' },
    peso_kg: 10.5,
    volumes: 2,
    valor_mercadoria: 1500.75,
    valor_frete: 80.1,
    status: 'coletada',
    previsao_entrega: '2026-12-10',
    entregue_em: null,
    criado_em: '2026-12-04T10:00:00-03:00',
    atualizado_em: '2026-12-04T10:00:00-03:00',
    ultima_ocorrencia: null,
    ...dados,
  };
}

function entrega(dados: Record<string, unknown>): Entrega {
  const leitura = lerEntrega(doPortal(dados));
  if (!leitura.sucesso) throw new Error(leitura.problemas.join(', '));
  return leitura.dados;
}

async function obter(url: string) {
  const resposta = await app.inject({ method: 'GET', url });
  return { status: resposta.statusCode, corpo: resposta.json() };
}

beforeAll(async () => {
  banco = criarBanco(URL_TESTE);
  await banco.query('DROP TABLE IF EXISTS ocorrencias, entregas, estado_sincronizacao, migracoes');
  await aplicarMigracoes(banco);
  await salvarEntregas(banco, [
    entrega({
      codigo_rastreio: 'RCA',
      nota_fiscal: '111',
      atualizado_em: '2026-12-04T10:01:00-03:00',
    }),
    entrega({
      codigo_rastreio: 'RCB',
      status: 'entregue',
      destinatario: { nome: 'Mercado 100% Bom', cidade: 'Natal', uf: 'RN' },
      atualizado_em: '2026-12-04T10:02:00-03:00',
    }),
    entrega({ codigo_rastreio: 'RCC', atualizado_em: '2026-12-04T10:03:00-03:00' }),
  ]);
  const detalhe = lerDetalhe({
    ...doPortal({
      codigo_rastreio: 'RCA',
      nota_fiscal: '111',
      atualizado_em: '2026-12-04T10:01:00-03:00',
    }),
    canal_venda: 'marketplace',
    ocorrencias: [
      {
        tipo: 'coleta_realizada',
        descricao: 'Coleta',
        local: 'Goiânia/GO',
        ocorrido_em: '2026-12-04T10:01:00-03:00',
      },
      {
        tipo: 'entrega_registrada',
        descricao: 'Registrada',
        local: 'Goiânia/GO',
        ocorrido_em: '2026-12-04T10:00:00-03:00',
      },
    ],
  });
  if (!detalhe.sucesso) throw new Error(detalhe.problemas.join(', '));
  await salvarHistorico(banco, detalhe.dados);
  app = await criarServidor(banco);
});

afterAll(async () => {
  await app.close();
  await banco.end();
});

describe('GET /api/entregas', () => {
  it('lista da mais recente para a mais antiga, paginando', async () => {
    const { status, corpo } = await obter('/api/entregas?por_pagina=2');

    expect(status).toBe(200);
    expect(corpo).toMatchObject({ pagina: 1, por_pagina: 2, total: 3, total_paginas: 2 });
    expect(corpo.itens.map((e: Entrega) => e.codigo_rastreio)).toEqual(['RCC', 'RCB']);
  });

  it('filtra por status', async () => {
    const { corpo } = await obter('/api/entregas?status=entregue');
    expect(corpo.itens.map((e: Entrega) => e.codigo_rastreio)).toEqual(['RCB']);
  });

  it('busca por nota fiscal e por parte do nome do destinatário, sem diferenciar maiúsculas', async () => {
    expect((await obter('/api/entregas?busca=111')).corpo.total).toBe(1);
    expect((await obter('/api/entregas?busca=mercado')).corpo.itens[0].codigo_rastreio).toBe('RCB');
  });

  it('trata "%" na busca como texto, não como curinga', async () => {
    expect((await obter('/api/entregas?busca=100%25')).corpo.total).toBe(1);
    expect((await obter('/api/entregas?busca=%25')).corpo.total).toBe(1);
  });

  it('campos vazios do formulário viram "sem filtro"', async () => {
    expect((await obter('/api/entregas?status=&busca=')).corpo.total).toBe(3);
  });

  it('recusa parâmetros inválidos com 400', async () => {
    const { status, corpo } = await obter('/api/entregas?por_pagina=1000');
    expect(status).toBe(400);
    expect(corpo).toEqual({ erro: 'parametros_invalidos', campos: ['por_pagina'] });
  });
});

describe('GET /api/entregas/:codigo', () => {
  it('traz o detalhe com o histórico em ordem cronológica e os campos novos do portal', async () => {
    const { status, corpo } = await obter('/api/entregas/RCA');

    expect(status).toBe(200);
    expect(corpo).toMatchObject({
      codigo_rastreio: 'RCA',
      valor_mercadoria: 1500.75,
      historico_pendente: false,
      outros_campos: { canal_venda: 'marketplace' },
    });
    expect(corpo.ocorrencias.map((o: { tipo: string }) => o.tipo)).toEqual([
      'entrega_registrada',
      'coleta_realizada',
    ]);
    expect(corpo).not.toHaveProperty('dados_portal');
  });

  it('avisa quando o histórico ainda não foi buscado', async () => {
    const { corpo } = await obter('/api/entregas/RCB');
    expect(corpo).toMatchObject({ historico_pendente: true, ocorrencias: [] });
  });

  it('responde 404 para código que não existe', async () => {
    expect((await obter('/api/entregas/NAO_EXISTE')).status).toBe(404);
  });
});

describe('GET /api/resumo', () => {
  it('traz o total, a contagem por status e os históricos pendentes', async () => {
    const { corpo } = await obter('/api/resumo');
    expect(corpo).toMatchObject({
      total: 3,
      historicos_pendentes: 2,
      por_status: { coletada: 2, entregue: 1 },
    });
  });
});

describe('tela servida pela API', () => {
  let pasta: string;
  let appComTela: Awaited<ReturnType<typeof criarServidor>>;

  beforeAll(async () => {
    pasta = await mkdtemp(join(tmpdir(), 'tela-'));
    await mkdir(join(pasta, 'assets'));
    await writeFile(join(pasta, 'index.html'), '<html>tela</html>');
    await writeFile(join(pasta, 'assets', 'app-abc123.js'), 'console.log(1)');
    appComTela = await criarServidor(banco, { pastaDaTela: pasta });
  });

  afterAll(async () => {
    await appComTela.close();
    await rm(pasta, { recursive: true });
  });

  const pedir = (url: string) => appComTela.inject({ method: 'GET', url });

  it('entrega o index.html na raiz', async () => {
    const resposta = await pedir('/');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.body).toContain('tela');
  });

  it('devolve o index.html para o link de uma entrega (rota da tela)', async () => {
    const resposta = await pedir('/entregas/RCA?status=entregue');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.body).toContain('tela');
    expect(resposta.headers['cache-control']).toContain('max-age=0');
  });

  it('deixa os arquivos com hash no cache do navegador', async () => {
    const resposta = await pedir('/assets/app-abc123.js');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers['cache-control']).toContain('immutable');
  });

  it('não confunde rota da API inexistente com rota da tela', async () => {
    const resposta = await pedir('/api/nao-existe');
    expect(resposta.statusCode).toBe(404);
    expect(resposta.json()).toEqual({ erro: 'rota_nao_encontrada' });
  });

  it('as rotas da API continuam funcionando', async () => {
    expect((await pedir('/api/resumo')).statusCode).toBe(200);
  });
});

describe('sem a tela', () => {
  it('responde 404 em JSON para qualquer rota desconhecida', async () => {
    const resposta = await app.inject({ method: 'GET', url: '/qualquer' });
    expect(resposta.statusCode).toBe(404);
    expect(resposta.json()).toEqual({ erro: 'rota_nao_encontrada' });
  });
});
