import { useEffect, useRef, useState } from 'react';

// Previsão de quando a fila de históricos termina, pelo ritmo em que ela vem caindo.
// Não depende do limite do portal: se ele mudar, o ritmo muda e a previsão acompanha.

/** Só as leituras dos últimos 2 minutos contam, para o ritmo novo aparecer logo. */
const JANELA_MS = 2 * 60_000;
/** Antes de 1 minuto de medição, a estimativa seria só ruído. */
const MEDICAO_MINIMA_MS = 60_000;

export interface Amostra {
  em: number;
  pendentes: number;
}

/** Minutos que faltam, ou null se ainda não dá para estimar (pouca medição, fila parada ou vazia). */
export function estimarMinutosRestantes(amostras: readonly Amostra[]): number | null {
  const primeira = amostras[0];
  const ultima = amostras.at(-1);
  if (!primeira || !ultima || ultima.pendentes === 0) return null;
  const decorridoMs = ultima.em - primeira.em;
  const baixou = primeira.pendentes - ultima.pendentes;
  if (decorridoMs < MEDICAO_MINIMA_MS || baixou <= 0) return null;
  const porMinuto = baixou / (decorridoMs / 60_000);
  return ultima.pendentes / porMinuto;
}

export function formatarDuracao(minutos: number): string {
  if (minutos < 1) return 'menos de 1 min';
  const inteiros = Math.round(minutos);
  if (inteiros < 60) return `${inteiros} min`;
  const horas = Math.floor(inteiros / 60);
  return `${horas}h${String(inteiros % 60).padStart(2, '0')}`;
}

/**
 * Recebe o número de históricos pendentes a cada leitura do resumo (`lidoEm` = hora da leitura)
 * e devolve a previsão já formatada, ou null enquanto não há como estimar.
 */
export function usePrevisaoHistoricos(
  pendentes: number | undefined,
  lidoEm: number,
): string | null {
  const amostras = useRef<Amostra[]>([]);
  const [previsao, definirPrevisao] = useState<string | null>(null);

  useEffect(() => {
    if (pendentes === undefined || lidoEm === 0) return;
    const recentes = amostras.current.filter((amostra) => amostra.em >= lidoEm - JANELA_MS);
    recentes.push({ em: lidoEm, pendentes });
    amostras.current = recentes;
    const minutos = estimarMinutosRestantes(recentes);
    definirPrevisao(minutos === null ? null : formatarDuracao(minutos));
  }, [pendentes, lidoEm]);

  return previsao;
}
