import { formatarNumero } from '../util/formatar';

/** Barra com quantos históricos já foram buscados no portal e, se der para estimar, quanto falta. */
export function ProgressoHistoricos({
  buscados,
  total,
  previsao = null,
}: {
  buscados: number;
  total: number;
  previsao?: string | null;
}) {
  const porcentagem = total === 0 ? 0 : Math.round((buscados / total) * 100);
  const faltam = total - buscados;
  return (
    <>
      <div
        role="progressbar"
        aria-label="Históricos buscados"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={buscados}
        className="my-1 h-2 overflow-hidden rounded-full bg-petroleo-tinta"
      >
        <div className="h-full rounded-full bg-petroleo" style={{ width: `${porcentagem}%` }} />
      </div>
      <span className="sr-only">{porcentagem}% concluído. </span>
      <span className="block text-xs text-asfalto-medio">
        {faltam > 0 ? `faltam ${formatarNumero(faltam)}` : 'todos buscados'}
        {faltam > 0 && previsao ? ` · ≈ ${previsao}` : null}
      </span>
    </>
  );
}
