import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Paginacao, paginasVisiveis } from './Paginacao';

describe('paginasVisiveis', () => {
  it('mostra tudo quando são poucas páginas', () => {
    expect(paginasVisiveis(2, 4)).toEqual([1, 2, 3, 4]);
  });

  it('usa reticências nos buracos e mantém primeira, última e vizinhas', () => {
    expect(paginasVisiveis(50, 116)).toEqual([1, '…', 49, 50, 51, '…', 116]);
    expect(paginasVisiveis(1, 116)).toEqual([1, 2, '…', 116]);
  });
});

describe('Paginacao', () => {
  it('mostra o intervalo e desabilita "Anterior" na primeira página', () => {
    render(
      <Paginacao pagina={1} totalPaginas={116} total={2303} porPagina={20} aoMudar={() => {}} />,
    );
    expect(screen.getByText(/1–20 de 2\.303/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
  });

  it('mostra o fim correto na última página', () => {
    render(
      <Paginacao pagina={116} totalPaginas={116} total={2303} porPagina={20} aoMudar={() => {}} />,
    );
    expect(screen.getByText(/2\.301–2\.303 de 2\.303/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
  });

  it('avisa a página escolhida', async () => {
    const aoMudar = vi.fn();
    render(<Paginacao pagina={2} totalPaginas={5} total={100} porPagina={20} aoMudar={aoMudar} />);
    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(aoMudar).toHaveBeenCalledWith(3);
  });
});
