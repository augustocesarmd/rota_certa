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
 * `provisoria`: a tela ainda mostra a lista da consulta anterior enquanto a nova não chega.
 * Ela não serve de referência para a chave nova, senão as linhas novas piscariam.
 */
export function useDestaque(
  itens: ItemEntrega[] | undefined,
  chave: string,
  provisoria = false,
): ReadonlySet<string> {
  const anterior = useRef<{ chave: string; versoes: Versoes } | null>(null);
  const [destacados, definirDestacados] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!itens || provisoria) return;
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
  }, [itens, chave, provisoria]);

  return destacados;
}
