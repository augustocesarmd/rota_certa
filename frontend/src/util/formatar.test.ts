import { describe, expect, it } from 'vitest';
import {
  formatarCidadeUf,
  formatarDiaDoPortal,
  formatarHaQuanto,
  formatarMoeda,
  previsaoVencida,
} from './formatar';

const AGORA = new Date('2026-12-06T15:00:00Z').getTime();

describe('formatarHaQuanto', () => {
  it.each([
    [2, 'agora'],
    [12, 'há 12 s'],
    [3 * 60, 'há 3 min'],
    [2 * 3600, 'há 2 h'],
    [86_400, 'há 1 dia'],
    [5 * 86_400, 'há 5 dias'],
  ])('%i segundos atrás vira "%s"', (segundos, esperado) => {
    const iso = new Date(AGORA - segundos * 1000).toISOString();
    expect(formatarHaQuanto(iso, AGORA)).toBe(esperado);
  });

  it('não mostra tempo negativo se o relógio do servidor estiver adiantado', () => {
    expect(formatarHaQuanto(new Date(AGORA + 60_000).toISOString(), AGORA)).toBe('agora');
  });
});

describe('formatarDiaDoPortal', () => {
  it('não troca o dia por causa do fuso horário', () => {
    expect(formatarDiaDoPortal('2026-12-01')).toBe('01/12/2026');
  });

  it('aceita data com hora e mostra traço quando não há data', () => {
    expect(formatarDiaDoPortal('2026-12-01T00:00:00Z')).toBe('01/12/2026');
    expect(formatarDiaDoPortal(null)).toBe('—');
  });
});

describe('previsaoVencida', () => {
  it('é vencida quando a data passou e a entrega não terminou', () => {
    expect(previsaoVencida('2026-12-05', 'em_rota_entrega', AGORA)).toBe(true);
  });

  it('não é vencida se for hoje ou depois', () => {
    expect(previsaoVencida('2026-12-06', 'coletada', AGORA)).toBe(false);
    expect(previsaoVencida('2026-12-20', 'coletada', AGORA)).toBe(false);
  });

  it.each(['entregue', 'cancelada', 'devolvida'])('nunca é vencida se o status é %s', (status) => {
    expect(previsaoVencida('2026-01-01', status, AGORA)).toBe(false);
  });
});

describe('outros formatos', () => {
  it('formata reais em pt-BR', () => {
    expect(formatarMoeda(1234.5).replace(/\s/g, ' ')).toBe('R$ 1.234,50');
    expect(formatarMoeda(null)).toBe('—');
  });

  it('junta cidade e UF', () => {
    expect(formatarCidadeUf('Campinas', 'SP')).toBe('Campinas/SP');
    expect(formatarCidadeUf(null, 'SP')).toBe('SP');
    expect(formatarCidadeUf(null, null)).toBe('—');
  });
});
