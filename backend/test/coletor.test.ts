import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { processarProximoHistorico } from '../src/coletor/historicos.js';
import { VigiaDoAcesso } from '../src/coletor/acesso.js';
import { ErroTemporario } from '../src/portal/erros.js';
import {
  INTERVALO_RELEITURA_COMPLETA_MS,
  precisaReleituraCompleta,
  sincronizarLista,
} from '../src/coletor/sincronizacao.js';
import { criarBanco, type Banco } from '../src/db/conexao.js';
import { aplicarMigracoes } from '../src/db/migracoes.js';
import { consultarEntrega } from '../src/db/consultas-entregas.js';
import { resumirBase } from '../src/db/repositorio-entregas.js';
import { ClientePortal } from '../src/portal/cliente-http.js';
import { Limitador } from '../src/portal/limitador.js';
import { Sessao } from '../src/portal/sessao.js';
import { CREDENCIAIS, PortalFalso } from './portal-falso.js';

// Testes do coletor contra o portal falso, com um conjunto de entregas que muda durante o teste.

const URL_TESTE =
  process.env.DATABASE_URL_TESTE ?? 'postgres://rotacerta:rotacerta@localhost:5432/rotacerta_teste';

interface EntregaFalsa {
  codigo_rastreio: string;
  status: string;
  atualizado_em: string;
  [campo: string]: unknown;
}

let banco: Banco;
let portal: PortalFalso;
let cliente: ClientePortal;
let entregas: EntregaFalsa[];
let pedidosDeLista: URLSearchParams[];

const INICIO = Date.parse('2026-12-04T10:00:00-03:00');
const minutos = (n: number) => new Date(INICIO + n * 60_000).toISOString();

function criarEntregas(quantidade: number): EntregaFalsa[] {
  return Array.from({ length: quantidade }, (_, i) => ({
    codigo_rastreio: `RC${String(i).padStart(4, '0')}`,
    nota_fiscal: String(1000 + i),
    pedido_cliente: `PED-${i}`,
    destinatario: { nome: `Loja ${i}`, cidade: 'Maringá', uf: 'PR' },
    origem: { cidade: 'Goiânia', uf: 'GO' },
    peso_kg: 10,
    volumes: 1,
    valor_mercadoria: 100,
    valor_frete: 10,
    status: 'coletada',
    previsao_entrega: '2026-12-10',
    entregue_em: null,
    criado_em: minutos(i),
    atualizado_em: minutos(i),
    ultima_ocorrencia: null,
  }));
}

/** Imita a lista do portal: filtro por data (minuto, horário de Brasília), ordenação e paginação. */
function responderLista(parametros: URLSearchParams) {
  const desde = parametros.get('atualizado_desde');
  const limite = desde ? Date.parse(`${desde}:00-03:00`) : -Infinity;
  const porPagina = Math.min(50, Number(parametros.get('por_pagina')));
  const pagina = Number(parametros.get('pagina'));
  const decrescente = parametros.get('ordenar') === '-atualizado_em' ? -1 : 1;
  const filtradas = entregas
    .filter((e) => Date.parse(e.atualizado_em) >= limite)
    .sort((a, b) => decrescente * (Date.parse(a.atualizado_em) - Date.parse(b.atualizado_em)));
  return {
    itens: filtradas.slice((pagina - 1) * porPagina, pagina * porPagina),
    pagina,
    por_pagina: porPagina,
    total: filtradas.length,
    total_paginas: Math.max(1, Math.ceil(filtradas.length / porPagina)),
  };
}

function responder(caminho: string): unknown {
  const url = new URL(caminho, 'http://portal');
  if (url.pathname === '/api/_/v2/entregas') {
    pedidosDeLista.push(url.searchParams);
    return responderLista(url.searchParams);
  }
  const codigo = url.pathname.split('/').at(-1);
  const entrega = entregas.find((e) => e.codigo_rastreio === codigo);
  return {
    ...entrega,
    ocorrencias: [
      {
        tipo: 'entrega_registrada',
        descricao: 'Registrada',
        local: 'Goiânia/GO',
        ocorrido_em: entrega?.atualizado_em,
      },
    ],
  };
}

function alterar(codigo: string, status: string, minuto: number): void {
  const entrega = entregas.find((e) => e.codigo_rastreio === codigo);
  if (!entrega) throw new Error(`Entrega ${codigo} não existe no teste`);
  entrega.status = status;
  entrega.atualizado_em = minutos(minuto);
}

async function codigosNaBase(): Promise<string[]> {
  const { rows } = await banco.query<{ codigo_rastreio: string }>(
    'SELECT codigo_rastreio FROM entregas ORDER BY codigo_rastreio',
  );
  return rows.map((linha) => linha.codigo_rastreio);
}

async function statusNaBase(codigo: string): Promise<string | undefined> {
  const { rows } = await banco.query<{ status: string }>(
    'SELECT status FROM entregas WHERE codigo_rastreio = $1',
    [codigo],
  );
  return rows[0]?.status;
}

beforeAll(async () => {
  banco = criarBanco(URL_TESTE);
  await banco.query('DROP TABLE IF EXISTS ocorrencias, entregas, estado_sincronizacao, migracoes');
  await aplicarMigracoes(banco);
});

afterAll(async () => {
  await banco.end();
});

beforeEach(async () => {
  await banco.query('TRUNCATE entregas, ocorrencias, estado_sincronizacao');
  entregas = criarEntregas(120);
  pedidosDeLista = [];
  portal = new PortalFalso();
  portal.dados = responder;
  await portal.iniciar();
  cliente = new ClientePortal(
    {
      baseUrl: portal.url,
      timeoutMs: 500,
      maxFalhas: 4,
      backoffBaseMs: 5,
      backoffMaximoMs: 20,
      esperaManutencaoMs: 20,
    },
    new Sessao({ baseUrl: portal.url, ...CREDENCIAIS, timeoutMs: 500 }),
    new Limitador({ capacidade: 1000, intervaloRecargaMs: 1, reservaSincronizacao: 0 }),
  );
});

afterEach(async () => {
  await portal.parar();
});

describe('sincronizarLista', () => {
  it('a carga inicial grava todas as entregas, página por página', async () => {
    const resultado = await sincronizarLista(banco, cliente);

    expect(resultado).toMatchObject({ cargaInicial: true, entregasRecebidas: 120, paginas: 3 });
    expect(await codigosNaBase()).toHaveLength(120);
    expect(pedidosDeLista.every((p) => !p.has('atualizado_desde'))).toBe(true);
  });

  it('o ciclo seguinte pede só o que mudou desde o cursor', async () => {
    await sincronizarLista(banco, cliente);
    alterar('RC0005', 'entregue', 500);
    pedidosDeLista = [];

    const resultado = await sincronizarLista(banco, cliente);

    expect(resultado.cargaInicial).toBe(false);
    // Cursor = entrega mais recente vista (minuto 119 = 11:59 em Brasília).
    expect(pedidosDeLista[0]?.get('atualizado_desde')).toBe('2026-12-04T11:59');
    expect(resultado.entregasRecebidas).toBeLessThan(5);
    expect(await statusNaBase('RC0005')).toBe('entregue');
  });

  it('uma entrega alterada no meio da paginação não faz nenhuma outra ser pulada', async () => {
    const dadosOriginais = portal.dados;
    let alterou = false;
    // Logo depois de responder a página 1, uma entrega da página 3 muda e sobe para o topo.
    portal.dados = (caminho) => {
      const resposta = dadosOriginais(caminho);
      if (!alterou && caminho.includes('pagina=1&')) {
        alterar('RC0010', 'entregue', 500);
        alterou = true;
      }
      return resposta;
    };

    await sincronizarLista(banco, cliente);
    const depoisDaCarga = await codigosNaBase();
    // A entrega que subiu ficou para o próximo ciclo; todas as outras 119 chegaram.
    expect(depoisDaCarga).toHaveLength(119);
    expect(depoisDaCarga).not.toContain('RC0010');

    await sincronizarLista(banco, cliente);
    expect(await codigosNaBase()).toHaveLength(120);
    expect(await statusNaBase('RC0010')).toBe('entregue');
  });
});

describe('releitura completa', () => {
  it('ignora o cursor e pega uma alteração que o portal não refletiu em atualizado_em', async () => {
    await sincronizarLista(banco, cliente);
    // Mudou o status, mas o portal não mexeu em atualizado_em: a leitura incremental não vê.
    const entrega = entregas.find((e) => e.codigo_rastreio === 'RC0005');
    if (entrega) entrega.status = 'entregue';
    await sincronizarLista(banco, cliente);
    expect(await statusNaBase('RC0005')).toBe('coletada');
    pedidosDeLista = [];

    const resultado = await sincronizarLista(banco, cliente, { completa: true });

    expect(resultado.entregasRecebidas).toBe(120);
    expect(pedidosDeLista.every((p) => !p.has('atualizado_desde'))).toBe(true);
    expect(await statusNaBase('RC0005')).toBe('entregue');
  });

  it('não faz o cursor andar para trás', async () => {
    await sincronizarLista(banco, cliente);
    const antes = await banco.query('SELECT valor FROM estado_sincronizacao');

    await sincronizarLista(banco, cliente, { completa: true });

    expect(await banco.query('SELECT valor FROM estado_sincronizacao')).toEqual(antes);
  });
});

describe('precisaReleituraCompleta', () => {
  it('relê a cada hora quando a fila de históricos está quase vazia', () => {
    expect(precisaReleituraCompleta(INTERVALO_RELEITURA_COMPLETA_MS, 0)).toBe(true);
    expect(precisaReleituraCompleta(INTERVALO_RELEITURA_COMPLETA_MS - 1, 0)).toBe(false);
  });

  it('espera enquanto a base ainda está sendo montada (fila grande)', () => {
    expect(precisaReleituraCompleta(2 * INTERVALO_RELEITURA_COMPLETA_MS, 2_000)).toBe(false);
  });
});

describe('VigiaDoAcesso', () => {
  function vigiaComEstado(encerrado: boolean, agora: () => number = Date.now) {
    portal.dados = (caminho) =>
      caminho === '/api/_/conta/estado'
        ? { encerrado, fim_em: '2026-12-08T07:00:00-03:00', envio_link: 'segredo' }
        : {};
    return new VigiaDoAcesso(cliente, 1000, agora);
  }

  it('com acesso encerrado, segue trabalhando se os dados ainda respondem', async () => {
    portal.dados = (caminho) =>
      caminho === '/api/_/conta/estado'
        ? { encerrado: true, fim_em: '2026-12-08T18:00:00-03:00' }
        : { itens: [], pagina: 1, por_pagina: 1, total: 0, total_paginas: 1 };
    const vigia = new VigiaDoAcesso(cliente, 1000);

    expect(await vigia.podeConsultar()).toBe(true);
    expect(vigia.emPausa).toBe(false);
  });

  it('com acesso encerrado, instabilidade ao testar os dados não pausa o coletor', async () => {
    vigiaComEstado(true);
    const vigia = new VigiaDoAcesso(cliente, 1000, Date.now, () =>
      Promise.reject(new ErroTemporario('portal instável', 503)),
    );

    expect(await vigia.podeConsultar()).toBe(true);
  });

  it('entra em pausa quando o portal diz encerrado e retoma quando o acesso volta', async () => {
    let agora = 0;
    const vigia = vigiaComEstado(true, () => agora);

    expect(await vigia.podeConsultar()).toBe(false);
    expect(vigia.emPausa).toBe(true);

    vigiaComEstado(false, () => agora);
    agora = 2000;
    expect(await vigia.podeConsultar()).toBe(true);
    expect(vigia.emPausa).toBe(false);
  });

  it('credenciais recusadas também põem o coletor em pausa', async () => {
    const vigia = vigiaComEstado(false);
    vigia.credenciaisRecusadas();
    expect(vigia.emPausa).toBe(true);
  });

  it('só pergunta ao portal de tempos em tempos', async () => {
    let agora = 0;
    const vigia = vigiaComEstado(false, () => agora);

    expect(await vigia.podeConsultar()).toBe(true);
    agora = 500;
    await vigia.podeConsultar();
    expect(portal.quantas('/api/_/conta/estado')).toBe(1);

    agora = 1500;
    await vigia.podeConsultar();
    expect(portal.quantas('/api/_/conta/estado')).toBe(2);
  });

  it('falha ao perguntar não é prova de que o acesso acabou', async () => {
    const vigia = vigiaComEstado(false);
    portal.forcarRespostas({ status: 200, corpo: { sem: 'campo' } });

    expect(await vigia.podeConsultar()).toBe(true);
  });
});

describe('formato alternativo do portal (visto no portal real em 06/12)', () => {
  it('a carga inicial grava todas as entregas mesmo com campos renomeados', async () => {
    entregas = entregas.map(({ destinatario, previsao_entrega, ...resto }) => ({
      ...resto,
      destinatario: {
        razao_social: (destinatario as { nome: string }).nome,
        cidade: 'Maringá',
        uf: 'PR',
      },
      previsao: previsao_entrega,
      canal_venda: 'marketplace',
    }));

    await sincronizarLista(banco, cliente);

    const { rows } = await banco.query<{ destinatario_nome: string; previsao_entrega: string }>(
      `SELECT destinatario_nome, previsao_entrega FROM entregas WHERE codigo_rastreio = 'RC0007'`,
    );
    expect(await codigosNaBase()).toHaveLength(120);
    expect(rows[0]).toEqual({ destinatario_nome: 'Loja 7', previsao_entrega: '2026-12-10' });
  });
});

/** Esvazia a fila de históricos e devolve quantas entregas foram processadas. */
async function processarFila(): Promise<number> {
  let processadas = 0;
  while (await processarProximoHistorico(banco, cliente)) processadas += 1;
  return processadas;
}

describe('processarProximoHistorico', () => {
  it('um detalhe em formato inesperado não trava a fila', async () => {
    entregas = entregas.slice(0, 3);
    await sincronizarLista(banco, cliente);
    portal.forcarRespostas({ status: 200, corpo: { codigo_rastreio: 'RC0000' } });

    expect(await processarFila()).toBe(3);
    expect((await resumirBase(banco)).historicosPendentes).toBe(0);
  });

  it('busca o histórico de uma entrega por vez e avisa quando a fila acaba', async () => {
    await sincronizarLista(banco, cliente);

    expect(await processarProximoHistorico(banco, cliente)).toBe(true);
    expect((await resumirBase(banco)).historicosPendentes).toBe(119);
    const { rows } = await banco.query('SELECT count(*)::int AS total FROM ocorrencias');
    expect(rows[0]).toEqual({ total: 1 });

    await processarFila();
    expect(await processarProximoHistorico(banco, cliente)).toBe(false);
  });

  it('uma entrega aberta na tela passa na frente da fila', async () => {
    await sincronizarLista(banco, cliente);
    // RC0000 é a mais antiga: sozinha, seria a última da fila.
    await consultarEntrega(banco, 'RC0000');

    await processarProximoHistorico(banco, cliente);

    const { rows } = await banco.query<{ codigo_rastreio: string }>(
      'SELECT DISTINCT codigo_rastreio FROM ocorrencias',
    );
    expect(rows.map((linha) => linha.codigo_rastreio)).toEqual(['RC0000']);
  });

  it('tira da fila uma entrega cujo detalhe não existe (404), sem travar as outras', async () => {
    entregas = entregas.slice(0, 3);
    await sincronizarLista(banco, cliente);
    portal.forcarRespostas({ status: 404, corpo: { erro: 'nao_encontrada' } });

    expect(await processarFila()).toBe(3);
    expect((await resumirBase(banco)).historicosPendentes).toBe(0);
  });
});
