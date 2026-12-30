import type { Estrategia } from "./ia";

/**
 * O que trava a compra, editado como texto: uma objeção por linha, com a resposta
 * depois da seta. A ordem manda: a primeira vira a imagem 3 e as seguintes, a 8.
 */

export type Objecao = Estrategia["objecoes"][number];

export const objecoesEmLinhas = (o: readonly Objecao[]): string[] => o.map((i) => (i.resposta ? `${i.objecao} → ${i.resposta}` : i.objecao));

export function lerObjecoes(linhas: readonly string[]): Objecao[] {
  return linhas.map((l) => { const [objecao, ...resto] = l.split(/\s*(?:→|->|=>)\s*/); return { objecao: objecao.replace(/^[-•]\s*/, "").trim(), resposta: resto.join(" ").trim() }; }).filter((o) => o.objecao).slice(0, 6);
}

const VAZIA: Estrategia = {
  conceito: "", publico: "", persona: "", tom: "", vocabulario: [], desejos: [], duvidas: [], objecoes: [], gatilhos: [], dor: "", propostaDeValor: "",
  jornada: { descoberta: "", comparacao: "", validacao: "", decisao: "" }, referencia: { fortes: [], fracos: [], oportunidades: [] }, argumentos: [],
};

/** Quem começou o anúncio em branco não tem estratégia, e pode escrever as objeções mesmo assim. */
export const comObjecoes = (e: Estrategia | null, objecoes: Objecao[]): Estrategia => ({ ...(e ?? VAZIA), objecoes });
