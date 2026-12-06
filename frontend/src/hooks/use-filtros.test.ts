import { describe, expect, it } from 'vitest';
import { aplicarMudanca, lerFiltro } from './use-filtros';

describe('lerFiltro', () => {
  it('lê status, busca e página da URL', () => {
    const filtro = lerFiltro(new URLSearchParams('status=entregue&busca=atacado&pagina=3'));
    expect(filtro).toEqual({ status: 'entregue', busca: 'atacado', pagina: 3 });
  });

  it('usa a primeira página quando o valor é inválido', () => {
    expect(lerFiltro(new URLSearchParams('pagina=abc')).pagina).toBe(1);
    expect(lerFiltro(new URLSearchParams('pagina=-2')).pagina).toBe(1);
    expect(lerFiltro(new URLSearchParams('pagina=1.5')).pagina).toBe(1);
  });
});

describe('aplicarMudanca', () => {
  it('trocar o status volta para a primeira página', () => {
    const resultado = aplicarMudanca(new URLSearchParams('status=coletada&pagina=4'), {
      status: 'entregue',
    });
    expect(resultado.toString()).toBe('status=entregue');
  });

  it('trocar só a página mantém os filtros', () => {
    const resultado = aplicarMudanca(new URLSearchParams('status=entregue&busca=ab'), {
      pagina: 2,
    });
    expect(lerFiltro(resultado)).toEqual({ status: 'entregue', busca: 'ab', pagina: 2 });
  });

  it('valor vazio remove o parâmetro da URL', () => {
    const resultado = aplicarMudanca(new URLSearchParams('status=entregue&busca=ab'), {
      status: '',
    });
    expect(resultado.toString()).toBe('busca=ab');
  });
});
