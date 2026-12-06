// Formatação de valores para a tela. Tudo em pt-BR e no fuso de Brasília.

const FUSO = 'America/Sao_Paulo';

const formatoMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const formatoNumero = new Intl.NumberFormat('pt-BR');
const formatoPeso = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const formatoData = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, dateStyle: 'short' });
const formatoDataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  dateStyle: 'short',
  timeStyle: 'short',
});
const formatoHora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, timeStyle: 'short' });

const SEM_VALOR = '—';

export const formatarMoeda = (valor: number | null) =>
  valor === null ? SEM_VALOR : formatoMoeda.format(valor);

export const formatarNumero = (valor: number) => formatoNumero.format(valor);

export const formatarPeso = (valor: number | null) =>
  valor === null ? SEM_VALOR : `${formatoPeso.format(valor)} kg`;

/** Data "só dia" do portal (AAAA-MM-DD), sem converter fuso para não voltar um dia. */
export function formatarDiaDoPortal(dia: string | null): string {
  if (!dia) return SEM_VALOR;
  const [ano, mes, diaDoMes] = dia.slice(0, 10).split('-');
  return ano && mes && diaDoMes ? `${diaDoMes}/${mes}/${ano}` : dia;
}

export const formatarData = (iso: string | null) =>
  iso ? formatoData.format(new Date(iso)) : SEM_VALOR;

export const formatarDataHora = (iso: string | null) =>
  iso ? formatoDataHora.format(new Date(iso)) : SEM_VALOR;

export const formatarHora = (iso: string) => formatoHora.format(new Date(iso));

/** "agora", "há 12 s", "há 3 min", "há 2 h", "há 5 dias". */
export function formatarHaQuanto(iso: string, agora: number): string {
  const segundos = Math.max(0, Math.round((agora - new Date(iso).getTime()) / 1000));
  if (segundos < 5) return 'agora';
  if (segundos < 60) return `há ${segundos} s`;
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

/** Previsão vencida: data anterior a hoje (em Brasília) e entrega ainda não finalizada. */
export function previsaoVencida(previsao: string | null, status: string, agora: number): boolean {
  if (!previsao || status === 'entregue' || status === 'cancelada' || status === 'devolvida') {
    return false;
  }
  const hoje = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO }).format(new Date(agora));
  return previsao.slice(0, 10) < hoje;
}

/** "Campinas/SP"; ausente vira "—". */
export function formatarCidadeUf(cidade: string | null, uf: string | null): string {
  return [cidade, uf].filter(Boolean).join('/') || SEM_VALOR;
}
