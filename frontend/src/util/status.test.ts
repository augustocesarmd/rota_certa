import { describe, expect, it } from 'vitest';
import { aparenciaDoStatus, ordenarStatus } from './status';

describe('aparenciaDoStatus', () => {
  it('traduz os status conhecidos do portal', () => {
    expect(aparenciaDoStatus('em_rota_entrega').rotulo).toBe('Saiu para entrega');
  });

  it('mostra um status novo como veio, sem quebrar', () => {
    expect(aparenciaDoStatus('extraviada').rotulo).toBe('extraviada');
  });
});

describe('ordenarStatus', () => {
  it('segue a ordem do fluxo e põe os novos no fim', () => {
    expect(ordenarStatus(['entregue', 'zebra', 'coletada', 'alfa'])).toEqual([
      'coletada',
      'entregue',
      'alfa',
      'zebra',
    ]);
  });
});
