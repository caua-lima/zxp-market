import { ehPaginaDeBusca, ehPalpite, linkSeguro, type DadoAchado, type DadosDaDescricao, type FonteDeDados } from "./achar-dados";
import type { Pergunta } from "./dados-que-faltam";
import { lista, objeto, texto, type Esquema } from "./esquema";
import { soOlhandoOProduto } from "./nao-se-copia";
import { mesmasPalavras, semAcento } from "./palavras";

/**
 * O dado que nem o Mercado Livre tem: a IA pesquisa na internet.
 *
 * Valor sem página não entra, porque é palpite. O link vai junto pra pessoa
 * conferir, e o que não é da mesma marca e do mesmo modelo entra como aproximado.
 *
 * O pedido leva o título, a ficha e a descrição, que já são públicos. Nada da loja.
 */

const simples = (t: unknown) => semAcento(t).replace(/[^a-z0-9]+/g, " ").trim();
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** O que ainda vale pesquisar: o que ficou sem resposta e o que é só palpite. Voltagem e glúten, nem pesquisando. */
export const faltaPesquisar = (perguntas: readonly Pergunta[], dados: readonly (DadoAchado | null)[]): number[] => perguntas.flatMap((p, i) => { const d = dados[i]; return (!d || ehPalpite(d)) && !soOlhandoOProduto(p) ? [i] : []; });

/** A marca escrita na ficha. Vazia quando é genérica: aí não existe "o mesmo produto" em outra loja. */
export function marcaDaFicha(fontes: readonly FonteDeDados[]): string {
  const m = fontes.filter((f) => f.origem === "ficha").flatMap((f) => f.atributos).find((a) => simples(a.nome) === "marca")?.valor.trim() ?? "";
  return /^(?:|1|generic[ao]s?|sem(?: marca)?|nao se aplica|n a|outr[ao]s?|importad[ao]s?|propria)$/.test(simples(m)) ? "" : m;
}

export const ESQUEMA_DA_PESQUISA: Esquema = objeto({
  dados: lista("Um item para cada dado da lista O QUE FALTA", objeto({
    campo: { type: "integer", description: "O número do dado na lista O QUE FALTA" },
    valor: texto("Só o valor, com a unidade. Vazio se nenhuma página diz"),
    produto: { type: "string", enum: ["mesmo", "parecido"], description: "De que produto é a página" },
    link: texto("O endereço completo da página onde o valor está escrito"),
  })),
});

/** Campos da ficha que não ajudam a achar o produto. */
const NAO_AJUDA = /^(?:sku|codigo do vendedor|condicao do item|motivo de gtin vazio|formato de venda|unidades por kit|origem|garantia.*|tipo de garantia)$/;

/** Onde e como procurar: igual pra descrição que já está no ar e pra ficha nova. */
export const COMO_PESQUISAR = `ONDE PROCURAR, NESTA ORDEM
1. A página do fabricante ou da marca.
2. O mesmo produto em outras lojas do Brasil: Mercado Livre, Amazon, Shopee, Magalu, Casas Bahia.
3. Só se não achar: um produto do mesmo tipo, do mesmo tamanho e do mesmo material.

REGRAS
- Pesquise de verdade. Não responda de memória.
- Só preencha o que você leu numa página. Se nenhuma página diz, deixe o valor vazio: número inventado vira reclamação e devolução.
- O link é o da página onde o valor está escrito, e não o da busca.
- O número do nome manda: coador 103 não serve pra 104, e varal de 3 varetas não serve pra 5.
- Se as páginas discordam, use o valor que mais se repete.
- Confira a unidade. Loja de embalagem a vácuo escreve "12 micras" pra 0,12 mm, que são 120 micras.
- O valor vai direto pro texto: curto, com unidade e vírgula no decimal, sem "aprox." e sem explicação. Exemplos: 12,5 cm; 120 micras; 73 x 49 cm; 34 ao 40.
- "mesmo" é só quando a página é da mesma marca e do mesmo modelo. Produto sem marca é sempre "parecido".`;

export function pedidoDaPesquisa(e: { titulo: string; texto: string; perguntas: readonly Pergunta[]; dados: Pick<DadosDaDescricao, "dados" | "fontes"> | null }): string {
  const vistos = new Set<string>(), ficha = (e.dados?.fontes ?? []).filter((f) => f.origem === "ficha" || f.origem === "loja" || f.origem === "catalogo").flatMap((f) => f.atributos)
    .filter((a) => { const k = simples(a.nome); if (!a.valor || NAO_AJUDA.test(k) || vistos.has(k)) return false; vistos.add(k); return true; }).slice(0, 25);
  const faltam = faltaPesquisar(e.perguntas, e.dados?.dados ?? []);
  return [
    "Complete a ficha técnica de um produto vendido no Brasil, pesquisando na internet.",
    `PRODUTO\n${e.titulo}`,
    ...(ficha.length ? [`O QUE JÁ SE SABE\n${ficha.map((a) => `- ${a.nome}: ${a.valor}`).join("\n")}`] : []),
    `A DESCRIÇÃO DE HOJE (onde está [CONFIRMAR], falta o dado)\n"""\n${e.texto.trim().slice(0, 4_000)}\n"""`,
    `O QUE FALTA\n${faltam.map((i) => `${i + 1}. ${e.perguntas[i].rotulo}`).join("\n")}`,
    `${COMO_PESQUISAR}
- A descrição acima não é fonte: ela é o que está incompleto.`,
  ].join("\n\n");
}

const NAO_ACHOU = /^(?:n a|nao (?:encontr|inform|const|ach|dispon|especific|divulg|h[a ]).*|desconhecid[oa]|indefinid[oa]|vari(?:a|avel|ado)|sem (?:informac|dado|registro).*|vazio|null|valor)$/;
/** Pra estes, resposta sem número não responde nada ("Espessura: resistente"). */
const PEDE_NUMERO = /\b(?:espessura|micras?|peso|altura|largura|comprimento|profundidade|diametro|dimensoes|medidas?|capacidade|ml|volume|potencia|voltagem)\b/;

function limpar(v: unknown): string {
  const t = String(v ?? "").replace(/\s+/g, " ").trim().replace(/^(?:aprox\.?|aproximadamente|cerca de|em torno de)\s*/i, "").replace(/[.;]$/, "").trim().slice(0, 110);
  return NAO_ACHOU.test(simples(t)) || !simples(t) || /[[\]{}<>]|https?:/i.test(t) ? "" : t;
}

/** O mesmo endereço, com ou sem www, barra no fim e o rastreio que a busca acrescenta. */
function enderecoDe(link: string): string {
  try {
    const u = new URL(link);
    for (const p of [...u.searchParams.keys()]) if (/^(?:utm_|gclid|srsltid|ref$)/i.test(p)) u.searchParams.delete(p);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
  } catch { return ""; }
}
const siteDe = (link: string) => { try { return new URL(link).hostname.replace(/^www\./, ""); } catch { return ""; } };

/**
 * A resposta da pesquisa, na ordem das perguntas. `paginas` são as que a IA abriu
 * de verdade (só o automático sabe): link que não está entre elas foi inventado.
 */
export function lerPesquisa(bruto: unknown, e: { perguntas: readonly Pergunta[]; marca: string; paginas?: readonly string[] }): (DadoAchado | null)[] {
  const saida = e.perguntas.map((): DadoAchado | null => null), abertas = new Set((e.paginas ?? []).map(enderecoDe).filter(Boolean));
  const itens = Array.isArray(bruto) ? (bruto as unknown[]) : Array.isArray(obj(bruto).dados) ? (obj(bruto).dados as unknown[]) : [];
  for (const item of itens) {
    const b = obj(item), numero = Number(b.campo), n = Number.isInteger(numero) ? numero - 1 : e.perguntas.findIndex((p) => mesmasPalavras(p.rotulo, b.campo));
    const p = e.perguntas[n], valor = limpar(b.valor), link = linkSeguro(b.link);
    if (!p || saida[n] || !valor || !link || soOlhandoOProduto(p) || ehPaginaDeBusca(link) || (abertas.size > 0 && !abertas.has(enderecoDe(link)))) continue;
    if (!/\d/.test(valor) && PEDE_NUMERO.test(simples([p.rotulo, ...p.nomes].join(" ")))) continue;
    saida[n] = { valor, origem: "internet", aproximado: !(e.marca && b.produto === "mesmo"), fonte: siteDe(link), link };
  }
  return saida;
}
