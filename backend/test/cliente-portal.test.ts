import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buscarDetalhe, listarEntregas } from '../src/portal/api-portal.js';
import { ClientePortal, lerEstadoDoLimite } from '../src/portal/cliente-http.js';
import { ErroCredenciaisRecusadas, ErroPortal, ErroTemporario } from '../src/portal/erros.js';
import { Limitador } from '../src/portal/limitador.js';
import { calcularVencimento, Sessao } from '../src/portal/sessao.js';
import { CREDENCIAIS, json, PortalFalso } from './portal-falso.js';

let portal: PortalFalso;
let cliente: ClientePortal;

// Tempos curtos para os testes rodarem rápido; o comportamento é o mesmo dos valores reais.
function criarCliente(identificacaoCliente?: string): ClientePortal {
  const sessao = new Sessao({
    baseUrl: portal.url,
    ...CREDENCIAIS,
    timeoutMs: 500,
    ...(identificacaoCliente ? { identificacaoCliente } : {}),
  });
  const limitador = new Limitador({
    capacidade: 1000,
    intervaloRecargaMs: 1,
    reservaSincronizacao: 0,
  });
  return new ClientePortal(
    {
      baseUrl: portal.url,
      timeoutMs: 200,
      maxFalhas: 4,
      backoffBaseMs: 5,
      backoffMaximoMs: 20,
      esperaManutencaoMs: 20,
    },
    sessao,
    limitador,
  );
}

function entregaDoPortal(codigo: string, extras: Record<string, unknown> = {}) {
  return {
    codigo_rastreio: codigo,
    nota_fiscal: '912097',
    pedido_cliente: 'PED-1',
    destinatario: { nome: 'Loja', cidade: 'Maringá', uf: 'PR' },
    origem: { cidade: 'Goiânia', uf: 'GO' },
    peso_kg: 10.5,
    volumes: 2,
    valor_mercadoria: 100,
    valor_frete: 10,
    status: 'coletada',
    previsao_entrega: '2026-12-10',
    entregue_em: null,
    criado_em: '2026-12-04T17:03:03-03:00',
    atualizado_em: '2026-12-04T18:00:00-03:00',
    ultima_ocorrencia: null,
    ...extras,
  };
}

beforeEach(async () => {
  portal = new PortalFalso();
  await portal.iniciar();
  cliente = criarCliente();
});

afterEach(async () => {
  await portal.parar();
});

describe('sessão', () => {
  it('faz login e manda os cabeçalhos que o portal exige', async () => {
    expect(await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).toEqual({ ok: true });

    const pedidoDeDados = portal.requisicoes.find((r) => r.caminho === '/api/_/v2/entregas');
    expect(pedidoDeDados?.cabecalhos['x-rc-client']).toBe('portal-web/3.4.1');
    expect(pedidoDeDados?.cabecalhos.authorization).toBe('Bearer token-1');
  });

  it('com o token vencido, renova pelo cookie (sem mandar a senha) e repete o pedido', async () => {
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');
    portal.vencerToken();

    expect(await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).toEqual({ ok: true });

    const renovacao = portal.requisicoes.find((r) => r.caminho === '/api/_/auth/renovar');
    expect(renovacao?.cabecalhos.cookie).toContain('rc_rt=renovacao-valida');
    expect(renovacao?.corpo).toBe('');
    expect(portal.quantas('/api/_/auth/sessao')).toBe(1);
  });

  it('o cookie de renovação vai só nas chamadas de autenticação, nunca nas de dados', async () => {
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');
    portal.vencerToken();
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');

    const comCookie = portal.requisicoes.filter((r) => r.cabecalhos.cookie !== undefined);
    expect(comCookie.length).toBeGreaterThan(0);
    expect(comCookie.every((r) => r.caminho.startsWith('/api/_/auth/'))).toBe(true);
  });

  it('login recusado por credencial gera erro próprio, sem tentar de novo', async () => {
    const sessaoErrada = new Sessao({
      baseUrl: portal.url,
      login: CREDENCIAIS.login,
      senha: 'senha-errada',
      timeoutMs: 500,
    });

    await expect(sessaoErrada.garantirLogin()).rejects.toBeInstanceOf(ErroCredenciaisRecusadas);
    expect(portal.quantas('/api/_/auth/sessao')).toBe(1);
  });

  it('várias requisições com o token vencido ao mesmo tempo geram uma única renovação', async () => {
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');
    portal.vencerToken();

    await Promise.all(
      Array.from({ length: 5 }, () => cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')),
    );

    expect(portal.quantas('/api/_/auth/renovar')).toBe(1);
  });

  it('se a renovação for recusada, faz login completo de novo', async () => {
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');
    portal.vencerToken();
    portal.renovacaoAceita = false;

    expect(await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).toEqual({ ok: true });
    expect(portal.quantas('/api/_/auth/sessao')).toBe(2);
  });

  it('não entra em laço infinito se o portal recusar a sessão sem parar', async () => {
    const recusa = json(401, { erro: 'sessao_invalida' });
    portal.forcarRespostas(recusa, recusa, recusa, recusa, recusa);

    await expect(cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).rejects.toThrow(
      ErroPortal,
    );
  });
});

describe('falhas do portal', () => {
  it('tenta de novo após 500, 502 e 503 e termina com sucesso', async () => {
    portal.forcarRespostas(
      json(500, { erro: 'erro_interno' }),
      json(502, {}),
      json(503, { erro: 'servico_indisponivel' }),
    );

    expect(await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).toEqual({ ok: true });
    expect(portal.quantas('/api/_/v2/entregas')).toBe(4);
  });

  it('desiste depois do número máximo de falhas seguidas', async () => {
    const falha = json(500, { erro: 'erro_interno' });
    portal.forcarRespostas(falha, falha, falha, falha, falha);

    await expect(cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).rejects.toThrow(
      ErroTemporario,
    );
    expect(portal.quantas('/api/_/v2/entregas')).toBe(4);
  });

  it('respeita o Retry-After de um 429', async () => {
    portal.forcarRespostas(json(429, { erro: 'limite_excedido' }, { 'retry-after': '1' }));

    const inicio = Date.now();
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');

    expect(Date.now() - inicio).toBeGreaterThanOrEqual(950);
  });

  it('espera a manutenção (503 em HTML) sem contar como falha', async () => {
    const manutencao = { status: 503, html: '<h1>Portal em manutenção</h1>' };
    portal.forcarRespostas(manutencao, manutencao, manutencao, manutencao, manutencao);

    expect(await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).toEqual({ ok: true });
  });

  it('desiste de uma resposta lenta demais e tenta de novo', async () => {
    portal.forcarRespostas({ status: 200, corpo: { lenta: true }, atrasoMs: 400 });

    expect(await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao')).toEqual({ ok: true });
  });

  it('não tenta de novo um erro que não é passageiro (404)', async () => {
    portal.forcarRespostas(json(404, { erro: 'nao_encontrada' }));

    await expect(cliente.obterJson('/api/_/v2/entregas/X', 'historico')).rejects.toThrow(
      expect.objectContaining({ name: 'ErroPortal', status: 404 }),
    );
    expect(portal.quantas('/api/_/v2/entregas/X')).toBe(1);
  });
});

describe('api do portal', () => {
  it('lista entregas, pula item inválido, aceita campo novo e usa o por_pagina da resposta', async () => {
    portal.dados = () => ({
      itens: [
        entregaDoPortal('RC1', { motorista: 'João' }),
        { codigo_rastreio: 'RC2' },
        entregaDoPortal('RC3'),
      ],
      pagina: 1,
      por_pagina: 50,
      total: 3,
      total_paginas: 1,
    });

    const pagina = await listarEntregas(
      cliente,
      {
        pagina: 1,
        porPagina: 100,
        ordenar: 'atualizado_em',
        atualizadoDesde: '2026-12-04T18:00:00-03:00',
      },
      'sincronizacao',
    );

    expect(pagina.entregas.map((e) => e.codigo_rastreio)).toEqual(['RC1', 'RC3']);
    expect(pagina.porPagina).toBe(50);
    const pedido = portal.requisicoes.find((r) => r.caminho.startsWith('/api/_/v2/entregas?'));
    // Mesmo formato que o site manda: horário de Brasília, sem fuso e sem segundos.
    expect(pedido?.caminho).toMatch(/atualizado_desde=2026-12-04T18%3A00$/);
  });

  it('busca o detalhe com o histórico', async () => {
    portal.dados = () => ({
      ...entregaDoPortal('RC1'),
      ocorrencias: [
        {
          tipo: 'entrega_registrada',
          descricao: 'Entrega registrada',
          local: 'Unidade Recife/PE',
          ocorrido_em: '2026-12-04T17:03:03-03:00',
        },
      ],
    });

    const detalhe = await buscarDetalhe(cliente, 'RC1', 'historico');

    expect(detalhe.ocorrencias).toHaveLength(1);
    expect(portal.requisicoes.at(-1)?.caminho).toBe('/api/_/v2/entregas/RC1');
  });
});

describe('lerEstadoDoLimite', () => {
  it('lê os três cabeçalhos de limite como números', () => {
    const cabecalhos = new Headers({
      'x-ratelimit-limit': '40',
      'x-ratelimit-remaining': '38',
      'x-ratelimit-reset': '6',
    });
    expect(lerEstadoDoLimite(cabecalhos)).toEqual({
      limite: 40,
      restantes: 38,
      segundosAteEncher: 6,
    });
  });

  it('deixa de fora o que faltar ou não for número', () => {
    const cabecalhos = new Headers({ 'x-ratelimit-limit': 'muito', 'x-ratelimit-remaining': '3' });
    expect(lerEstadoDoLimite(cabecalhos)).toEqual({ restantes: 3 });
  });
});

describe('cabeçalho X-RC-Client configurável', () => {
  it('usa o valor configurado quando o portal passa a exigir outra versão', async () => {
    portal.clienteExigido = 'portal-web/9.9.9';

    await expect(criarCliente().obterJson('/api/_/v2/entregas', 'sincronizacao')).rejects.toThrow();
    await expect(
      criarCliente('portal-web/9.9.9').obterJson('/api/_/v2/entregas', 'sincronizacao'),
    ).resolves.toBeDefined();
  });
});

describe('renovação antecipada do token', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renova antes de vencer, sem gastar uma requisição com 401', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    portal.validadeDoTokenS = 60;
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');

    vi.setSystemTime(Date.now() + 50_000); // faltam 10 s: menos que a folga de 15 s
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');

    expect(portal.requisicoes.map((r) => r.caminho)).toEqual([
      '/api/_/auth/sessao',
      '/api/_/v2/entregas',
      '/api/_/auth/renovar',
      '/api/_/v2/entregas',
    ]);
  });

  it('não renova enquanto o token ainda tem folga', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    portal.validadeDoTokenS = 60;
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');

    vi.setSystemTime(Date.now() + 30_000);
    await cliente.obterJson('/api/_/v2/entregas', 'sincronizacao');

    expect(portal.quantas('/api/_/auth/renovar')).toBe(0);
  });
});

describe('calcularVencimento', () => {
  it('mede a validade pela hora do portal, não pelo relógio local', () => {
    const agoraNoPortal = new Date(Date.now() - 3_600_000); // portal uma hora "atrasado"
    const expira = new Date(agoraNoPortal.getTime() + 180_000).toISOString();

    const vencimento = calcularVencimento(expira, agoraNoPortal.toUTCString());

    expect(vencimento).not.toBeNull();
    expect(Math.abs((vencimento ?? 0) - (Date.now() + 180_000))).toBeLessThan(1_000);
  });

  it('ignora validade ausente, ilegível, vencida ou curta demais', () => {
    const agora = new Date().toUTCString();
    expect(calcularVencimento(undefined, agora)).toBeNull();
    expect(calcularVencimento('amanhã', agora)).toBeNull();
    expect(calcularVencimento('2026-01-01T00:00:00Z', agora)).toBeNull();
    expect(calcularVencimento(new Date(Date.now() + 20_000).toISOString(), agora)).toBeNull();
  });
});
