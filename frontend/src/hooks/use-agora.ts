import { useEffect, useState } from 'react';

/** Hora atual, atualizada a cada `intervaloMs`: faz "há 12 s" andar sem nova consulta à API. */
export function useAgora(intervaloMs: number): number {
  const [agora, definirAgora] = useState(() => Date.now());
  useEffect(() => {
    const temporizador = setInterval(() => definirAgora(Date.now()), intervaloMs);
    return () => clearInterval(temporizador);
  }, [intervaloMs]);
  return agora;
}
