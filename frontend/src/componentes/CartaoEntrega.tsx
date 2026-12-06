import { Link } from 'react-router';
import type { ItemEntrega } from '../api/esquemas';
import {
  formatarCidadeUf,
  formatarDiaDoPortal,
  formatarHaQuanto,
  previsaoVencida,
} from '../util/formatar';
import { EtiquetaStatus } from './EtiquetaStatus';

interface Propriedades {
  item: ItemEntrega;
  destacada: boolean;
  agora: number;
  caminho: string;
}

/** Uma entrega na lista do celular: cartão tocável por inteiro. */
export function CartaoEntrega({ item, destacada, agora, caminho }: Propriedades) {
  const vencida = previsaoVencida(item.previsao_entrega, item.status, agora);
  return (
    <li>
      <Link
        to={caminho}
        className={`block min-h-11 space-y-2 rounded-controle border border-linha bg-white p-3 ${
          destacada ? 'linha-destacada' : ''
        }`}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="font-mono text-[13px] font-medium text-petroleo">
            {item.codigo_rastreio}
          </span>
          <EtiquetaStatus status={item.status} />
        </span>
        <span className="block">
          <span className="block">{item.destinatario_nome ?? '—'}</span>
          <span className="block text-xs text-asfalto-medio">
            {formatarCidadeUf(item.destinatario_cidade, item.destinatario_uf)}
          </span>
        </span>
        <span className="flex justify-between text-xs text-asfalto-medio">
          <span className={vencida ? 'font-medium text-sinal-texto' : ''}>
            Previsão {formatarDiaDoPortal(item.previsao_entrega)}
            {vencida && ' (vencida)'}
          </span>
          <span>{formatarHaQuanto(item.atualizado_em, agora)}</span>
        </span>
      </Link>
    </li>
  );
}
