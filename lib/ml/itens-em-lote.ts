/**
 * A leitura de vários anúncios de uma vez.
 *
 * O Mercado Livre desligou `/items?ids=` (prazo de migração: 25/10/2026; em
 * dezembro passou a responder HTTP 410) e pôs `/items/bulk?ids=` no lugar, com
 * até 20 anúncios por chamada. Na resposta nova o código de cada anúncio se
 * chama `status_code` (era `code`) e pode nem vir quando se pedem atributos.
 *
 * Puro e autossuficiente (sem `@/`).
 */
const ML_API = "https://api.mercadolibre.com";

/** Na rota nova o campo é pedido como `body.campo`: sem o prefixo o ML responde 200 com as linhas vazias. */
export const caminhoDeItens = (ids: readonly string[], atributos: string) =>
  `/items/bulk?ids=${ids.join(",")}&attributes=${atributos.split(",").map((a) => `body.${a.trim()}`).join(",")}`;
export const urlDeItens = (ids: readonly string[], atributos: string) => `${ML_API}${caminhoDeItens(ids, atributos)}`;

export type LinhaDoLote<T = Record<string, unknown>> = { code?: number; status_code?: number; body?: T | null };

/** O anúncio da linha, ou null se o ML disse que não deu (ou não mandou o id). */
export function anuncioDaLinha<T extends { id?: unknown }>(linha: LinhaDoLote<T> | null | undefined): T | null {
  const codigo = linha?.status_code ?? linha?.code ?? 200;
  return Number(codigo) === 200 && linha?.body?.id ? linha.body : null;
}
