import { Link } from 'react-router';
import type { ItemEntrega } from '../api/esquemas';
import {
  formatarCidadeUf,
  formatarDataHora,
  formatarDiaDoPortal,
  formatarHaQuanto,
  previsaoVencida,
} from '../util/formatar';
import { EtiquetaStatus } from './EtiquetaStatus';

interface Propriedades {
  itens: ItemEntrega[];
  destacados: ReadonlySet<string>;
  codigoAberto: string | undefined;
  agora: number;
  caminhoDa: (codigo: string) => string;
  aoAbrir: (codigo: string) => void;
}

const CABECALHOS = [
  'Código',
  'Nota fiscal',
  'Destinatário',
  'Origem',
  'Status',
  'Previsão',
  'Atualizada',
];

/** Lista de entregas no computador. A linha inteira abre o detalhe; o código é o link do teclado. */
export function TabelaEntregas({
  itens,
  destacados,
  codigoAberto,
  agora,
  caminhoDa,
  aoAbrir,
}: Propriedades) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-asfalto-medio">
          <tr>
            {CABECALHOS.map((titulo) => (
              <th key={titulo} scope="col" className="px-4 py-3 font-medium whitespace-nowrap">
                {titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {itens.map((item) => {
            const vencida = previsaoVencida(item.previsao_entrega, item.status, agora);
            return (
              <tr
                key={item.codigo_rastreio}
                onClick={() => aoAbrir(item.codigo_rastreio)}
                className={`cursor-pointer border-t border-linha hover:bg-petroleo-tinta/50 ${
                  item.codigo_rastreio === codigoAberto ? 'bg-petroleo-tinta' : ''
                } ${destacados.has(item.codigo_rastreio) ? 'linha-destacada' : ''}`}
              >
                <td className="px-4 py-3 font-mono text-[13px] font-medium whitespace-nowrap">
                  <Link
                    to={caminhoDa(item.codigo_rastreio)}
                    onClick={(evento) => evento.stopPropagation()}
                    className="text-petroleo underline-offset-2 hover:underline"
                  >
                    {item.codigo_rastreio}
                  </Link>
                </td>
                <td className="px-4 py-3 font-mono text-[13px] whitespace-nowrap">
                  {item.nota_fiscal ?? '—'}
                </td>
                <td className="px-4 py-3">
                  <span className="block">{item.destinatario_nome ?? '—'}</span>
                  <span className="block text-xs text-asfalto-medio">
                    {formatarCidadeUf(item.destinatario_cidade, item.destinatario_uf)}
                  </span>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {formatarCidadeUf(item.origem_cidade, item.origem_uf)}
                </td>
                <td className="px-4 py-3">
                  <EtiquetaStatus status={item.status} />
                </td>
                <td
                  className={`px-4 py-3 whitespace-nowrap ${vencida ? 'font-medium text-sinal-texto' : ''}`}
                >
                  {formatarDiaDoPortal(item.previsao_entrega)}
                  {vencida && <span className="sr-only"> (vencida)</span>}
                </td>
                <td
                  className="px-4 py-3 whitespace-nowrap text-asfalto-medio"
                  title={formatarDataHora(item.atualizado_em)}
                >
                  {formatarHaQuanto(item.atualizado_em, agora)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
