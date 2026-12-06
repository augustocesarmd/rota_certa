import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import type { FiltroEntregas } from '../api/consultas';

// Filtros e página vivem na URL (?status=entregue&busca=atacado&pagina=2):
// recarregar a página ou mandar o link mantém o mesmo resultado.

export function lerFiltro(parametros: URLSearchParams): FiltroEntregas {
  const pagina = Number(parametros.get('pagina'));
  return {
    status: parametros.get('status') ?? '',
    busca: parametros.get('busca') ?? '',
    pagina: Number.isInteger(pagina) && pagina >= 1 ? pagina : 1,
  };
}

export function aplicarMudanca(
  parametros: URLSearchParams,
  mudanca: Partial<FiltroEntregas>,
): URLSearchParams {
  const atual = lerFiltro(parametros);
  // Mudar o status ou a busca volta para a primeira página.
  const novo: FiltroEntregas = {
    ...atual,
    ...mudanca,
    pagina: mudanca.pagina ?? 1,
  };
  const resultado = new URLSearchParams(parametros);
  for (const [chave, valor] of Object.entries(novo)) {
    const vazio = valor === '' || (chave === 'pagina' && valor === 1);
    if (vazio) resultado.delete(chave);
    else resultado.set(chave, String(valor));
  }
  return resultado;
}

export function useFiltros() {
  const [parametros, definirParametros] = useSearchParams();
  const filtro = lerFiltro(parametros);

  const alterar = useCallback(
    (mudanca: Partial<FiltroEntregas>) =>
      definirParametros((anterior) => aplicarMudanca(anterior, mudanca), { replace: true }),
    [definirParametros],
  );

  const limpar = useCallback(
    () => definirParametros(new URLSearchParams(), { replace: true }),
    [definirParametros],
  );

  return { filtro, alterar, limpar, filtrosAtivos: Boolean(filtro.status || filtro.busca) };
}
