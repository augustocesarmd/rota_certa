// Mapa de status do portal: rótulo e cores. Um status novo vira o código como veio, em cinza.

export interface AparenciaStatus {
  rotulo: string;
  classes: string;
}

const APARENCIAS: Record<string, AparenciaStatus> = {
  aguardando_coleta: { rotulo: 'Aguardando coleta', classes: 'bg-slate-100 text-slate-700' },
  coletada: { rotulo: 'Coletada', classes: 'bg-sky-50 text-sky-800' },
  em_transferencia: {
    rotulo: 'Em transferência',
    classes: 'bg-petroleo-tinta text-petroleo',
  },
  em_rota_entrega: { rotulo: 'Saiu para entrega', classes: 'bg-sinal-tinta text-sinal-texto' },
  entregue: { rotulo: 'Entregue', classes: 'bg-emerald-50 text-emerald-800' },
  ocorrencia: { rotulo: 'Com ocorrência', classes: 'bg-rose-50 text-rose-800' },
  devolvida: { rotulo: 'Devolvida', classes: 'bg-zinc-100 text-zinc-700' },
  cancelada: { rotulo: 'Cancelada', classes: 'bg-zinc-50 text-zinc-500 line-through' },
};

const APARENCIA_DESCONHECIDA = 'bg-zinc-100 text-zinc-700';

export function aparenciaDoStatus(status: string): AparenciaStatus {
  return APARENCIAS[status] ?? { rotulo: status, classes: APARENCIA_DESCONHECIDA };
}

/** Status que contam como "em andamento" no resumo. */
export const STATUS_EM_ANDAMENTO = [
  'aguardando_coleta',
  'coletada',
  'em_transferencia',
  'em_rota_entrega',
] as const;

/** Ordem das fichas de filtro; status novos entram depois, em ordem alfabética. */
const ORDEM_CONHECIDA = Object.keys(APARENCIAS);

export function ordenarStatus(codigos: string[]): string[] {
  const conhecidos = ORDEM_CONHECIDA.filter((codigo) => codigos.includes(codigo));
  const novos = codigos.filter((codigo) => !ORDEM_CONHECIDA.includes(codigo)).sort();
  return [...conhecidos, ...novos];
}
