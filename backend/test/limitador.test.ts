import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Limitador, type Prioridade } from '../src/portal/limitador.js';

// O relógio é simulado: dá para avançar o tempo sem esperar de verdade.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function limitadorDoPortal() {
  return new Limitador({ capacidade: 20, intervaloRecargaMs: 3000, reservaSincronizacao: 2 });
}

/** Pede uma ficha e devolve uma função que diz se ela já foi liberada. */
function pedir(limitador: Limitador, prioridade: Prioridade) {
  let liberado = false;
  void limitador.adquirir(prioridade).then(() => {
    liberado = true;
  });
  return () => liberado;
}

async function gastar(limitador: Limitador, quantidade: number) {
  for (let i = 0; i < quantidade; i++) await limitador.adquirir('sincronizacao');
}

describe('Limitador', () => {
  it('libera uma rajada de 20 e depois uma ficha a cada 3 segundos', async () => {
    const limitador = limitadorDoPortal();
    await gastar(limitador, 20);

    const vigesimaPrimeira = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(2900);
    expect(vigesimaPrimeira()).toBe(false);

    await vi.advanceTimersByTimeAsync(100);
    expect(vigesimaPrimeira()).toBe(true);
  });

  it('a sincronização passa na frente do histórico', async () => {
    const limitador = limitadorDoPortal();
    await gastar(limitador, 20);

    const historico = pedir(limitador, 'historico');
    const sincronizacao = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(3000);

    expect(sincronizacao()).toBe(true);
    expect(historico()).toBe(false);
  });

  it('o histórico deixa 2 fichas de reserva para a sincronização', async () => {
    const limitador = limitadorDoPortal();
    await gastar(limitador, 17);

    const historico = pedir(limitador, 'historico');
    await vi.advanceTimersByTimeAsync(0);
    expect(historico()).toBe(true);

    const historicoSemReserva = pedir(limitador, 'historico');
    const sincronizacao = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(0);
    expect(sincronizacao()).toBe(true);
    expect(historicoSemReserva()).toBe(false);
  });

  it('obedece uma pausa pedida pelo portal (429 com Retry-After)', async () => {
    const limitador = limitadorDoPortal();
    limitador.pausar(5000);

    const pedido = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(4900);
    expect(pedido()).toBe(false);

    await vi.advanceTimersByTimeAsync(100);
    expect(pedido()).toBe(true);
  });

  it('confia na contagem do portal quando ela é menor que a local', async () => {
    const limitador = limitadorDoPortal();
    limitador.registrarEstado({ restantes: 0 });

    const pedido = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(2900);
    expect(pedido()).toBe(false);

    await vi.advanceTimersByTimeAsync(100);
    expect(pedido()).toBe(true);
  });

  it('nunca sobe as fichas pela contagem do portal (requisições em andamento)', async () => {
    const limitador = limitadorDoPortal();
    await gastar(limitador, 20);
    limitador.registrarEstado({ restantes: 20 });

    const pedido = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(2900);
    expect(pedido()).toBe(false);
  });

  it('adota um limite maior informado pelo portal', async () => {
    const limitador = limitadorDoPortal();
    await gastar(limitador, 20);
    limitador.registrarEstado({ limite: 40, restantes: 0, segundosAteEncher: 120 });

    // Mesmo ritmo (3 s por ficha), mas o balde agora guarda até 40.
    await vi.advanceTimersByTimeAsync(40 * 3000);
    await gastar(limitador, 40);
    const pedido = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(0);
    expect(pedido()).toBe(false);
  });

  it('adota um ritmo de reposição mais rápido medido pelos cabeçalhos', async () => {
    const limitador = limitadorDoPortal();
    await gastar(limitador, 20);
    // Faltam 20 fichas e o balde enche em 20 s: 1 ficha por segundo.
    limitador.registrarEstado({ limite: 20, restantes: 0, segundosAteEncher: 20 });

    const pedido = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(1000);
    expect(pedido()).toBe(true);
  });

  it('adota um limite menor imediatamente', async () => {
    const limitador = limitadorDoPortal();
    limitador.registrarEstado({ limite: 5, restantes: 5, segundosAteEncher: 0 });

    // Mesmo depois de um minuto parado, o balde só guarda 5 fichas.
    await vi.advanceTimersByTimeAsync(60_000);
    await gastar(limitador, 5);
    const pedido = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(0);
    expect(pedido()).toBe(false);
  });

  it('ignora um ritmo absurdo (cabeçalho estranho não dispara o coletor)', async () => {
    const limitador = limitadorDoPortal();
    await gastar(limitador, 20);
    limitador.registrarEstado({ limite: 20, restantes: 0, segundosAteEncher: 0.001 });

    const pedido = pedir(limitador, 'sincronizacao');
    await vi.advanceTimersByTimeAsync(150);
    expect(pedido()).toBe(false);
  });
});
