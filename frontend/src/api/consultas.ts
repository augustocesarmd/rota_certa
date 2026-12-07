import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ErroApi, buscarJson } from './cliente';
import { esquemaDetalheEntrega, esquemaPaginaEntregas, esquemaResumo } from './esquemas';

// Toda a tela consulta a API a cada 5 segundos: é assim que a mudança do portal "chega".
// Continua consultando mesmo com a aba escondida (janela coberta ou minimizada): a API é local e
// barata, e a tela precisa estar em dia quando alguém voltar a olhar, sem esperar o próximo ciclo.
export const INTERVALO_ATUALIZACAO_MS = 5_000;

export interface FiltroEntregas {
  status: string;
  busca: string;
  pagina: number;
}

export const POR_PAGINA = 20;

export function montarCaminhoEntregas(filtro: FiltroEntregas): string {
  const parametros = new URLSearchParams({
    pagina: String(filtro.pagina),
    por_pagina: String(POR_PAGINA),
  });
  if (filtro.status) parametros.set('status', filtro.status);
  if (filtro.busca) parametros.set('busca', filtro.busca);
  return `/api/entregas?${parametros.toString()}`;
}

export function useEntregas(filtro: FiltroEntregas) {
  return useQuery({
    queryKey: ['entregas', filtro],
    queryFn: ({ signal }) =>
      buscarJson(montarCaminhoEntregas(filtro), esquemaPaginaEntregas, signal),
    refetchInterval: INTERVALO_ATUALIZACAO_MS,
    refetchIntervalInBackground: true,
    // Ao trocar de página ou filtro, a lista antiga fica na tela até a nova chegar.
    placeholderData: keepPreviousData,
  });
}

export function useResumo() {
  return useQuery({
    queryKey: ['resumo'],
    queryFn: ({ signal }) => buscarJson('/api/resumo', esquemaResumo, signal),
    refetchInterval: INTERVALO_ATUALIZACAO_MS,
    refetchIntervalInBackground: true,
  });
}

export function useEntrega(codigo: string | undefined) {
  return useQuery({
    queryKey: ['entrega', codigo],
    queryFn: ({ signal }) =>
      buscarJson(
        `/api/entregas/${encodeURIComponent(codigo ?? '')}`,
        esquemaDetalheEntrega,
        signal,
      ),
    enabled: Boolean(codigo),
    refetchInterval: INTERVALO_ATUALIZACAO_MS,
    refetchIntervalInBackground: true,
    // Entrega inexistente (404) não adianta repetir.
    retry: (tentativas, erro) =>
      !(erro instanceof ErroApi && erro.status === 404) && tentativas < 3,
  });
}
