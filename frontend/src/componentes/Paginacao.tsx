import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatarNumero } from '../util/formatar';

interface Propriedades {
  pagina: number;
  totalPaginas: number;
  total: number;
  porPagina: number;
  aoMudar: (pagina: number) => void;
}

/** Números de página a mostrar: primeira, última e a vizinhança da atual, com "…" nos buracos. */
export function paginasVisiveis(atual: number, total: number): (number | '…')[] {
  const desejadas = new Set([1, total, atual - 1, atual, atual + 1]);
  const ordenadas = [...desejadas].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const resultado: (number | '…')[] = [];
  ordenadas.forEach((numero, indice) => {
    const anterior = ordenadas[indice - 1];
    if (anterior !== undefined && numero - anterior > 1) resultado.push('…');
    resultado.push(numero);
  });
  return resultado;
}

export function Paginacao({ pagina, totalPaginas, total, porPagina, aoMudar }: Propriedades) {
  const primeiro = total === 0 ? 0 : (pagina - 1) * porPagina + 1;
  const ultimo = Math.min(pagina * porPagina, total);

  return (
    <nav
      aria-label="Paginação"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-linha px-4 py-3"
    >
      <p className="text-sm text-asfalto-medio">
        {formatarNumero(primeiro)}–{formatarNumero(ultimo)} de {formatarNumero(total)}
      </p>

      <div className="flex items-center gap-1">
        <BotaoPagina
          desabilitado={pagina <= 1}
          aoClicar={() => aoMudar(pagina - 1)}
          rotulo="Anterior"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </BotaoPagina>

        <p className="px-3 text-sm md:hidden">
          página {formatarNumero(pagina)} de {formatarNumero(totalPaginas)}
        </p>
        <ul className="hidden items-center gap-1 md:flex">
          {paginasVisiveis(pagina, totalPaginas).map((item, indice) => (
            <li key={`${item}-${indice}`}>
              {item === '…' ? (
                <span className="px-2 text-asfalto-medio">…</span>
              ) : (
                <button
                  type="button"
                  onClick={() => aoMudar(item)}
                  aria-current={item === pagina ? 'page' : undefined}
                  aria-label={`Página ${item}`}
                  className={`min-h-11 min-w-11 rounded-controle px-2 text-sm ${
                    item === pagina
                      ? 'bg-petroleo font-medium text-white'
                      : 'text-asfalto hover:bg-petroleo-tinta'
                  }`}
                >
                  {formatarNumero(item)}
                </button>
              )}
            </li>
          ))}
        </ul>

        <BotaoPagina
          desabilitado={pagina >= totalPaginas}
          aoClicar={() => aoMudar(pagina + 1)}
          rotulo="Próxima"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </BotaoPagina>
      </div>
    </nav>
  );
}

function BotaoPagina({
  desabilitado,
  aoClicar,
  rotulo,
  children,
}: {
  desabilitado: boolean;
  aoClicar: () => void;
  rotulo: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={desabilitado}
      onClick={aoClicar}
      aria-label={rotulo}
      className="flex min-h-11 min-w-11 items-center justify-center rounded-controle text-asfalto hover:bg-petroleo-tinta disabled:text-asfalto-suave disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
