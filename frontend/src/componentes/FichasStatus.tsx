import { aparenciaDoStatus, ordenarStatus } from '../util/status';
import { formatarNumero } from '../util/formatar';

interface Propriedades {
  contagens: Record<string, number>;
  total: number;
  selecionado: string;
  aoSelecionar: (status: string) => void;
}

/** Fichas de filtro por status: clicar filtra, clicar de novo limpa. */
export function FichasStatus({ contagens, total, selecionado, aoSelecionar }: Propriedades) {
  return (
    <div
      role="group"
      aria-label="Filtrar por status"
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
    >
      <Ficha ativa={selecionado === ''} aoClicar={() => aoSelecionar('')}>
        Todas {formatarNumero(total)}
      </Ficha>
      {ordenarStatus(Object.keys(contagens)).map((status) => (
        <Ficha
          key={status}
          ativa={selecionado === status}
          aoClicar={() => aoSelecionar(selecionado === status ? '' : status)}
        >
          {aparenciaDoStatus(status).rotulo} {formatarNumero(contagens[status] ?? 0)}
        </Ficha>
      ))}
    </div>
  );
}

function Ficha({
  ativa,
  aoClicar,
  children,
}: {
  ativa: boolean;
  aoClicar: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={ativa}
      onClick={aoClicar}
      className={`min-h-11 shrink-0 rounded-full border px-4 text-sm whitespace-nowrap ${
        ativa
          ? 'border-petroleo bg-petroleo-tinta font-medium text-petroleo'
          : 'border-linha bg-white text-asfalto-medio hover:bg-petroleo-tinta/50'
      }`}
    >
      {children}
    </button>
  );
}
