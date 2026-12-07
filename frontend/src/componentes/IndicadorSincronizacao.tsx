import { useAgora } from '../hooks/use-agora';
import { formatarHaQuanto } from '../util/formatar';

const LIMITE_ATRASO_MS = 2 * 60_000;

interface Propriedades {
  /** Fim do último ciclo completo de sincronização (nulo até a carga inicial terminar). */
  ultimaSincronizacao: string | null;
  /** Última vez que o coletor gravou algo no banco. */
  ultimaGravacao: string | null;
}

/** Ponto colorido + o que o coletor está fazendo com o portal. */
export function IndicadorSincronizacao({ ultimaSincronizacao, ultimaGravacao }: Propriedades) {
  const agora = useAgora(1_000);

  if (!ultimaSincronizacao) {
    // Durante a carga inicial o coletor já grava página por página, mas o ciclo só "fecha"
    // quando todas forem lidas: mostrar que os dados estão chegando, e não um estado parado.
    return ultimaGravacao ? (
      <Indicador
        cor="bg-sky-300 animate-pulse"
        texto="Carga inicial: recebendo entregas do portal"
      />
    ) : (
      <Indicador cor="bg-gray-300" texto="Aguardando a primeira sincronização" />
    );
  }
  const atrasada = agora - new Date(ultimaSincronizacao).getTime() > LIMITE_ATRASO_MS;
  const tempo = formatarHaQuanto(ultimaSincronizacao, agora);
  return atrasada ? (
    <Indicador cor="bg-sinal" texto={`Última sincronização ${tempo}`} />
  ) : (
    <Indicador cor="bg-emerald-400" texto={`Sincronizado ${tempo}`} />
  );
}

function Indicador({ cor, texto }: { cor: string; texto: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-white" role="status">
      <span className={`size-2.5 rounded-full ${cor}`} aria-hidden="true" />
      {texto}
    </p>
  );
}
