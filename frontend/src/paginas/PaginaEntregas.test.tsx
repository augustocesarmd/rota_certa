import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaginaEntregas } from './PaginaEntregas';

function item(codigo: string, status: string, destinatario: string) {
  return {
    codigo_rastreio: codigo,
    nota_fiscal: '12345',
    pedido_cliente: 'PED-1',
    destinatario_nome: destinatario,
    destinatario_cidade: 'Campinas',
    destinatario_uf: 'SP',
    origem_cidade: 'Curitiba',
    origem_uf: 'PR',
    status,
    previsao_entrega: '2026-12-10',
    entregue_em: null,
    atualizado_em: '2026-12-06T14:00:00.000Z',
    historico_pendente: false,
  };
}

const RESUMO = {
  total: 2303,
  historicos_pendentes: 2237,
  ultima_gravacao: '2026-12-06T14:00:00.000Z',
  ultima_sincronizacao: new Date().toISOString(),
  por_status: { entregue: 1947, ocorrencia: 12, em_rota_entrega: 40 },
};

const DETALHE = {
  ...item('RC1', 'ocorrencia', 'Atacado Sol'),
  peso_kg: 12.5,
  volumes: 3,
  valor_mercadoria: 1500,
  valor_frete: 80.9,
  criado_em: '2026-12-01T10:00:00.000Z',
  outros_campos: { canal_venda: 'marketplace' },
  ultima_ocorrencia: null,
  ocorrencias: [
    {
      tipo: 'coleta',
      descricao: 'Coletada na origem',
      local: 'Curitiba/PR',
      ocorrido_em: '2026-12-02T09:00:00.000Z',
    },
    {
      tipo: 'ocorrencia',
      descricao: 'Destinatário ausente',
      local: 'Campinas/SP',
      ocorrido_em: '2026-12-05T15:00:00.000Z',
    },
  ],
};

function resposta(corpo: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(corpo), { status }));
}

/** Portal falso da nossa API: responde às três rotas e guarda os endereços chamados. */
function simularApi(
  entregas = [item('RC1', 'ocorrencia', 'Atacado Sol')],
  resumo: object = RESUMO,
) {
  const chamadas: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((endereco: string) => {
      chamadas.push(endereco);
      if (endereco.startsWith('/api/resumo')) return resposta(resumo);
      if (endereco === '/api/entregas/RC1') return resposta(DETALHE);
      if (endereco.startsWith('/api/entregas/'))
        return resposta({ erro: 'entrega_nao_encontrada' }, 404);
      return resposta({
        itens: entregas,
        pagina: 1,
        por_pagina: 20,
        total: entregas.length,
        total_paginas: 1,
      });
    }),
  );
  return chamadas;
}

function renderizar(endereco = '/') {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter initialEntries={[endereco]}>
        <Routes>
          <Route path="/" element={<PaginaEntregas />} />
          <Route path="/entregas/:codigo" element={<PaginaEntregas />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PaginaEntregas', () => {
  beforeEach(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('mostra o resumo, as fichas de status e a lista', async () => {
    simularApi();
    renderizar();

    expect(await screen.findByRole('link', { name: 'RC1' })).toBeInTheDocument();
    const resumo = screen.getByRole('region', { name: 'Resumo' });
    expect(within(resumo).getByText('2.303')).toBeInTheDocument();
    expect(within(resumo).getByText('faltam 2.237')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Entregue 1\.947/ })).toBeInTheDocument();
  });

  it('manda o filtro da URL para a API', async () => {
    const chamadas = simularApi();
    renderizar('/?status=entregue&busca=atacado&pagina=2');

    await screen.findByRole('link', { name: 'RC1' });
    const listagem = chamadas.find((c) => c.startsWith('/api/entregas?'));
    expect(listagem).toContain('status=entregue');
    expect(listagem).toContain('busca=atacado');
    expect(listagem).toContain('pagina=2');
  });

  it('abre o detalhe com o histórico, mais recente primeiro, e os campos novos do portal', async () => {
    simularApi();
    renderizar('/entregas/RC1');

    const painel = await screen.findByRole('dialog', { name: 'Entrega RC1' });
    expect(await within(painel).findByText('Destinatário ausente')).toBeInTheDocument();

    const historico = within(painel)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(historico[0]).toContain('Destinatário ausente');
    expect(historico[1]).toContain('Coletada na origem');
    expect(within(painel).getByText('canal_venda')).toBeInTheDocument();
    expect(within(painel).getByText('marketplace')).toBeInTheDocument();
  });

  it('avisa quando a entrega do link não existe', async () => {
    simularApi();
    renderizar('/entregas/NAO-EXISTE');
    expect(await screen.findByText('Entrega não encontrada.')).toBeInTheDocument();
  });

  it('fecha o painel ao clicar em fechar', async () => {
    simularApi();
    renderizar('/entregas/RC1');

    const painel = await screen.findByRole('dialog', { name: 'Entrega RC1' });
    await userEvent.click(within(painel).getByRole('button', { name: 'Fechar detalhe' }));
    expect(screen.queryByRole('dialog', { name: 'Entrega RC1' })).not.toBeInTheDocument();
  });

  it('mostra o estado de "sem resultado" com botão para limpar os filtros', async () => {
    simularApi([]);
    renderizar('/?busca=inexistente');

    expect(
      await screen.findByText('Nenhuma entrega encontrada para estes filtros.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Limpar filtros' })).toBeInTheDocument();
  });

  it('página além da última mostra a mensagem certa, com caminho de volta à primeira', async () => {
    const chamadas: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((endereco: string) => {
        chamadas.push(endereco);
        if (endereco.startsWith('/api/resumo')) return resposta(RESUMO);
        const pagina = Number(new URL(endereco, 'http://x').searchParams.get('pagina'));
        return resposta({
          itens: pagina === 1 ? [item('RC1', 'ocorrencia', 'Atacado Sol')] : [],
          pagina,
          por_pagina: 20,
          total: 2303,
          total_paginas: 116,
        });
      }),
    );
    renderizar('/?pagina=500');

    expect(await screen.findByText(/A página 500 não existe/)).toBeInTheDocument();
    expect(screen.queryByText(/Nenhuma entrega ainda/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Voltar para a primeira página' }));
    expect(await screen.findByRole('link', { name: 'RC1' })).toBeInTheDocument();
  });

  it('explica a carga inicial quando a base ainda está vazia', async () => {
    simularApi([]);
    renderizar();
    expect(await screen.findByText(/O coletor está fazendo a carga inicial/)).toBeInTheDocument();
  });

  it('durante a carga inicial, mostra que as entregas estão chegando', async () => {
    simularApi(undefined, { ...RESUMO, ultima_sincronizacao: null });
    renderizar();
    expect(
      await screen.findByText('Carga inicial: recebendo entregas do portal'),
    ).toBeInTheDocument();
  });

  it('mantém os dados na tela e avisa quando a API sai do ar', async () => {
    simularApi();
    renderizar();
    await screen.findByRole('link', { name: 'RC1' });

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('falha de rede'))),
    );
    await userEvent.click(screen.getByRole('button', { name: /Entregue 1\.947/ }));

    expect(await screen.findByText(/Sem conexão com o servidor/)).toBeInTheDocument();
  });
});
