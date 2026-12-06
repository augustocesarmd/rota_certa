import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** Caminhos do detalhe e da lista, mantendo filtros e página que estão na URL. */
export function useAbrirEntrega() {
  const { search } = useLocation();
  const navegar = useNavigate();

  const caminhoDa = useCallback(
    (codigo: string) => `/entregas/${encodeURIComponent(codigo)}${search}`,
    [search],
  );
  const abrir = useCallback(
    (codigo: string) => void navegar(caminhoDa(codigo)),
    [navegar, caminhoDa],
  );
  const fechar = useCallback(() => void navegar(`/${search}`), [navegar, search]);

  return { caminhoDa, abrir, fechar };
}
