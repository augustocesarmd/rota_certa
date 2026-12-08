// Formato legível do log: uma linha por acontecimento, com a mensagem na frente e os dados
// em palavras ("total na base: 2969", "espera: 0,7 s"). Feito para ler no terminal, ao vivo.
// LOG_FORMATO=json devolve o formato de máquina (uma linha JSON), próprio para ferramentas de log.

/** Campos que o pino coloca em toda linha e que não ajudam a entender o acontecimento. */
const CAMPOS_DE_CONTROLE = new Set(['level', 'time', 'pid', 'hostname', 'msg']);

/** Nomes com acento, que o código não usa nos identificadores. */
const ROTULOS: Record<string, string> = {
  historicosPendentes: 'históricos na fila',
  pendentes: 'históricos na fila',
  duracaoMs: 'duração',
  codigo: 'código',
  pagina: 'página',
  totalPaginas: 'total de páginas',
  fimEm: 'acesso até',
  err: 'erro',
};

/** "totalNaBase" vira "total na base"; "esperaMs" vira "espera". */
function nomeLegivel(campo: string): string {
  const rotulo = ROTULOS[campo];
  if (rotulo) return rotulo;
  return campo
    .replace(/Ms$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

function valorLegivel(campo: string, valor: unknown): string {
  if (campo.endsWith('Ms') && typeof valor === 'number') {
    return `${(valor / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
  }
  if (typeof valor === 'number') return valor.toLocaleString('pt-BR');
  if (valor instanceof Object && 'message' in valor) return String(valor.message);
  if (typeof valor === 'object' && valor !== null) return JSON.stringify(valor);
  return String(valor);
}

/** Monta "mensagem · campo: valor · campo: valor" a partir de uma linha de log do pino. */
export function formatarLinha(log: Record<string, unknown>, chaveDaMensagem = 'msg'): string {
  const mensagem = String(log[chaveDaMensagem] ?? '');
  const campos = Object.entries(log)
    .filter(([campo]) => !CAMPOS_DE_CONTROLE.has(campo) && campo !== chaveDaMensagem)
    .map(([campo, valor]) => `${nomeLegivel(campo)}: ${valorLegivel(campo, valor)}`);
  return [mensagem, ...campos].join(' · ');
}
