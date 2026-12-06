/** Espera `ms` milissegundos; se o sinal for acionado (desligamento), termina na hora. */
export function esperar(ms: number, sinal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (sinal?.aborted) return resolve();
    const temporizador = setTimeout(terminar, ms);
    sinal?.addEventListener('abort', terminar, { once: true });

    function terminar() {
      clearTimeout(temporizador);
      sinal?.removeEventListener('abort', terminar);
      resolve();
    }
  });
}
