import { describe, expect, it } from 'vitest';
import { formatarLinha } from '../src/formato-log.js';
import { explicarStatus } from '../src/portal/erros.js';

describe('formatarLinha', () => {
  it('põe a mensagem na frente e os campos em palavras, sem os de controle', () => {
    const linha = formatarLinha({
      level: 30,
      time: 1,
      pid: 7,
      hostname: 'x',
      msg: 'Sincronização: nada mudou no portal',
      totalNaBase: 2969,
      historicosPendentes: 1744,
      esperaMs: 740,
    });
    expect(linha).toBe(
      'Sincronização: nada mudou no portal · total na base: 2.969 · históricos na fila: 1.744 · espera: 0,7 s',
    );
  });

  it('mostra só a mensagem de um erro', () => {
    expect(formatarLinha({ msg: 'Falhou', err: new Error('sem rede') })).toBe(
      'Falhou · erro: sem rede',
    );
  });
});

describe('explicarStatus', () => {
  it('traduz os códigos HTTP que o portal usa', () => {
    expect(explicarStatus(503)).toBe('503: portal indisponível no momento');
    expect(explicarStatus(502)).toBe('502: o portal não conseguiu falar com o próprio servidor');
    expect(explicarStatus(418)).toBe('418: resposta inesperada do portal');
  });
});
