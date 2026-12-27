"use client";

import { useSyncExternalStore } from "react";

/** Um estado só para a tela toda, fora do React: quem usa vê sempre o mesmo valor. */
export function criarLoja<T extends object>(vazio: T) {
  let estado = vazio;
  const ouvintes = new Set<() => void>();
  const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
  return {
    agora: () => estado,
    mudar: (x: Partial<T>) => { estado = { ...estado, ...x }; ouvintes.forEach((f) => f()); },
    assinar,
    useLoja: () => useSyncExternalStore(assinar, () => estado, () => vazio),
  };
}
