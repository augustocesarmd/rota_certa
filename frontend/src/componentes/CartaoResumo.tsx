import type { ReactNode } from 'react';

interface Propriedades {
  titulo: string;
  valor: string;
  /** Omitido quando o próprio conteúdo (children) já traz a legenda. */
  legenda?: string;
  /** Rosa: algo precisa de atenção. */
  alerta?: boolean;
  /** Se informado, o cartão vira um botão (usado para filtrar a lista). */
  aoClicar?: () => void;
  children?: ReactNode;
}

export function CartaoResumo({ titulo, valor, legenda, alerta, aoClicar, children }: Propriedades) {
  const conteudo = (
    <>
      <span className="text-sm font-medium text-asfalto-medio">{titulo}</span>
      <span
        className={`block text-[28px] leading-9 font-semibold ${alerta ? 'text-rose-800' : 'text-asfalto'}`}
      >
        {valor}
      </span>
      {children}
      {legenda && <span className="block text-xs text-asfalto-medio">{legenda}</span>}
    </>
  );
  const classes = `flex h-full w-full flex-col items-stretch justify-start rounded-cartao bg-white p-4 text-left shadow-cartao ${alerta ? 'ring-1 ring-rose-200' : ''}`;

  return aoClicar ? (
    <button type="button" onClick={aoClicar} className={`${classes} hover:bg-petroleo-tinta/40`}>
      {conteudo}
    </button>
  ) : (
    <div className={classes}>{conteudo}</div>
  );
}
