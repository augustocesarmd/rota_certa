import { useAgora } from '../hooks/use-agora';
import { formatarHaQuanto } from '../util/formatar';

const LIMITE_ATRASO_MS = 2 * 60_000;

/** Ponto colorido + tempo desde a última sincronização com o portal. */
export function IndicadorSincronizacao({
  ultimaSincronizacao,
}: {
  ultimaSincronizacao: string | null;
}) {
  const agora = useAgora(1_000);

  if (!ultimaSincronizacao) {
    return <Indicador cor="bg-gray-300" texto="Aguardando a primeira sincronização" />;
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
