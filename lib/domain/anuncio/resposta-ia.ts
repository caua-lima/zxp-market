import type { ErroDaIA } from "./custo-ia";
import { lerRespostaColada } from "./esquema";

/**
 * O que a OpenAI devolveu, lido igual nos dois automáticos: pela chave, no
 * servidor, e pelo plano do ChatGPT, no navegador. Puro.
 */

export type FalhaDaIA = { ok: false; erro: ErroDaIA };
export const falhaDaIA = (codigo: ErroDaIA["codigo"], texto: string, repetir: boolean): FalhaDaIA => ({ ok: false, erro: { codigo, texto, repetir } });
const lista = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/** A Responses API devolve uma lista de itens (raciocínio, mensagem). O texto está na mensagem. */
export function lerRespostaDaAPI(corpo: Record<string, unknown>): { ok: true; json: unknown } | FalhaDaIA {
  const partes = lista(corpo.output).filter((i) => i?.type === "message").flatMap((i) => lista(i.content)) as { type?: string; text?: string }[];
  if (partes.some((p) => p.type === "refusal")) return falhaDaIA("bloqueada", "A IA não quis responder a este pedido. Mude o texto ou a foto e tente de novo.", false);
  if (corpo.status === "incomplete") return falhaDaIA("indisponivel", "A resposta da IA veio cortada. Tente de novo.", true);
  const json = lerRespostaColada(partes.filter((p) => p.type === "output_text").map((p) => p.text ?? "").join(""));
  return json === null ? falhaDaIA("indisponivel", "A IA respondeu fora do formato. Tente de novo.", true) : { ok: true, json };
}

/**
 * O que a IA fez na internet: quantas buscas (cada uma é cobrada) e que páginas
 * abriu. É com elas que se confere se o link da resposta existe.
 */
export function lerBuscas(corpo: Record<string, unknown>): { buscas: number; paginas: string[] } {
  const itens = lista(corpo.output), acoes = itens.filter((i) => i?.type === "web_search_call").map((i) => (i.action ?? {}) as Record<string, unknown>);
  const citadas = itens.filter((i) => i?.type === "message").flatMap((i) => lista(i.content)).flatMap((c) => lista(c?.annotations));
  const paginas = [...acoes.flatMap((a) => [a, ...lista(a.sources)]), ...citadas].map((x) => x?.url).filter((u): u is string => typeof u === "string");
  return { buscas: acoes.filter((a) => a.type === "search").length, paginas: [...new Set(paginas)] };
}
