import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LinhaDoTempo } from './LinhaDoTempo';

const ocorrencias = [
  {
    tipo: 'coleta_realizada',
    descricao: 'Coleta realizada no remetente',
    local: 'Unidade Curitiba/PR',
    ocorrido_em: '2026-12-07T22:09:55.000Z',
  },
  {
    tipo: 'avaria',
    descricao: 'Avaria identificada na carga',
    local: 'Juazeiro do Norte/CE',
    ocorrido_em: '2026-12-07T22:51:25.000Z',
  },
];

describe('LinhaDoTempo', () => {
  it('mostra tipo, descrição, local e data de cada ocorrência, a mais recente primeiro', () => {
    render(<LinhaDoTempo ocorrencias={ocorrencias} />);

    const itens = screen.getAllByRole('listitem');
    expect(itens).toHaveLength(2);
    const [maisRecente, maisAntiga] = itens as [HTMLElement, HTMLElement];
    expect(maisRecente).toHaveTextContent('Avaria identificada na carga');
    expect(within(maisRecente).getByText('avaria')).toBeInTheDocument();
    expect(maisRecente).toHaveTextContent('Juazeiro do Norte/CE');
    expect(within(maisAntiga).getByText('coleta_realizada')).toBeInTheDocument();
  });
});
