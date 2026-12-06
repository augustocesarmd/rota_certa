import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CampoBusca, ESPERA_BUSCA_MS } from './CampoBusca';

describe('CampoBusca', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const campo = () => screen.getByRole('searchbox');

  it('espera 300 ms depois da última tecla antes de avisar', () => {
    const aoMudar = vi.fn();
    render(<CampoBusca valor="" aoMudar={aoMudar} />);

    fireEvent.change(campo(), { target: { value: 'ata' } });
    act(() => vi.advanceTimersByTime(ESPERA_BUSCA_MS - 1));
    fireEvent.change(campo(), { target: { value: 'atacado' } });
    act(() => vi.advanceTimersByTime(ESPERA_BUSCA_MS - 1));
    expect(aoMudar).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(aoMudar).toHaveBeenCalledExactlyOnceWith('atacado');
  });

  it('acompanha a URL quando o filtro é limpo por fora', () => {
    const { rerender } = render(<CampoBusca valor="atacado" aoMudar={() => {}} />);
    expect(campo()).toHaveValue('atacado');

    rerender(<CampoBusca valor="" aoMudar={() => {}} />);
    expect(campo()).toHaveValue('');
  });

  it('não apaga o que a pessoa continua digitando quando a URL devolve a busca anterior', () => {
    const aoMudar = vi.fn();
    const { rerender } = render(<CampoBusca valor="" aoMudar={aoMudar} />);

    fireEvent.change(campo(), { target: { value: 'ab' } });
    act(() => vi.advanceTimersByTime(ESPERA_BUSCA_MS));
    fireEvent.change(campo(), { target: { value: 'abc' } });
    rerender(<CampoBusca valor="ab" aoMudar={aoMudar} />);

    expect(campo()).toHaveValue('abc');
  });
});
