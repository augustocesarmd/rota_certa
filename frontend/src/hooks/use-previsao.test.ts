import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { estimarMinutosRestantes, formatarDuracao, usePrevisaoHistoricos } from './use-previsao';

const MINUTO = 60_000;
const INICIO = Date.parse('2026-12-07T22:00:00Z');

describe('estimarMinutosRestantes', () => {
  it('não estima antes de um minuto de medição', () => {
    const amostras = [
      { em: 0, pendentes: 1000 },
      { em: 30_000, pendentes: 980 },
    ];
    expect(estimarMinutosRestantes(amostras)).toBeNull();
  });

  it('divide o que falta pelo ritmo em que a fila caiu', () => {
    // Caiu 40 em 2 minutos: 20 por minuto. Faltam 960: 48 minutos.
    const amostras = [
      { em: 0, pendentes: 1000 },
      { em: 2 * MINUTO, pendentes: 960 },
    ];
    expect(estimarMinutosRestantes(amostras)).toBe(48);
  });

  it('não estima com a fila parada, crescendo ou já vazia', () => {
    expect(
      estimarMinutosRestantes([
        { em: 0, pendentes: 50 },
        { em: MINUTO, pendentes: 50 },
      ]),
    ).toBeNull();
    expect(
      estimarMinutosRestantes([
        { em: 0, pendentes: 50 },
        { em: MINUTO, pendentes: 80 },
      ]),
    ).toBeNull();
    expect(
      estimarMinutosRestantes([
        { em: 0, pendentes: 50 },
        { em: MINUTO, pendentes: 0 },
      ]),
    ).toBeNull();
  });
});

describe('formatarDuracao', () => {
  it('escreve o tempo de forma curta', () => {
    expect(formatarDuracao(0.4)).toBe('menos de 1 min');
    expect(formatarDuracao(12.4)).toBe('12 min');
    expect(formatarDuracao(80)).toBe('1h20');
    expect(formatarDuracao(125)).toBe('2h05');
  });
});

describe('usePrevisaoHistoricos', () => {
  it('passa a mostrar a previsão depois de um minuto e acompanha o ritmo novo', () => {
    const { result, rerender } = renderHook(
      ({ pendentes, lidoEm }) => usePrevisaoHistoricos(pendentes, lidoEm),
      { initialProps: { pendentes: 1000, lidoEm: INICIO } },
    );
    expect(result.current).toBeNull();

    act(() => rerender({ pendentes: 980, lidoEm: INICIO + MINUTO }));
    // 20 por minuto, faltam 980: 49 minutos.
    expect(result.current).toBe('49 min');

    // O ritmo dobra (o portal aumentou o limite): a janela de 2 minutos passa a refletir isso.
    act(() => rerender({ pendentes: 940, lidoEm: INICIO + 2 * MINUTO }));
    act(() => rerender({ pendentes: 900, lidoEm: INICIO + 3 * MINUTO }));
    expect(result.current).toBe('23 min');
  });
});
