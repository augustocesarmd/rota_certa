import { useEffect, useRef, useState } from 'react';
import type { ItemEntrega } from '../api/esquemas';

export const DURACAO_DESTAQUE_MS = 3_000;

type Versoes = ReadonlyMap<string, string>;

export function versoesDe(itens: ItemEntrega[]): Versoes {
  return new Map(itens.map((item) => [item.codigo_rastreio, item.atualizado_em]));
}

/** Códigos que são novos ou mudaram (atualizado_em diferente) em relação à leitura anterior. */
export function detectarMudancas(anterior: Versoes, itens: ItemEntrega[]): string[] {
  return itens
    .filter((item) => anterior.get(item.codigo_rastreio) !== item.atualizado_em)
    .map((item) => item.codigo_rastreio);
}

/**
 * Informa quais linhas acabaram de mudar, para destacá-las por alguns segundos.
 * `chave` identifica a consulta (filtro + página): ao trocá-la, a lista toda é "nova"
 * e não deve piscar, então só se guarda a referência.
 */
export function useDestaque(itens: ItemEntrega[] | undefined, chave: string): ReadonlySet<string> {
  const anterior = useRef<{ chave: string; versoes: Versoes } | null>(null);
  const [destacados, definirDestacados] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!itens) return;
    const base = anterior.current;
    anterior.current = { chave, versoes: versoesDe(itens) };
    if (!base || base.chave !== chave) return;

    const mudancas = detectarMudancas(base.versoes, itens);
    if (mudancas.length === 0) return;

    definirDestacados((atuais) => new Set([...atuais, ...mudancas]));
    // Sem limpeza do temporizador de propósito: uma nova leitura não pode deixar uma linha
    // anterior destacada para sempre. Atualizar o estado depois de desmontar não tem efeito.
    setTimeout(() => {
      definirDestacados((atuais) => new Set([...atuais].filter((c) => !mudancas.includes(c))));
    }, DURACAO_DESTAQUE_MS);
  }, [itens, chave]);

  return destacados;
}
