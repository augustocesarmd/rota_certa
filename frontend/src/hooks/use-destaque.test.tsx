import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemEntrega } from '../api/esquemas';
import { DURACAO_DESTAQUE_MS, detectarMudancas, useDestaque, versoesDe } from './use-destaque';

function entrega(codigo: string, atualizadoEm: string): ItemEntrega {
  return {
    codigo_rastreio: codigo,
    nota_fiscal: null,
    pedido_cliente: null,
    destinatario_nome: null,
    destinatario_cidade: null,
    destinatario_uf: null,
    origem_cidade: null,
    origem_uf: null,
    status: 'coletada',
    previsao_entrega: null,
    entregue_em: null,
    atualizado_em: atualizadoEm,
    historico_pendente: false,
  };
}

describe('detectarMudancas', () => {
  it('aponta as entregas novas e as com atualizado_em diferente', () => {
    const antes = versoesDe([
      entrega('A', '2026-12-06T10:00:00Z'),
      entrega('B', '2026-12-06T10:00:00Z'),
    ]);
    const agora = [
      entrega('A', '2026-12-06T10:00:00Z'),
      entrega('B', '2026-12-06T10:05:00Z'),
      entrega('C', '2026-12-06T10:06:00Z'),
    ];
    expect(detectarMudancas(antes, agora)).toEqual(['B', 'C']);
  });
});

describe('useDestaque', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const inicial = [entrega('A', '2026-12-06T10:00:00Z')];
  const alterada = [entrega('A', '2026-12-06T10:05:00Z')];

  it('não destaca a primeira leitura', () => {
    const { result } = renderHook(() => useDestaque(inicial, 'x'));
    expect(result.current.size).toBe(0);
  });

  it('destaca a linha que mudou e apaga o destaque depois de 3 segundos', () => {
    const { result, rerender } = renderHook(({ itens }) => useDestaque(itens, 'x'), {
      initialProps: { itens: inicial },
    });
    rerender({ itens: alterada });
    expect(result.current.has('A')).toBe(true);

    act(() => vi.advanceTimersByTime(DURACAO_DESTAQUE_MS));
    expect(result.current.size).toBe(0);
  });

  it('não pisca a lista inteira ao trocar de filtro ou de página', () => {
    const { result, rerender } = renderHook(({ itens, chave }) => useDestaque(itens, chave), {
      initialProps: { itens: inicial, chave: 'pagina1' },
    });
    rerender({ itens: [entrega('Z', '2026-12-06T11:00:00Z')], chave: 'pagina2' });
    expect(result.current.size).toBe(0);
  });

  it('não destaca nada ao trocar de filtro enquanto a lista antiga aparece como provisória', () => {
    const { result, rerender } = renderHook(
      ({ itens, chave, provisoria }) => useDestaque(itens, chave, provisoria),
      { initialProps: { itens: inicial, chave: 'todas', provisoria: false } },
    );
    // A tela continua mostrando a lista do filtro anterior até a nova chegar.
    rerender({ itens: inicial, chave: 'ocorrencia', provisoria: true });
    rerender({
      itens: [entrega('Z', '2026-12-06T11:00:00Z')],
      chave: 'ocorrencia',
      provisoria: false,
    });

    expect(result.current.size).toBe(0);
  });
});
