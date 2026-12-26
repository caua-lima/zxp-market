import { agruparProdutos, canalValido, sugerirGrupo } from "../grupo-produto";
import { semAcento } from "./palavras";
import type { CanalDoAnuncio } from "./rascunho";

/**
 * Escolher um produto do Estoque pra anunciar.
 *
 * Full e Agências são dois cadastros do mesmo produto, ligados pelo `grupo`:
 * aqui aparecem como UMA opção, já com o SKU de cada lado. Só sai o que a equipe
 * pode ver. Custo e imposto ficam no servidor.
 */

export type ProdutoParaAnunciar = { id: string; nome: string; sku: string; canal: CanalDoAnuncio | null; grupo: string; mlbs: string[] };

/** Um cadastro do Estoque (documento ou `Product`), só com o que esta tela usa. `null` = inativo ou sem nome. */
export function lerProdutoDoEstoque(id: string, bruto: unknown): ProdutoParaAnunciar | null {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const texto = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const nome = texto(b.name, 120);
  if (!nome || b.ativo === false) return null;
  const codigos = Array.isArray(b.mlbs) && b.mlbs.length ? (b.mlbs as unknown[]) : [b.mlb];
  const mlbs = codigos.map((m) => texto(m, 20).toUpperCase().replace(/[^A-Z0-9]/g, "")).filter((m) => /^MLB\d+$/.test(m));
  return { id, nome, sku: texto(b.sku, 60), canal: canalValido(b.canal), grupo: texto(b.grupo, 120), mlbs };
}

export type OpcaoDoEstoque = { chave: string; nome: string; estoqueId: string; skus: Record<CanalDoAnuncio, string>; mlbs: string[] };

export function opcoesDoEstoque(produtos: readonly ProdutoParaAnunciar[]): OpcaoDoEstoque[] {
  return agruparProdutos(produtos.map((p) => ({ ...p, name: p.nome, canal: p.canal ?? undefined }))).map((g) => {
    const skus: Record<CanalDoAnuncio, string> = { full: "", agencias: "" };
    for (const p of g.produtos) if (p.canal && !skus[p.canal]) skus[p.canal] = p.sku;
    // Cadastro que não diz o lado serve pros dois: a pessoa confere no fim.
    for (const p of g.produtos) if (!p.canal) { skus.full ||= p.sku; skus.agencias ||= p.sku; }
    const principal = g.produtos.find((p) => p.canal === "full") ?? g.produtos[0];
    return { chave: g.chave, nome: sugerirGrupo(principal.grupo || principal.nome), estoqueId: principal.id, skus, mlbs: [...new Set(g.produtos.flatMap((p) => p.mlbs))] };
  }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Os outros anúncios do mesmo produto. A ficha de um costuma ter o que falta no
 * outro, porque Full e Agências são o mesmo produto cadastrado duas vezes.
 */
export function irmaosDoAnuncio(produtos: readonly ProdutoParaAnunciar[], mlbs: readonly string[]): string[] {
  return [...new Set(opcoesDoEstoque(produtos).filter((o) => o.mlbs.some((m) => mlbs.includes(m))).flatMap((o) => o.mlbs))].filter((m) => !mlbs.includes(m));
}

/** Todas as palavras digitadas, em qualquer ordem, no nome ou no SKU. */
export function filtrarOpcoes(opcoes: readonly OpcaoDoEstoque[], busca: string): OpcaoDoEstoque[] {
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
  return palavras.length ? opcoes.filter((o) => { const onde = semAcento(`${o.nome} ${o.skus.full} ${o.skus.agencias} ${o.mlbs.join(" ")}`); return palavras.every((p) => onde.includes(p)); }) : [...opcoes];
}
