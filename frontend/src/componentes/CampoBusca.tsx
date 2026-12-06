import { Search } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';

export const ESPERA_BUSCA_MS = 300;

interface Propriedades {
  /** Valor atual da busca (vem da URL). */
  valor: string;
  aoMudar: (texto: string) => void;
}

/** Campo de busca que só avisa a tela 300 ms depois da última tecla. */
export function CampoBusca({ valor, aoMudar }: Propriedades) {
  const [texto, definirTexto] = useState(valor);
  const [emitido, definirEmitido] = useState(valor);
  const [valorAnterior, definirValorAnterior] = useState(valor);

  // A URL mudou por fora (ex.: "Limpar filtros"): o campo acompanha.
  // Se a mudança foi a que nós mesmos emitimos, não mexe no que a pessoa está digitando.
  if (valor !== valorAnterior) {
    definirValorAnterior(valor);
    if (valor !== emitido) {
      definirTexto(valor);
      definirEmitido(valor);
    }
  }

  const emitir = useEffectEvent((novoTexto: string) => aoMudar(novoTexto));

  useEffect(() => {
    if (texto === emitido) return;
    const temporizador = setTimeout(() => {
      definirEmitido(texto);
      emitir(texto);
    }, ESPERA_BUSCA_MS);
    return () => clearTimeout(temporizador);
  }, [texto, emitido]);

  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-asfalto-medio"
        aria-hidden="true"
      />
      <input
        type="search"
        value={texto}
        onChange={(evento) => definirTexto(evento.target.value)}
        aria-label="Buscar por código, nota fiscal, pedido ou destinatário"
        placeholder="Código, NF, pedido ou destinatário"
        className="h-11 w-full rounded-controle border border-linha bg-white pr-3 pl-10 text-sm placeholder:text-asfalto-medio"
      />
    </div>
  );
}
