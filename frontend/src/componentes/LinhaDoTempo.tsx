import type { Ocorrencia } from '../api/esquemas';
import { formatarDataHora } from '../util/formatar';

/** Histórico vertical, da ocorrência mais recente para a mais antiga. */
export function LinhaDoTempo({ ocorrencias }: { ocorrencias: Ocorrencia[] }) {
  const maisRecentesPrimeiro = [...ocorrencias].reverse();
  return (
    <ol className="space-y-4">
      {maisRecentesPrimeiro.map((ocorrencia, indice) => (
        <li key={`${ocorrencia.ocorrido_em}-${indice}`} className="relative pl-6">
          <span
            aria-hidden="true"
            className={`absolute top-1.5 left-0 size-3 rounded-full ${
              indice === 0 ? 'bg-sinal ring-4 ring-sinal-tinta' : 'bg-linha'
            }`}
          />
          <p className="font-medium">{ocorrencia.descricao ?? ocorrencia.tipo}</p>
          <p className="text-xs text-asfalto-medio">
            {ocorrencia.local ? `${ocorrencia.local} · ` : ''}
            <time dateTime={ocorrencia.ocorrido_em} className="font-mono">
              {formatarDataHora(ocorrencia.ocorrido_em)}
            </time>
          </p>
        </li>
      ))}
    </ol>
  );
}
