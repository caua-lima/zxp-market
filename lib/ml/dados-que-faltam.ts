import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { acharDados, ehParecido, lerDadosDaDescricao, linhasComoFicha, linkSeguro, type AtributoLido, type DadosDaDescricao, type FonteDeDados } from "@/lib/domain/anuncio/achar-dados";
import { perguntasDasLacunas, type Pergunta } from "@/lib/domain/anuncio/dados-que-faltam";
import { lacunasDaDescricao } from "@/lib/domain/anuncio/descricao";
import { palavrasDe, PALAVRAS_SOLTAS, semAcento } from "@/lib/domain/anuncio/palavras";
import { chamar, deuCerto, type Bruto } from "./chamar";
import { anuncioDaLinha, caminhoDeItens, type LinhaDoLote } from "./itens-em-lote";
import { abrirToken, COLECAO, lerTexto, marcaDe } from "./no-ar";

/**
 * Lê no Mercado Livre o que pode completar uma descrição com dado faltando: a
 * ficha do próprio anúncio, os outros anúncios do mesmo produto, o produto do
 * catálogo e os parecidos de outras lojas. Só leitura.
 *
 * São no máximo umas dez chamadas, quando o dono abre a correção, e uma vez por
 * texto: o resultado fica em `anuncios_no_ar/dados_{marca}`.
 */

const MAX_IRMAOS = 3, MAX_PARECIDOS = 8, MAX_ATRIBUTOS = 40;
export const perguntasDoTexto = (texto: string): Pergunta[] => perguntasDasLacunas(lacunasDaDescricao(texto));
const documento = (db: Firestore, texto: string) => db.collection(COLECAO).doc(`dados_${marcaDe(texto)}`);

export async function dadosGuardados(db: Firestore, texto: string): Promise<DadosDaDescricao | null> {
  const perguntas = perguntasDoTexto(texto);
  return perguntas.length ? lerDadosDaDescricao((await documento(db, texto).get()).data(), perguntas.length) : null;
}
export async function guardarDados(db: Firestore, texto: string, d: DadosDaDescricao): Promise<DadosDaDescricao> {
  await documento(db, texto).set(JSON.parse(JSON.stringify(d)) as Bruto);
  return d;
}

const lista = (v: unknown) => (Array.isArray(v) ? (v as Bruto[]) : []);
const doPacote = (a: Bruto) => /PACKAGE/.test(String(a.id));
const lerAtributos = (v: unknown): AtributoLido[] => lista(v).filter((a) => a?.name && a.value_name && !doPacote(a)).map((a) => ({ nome: String(a.name), valor: String(a.value_name) })).slice(0, MAX_ATRIBUTOS);
const comLink = (link: string) => (link ? { link } : {});

async function produto(token: string, id: string): Promise<Bruto | null> {
  const r = await chamar(token, `/products/${id}`, "GET", undefined, 2);
  return deuCerto(r) ? r.json : null;
}
const fichaDoProduto = (p: Bruto): AtributoLido[] => [...lerAtributos(p.attributes), ...linhasComoFicha((p.short_description as Bruto | null | undefined)?.content)];
const paginaDoProduto = (id: unknown) => linkSeguro(/^MLB\d+$/.test(String(id)) ? `https://www.mercadolivre.com.br/p/${String(id)}` : "");

/** O nome do anúncio inteiro acha pouca coisa: sem resposta, procura só pelas primeiras palavras. */
async function parecidos(token: string, titulo: string, dominio: string, menos: ReadonlySet<string>): Promise<Bruto[]> {
  const palavras = palavrasDe(titulo).filter((p) => !PALAVRAS_SOLTAS.has(semAcento(p)));
  const achados = new Map<string, Bruto>();
  for (const busca of new Set([titulo, palavras.slice(0, 5).join(" ")])) {
    const r = await chamar(token, `/products/search?${new URLSearchParams({ status: "active", site_id: "MLB", q: busca, limit: "20", ...(dominio ? { domain_id: dominio } : {}) })}`, "GET", undefined, 2);
    for (const p of deuCerto(r) ? lista(r.json.results) : []) if (p?.id && !menos.has(String(p.id)) && ehParecido(titulo, String(p.name ?? ""))) achados.set(String(p.id), p);
    if (achados.size >= 3) break;
  }
  return [...achados.values()].slice(0, MAX_PARECIDOS);
}

/** Tudo que o ML sabe deste produto e dos parecidos. O que não responder fica de fora: é uma ajuda, não uma trava. */
async function lerFontes(token: string, mlbs: readonly string[], irmaos: readonly string[], perguntas: readonly Pergunta[]): Promise<FonteDeDados[]> {
  const outros = irmaos.filter((m) => !mlbs.includes(m)).slice(0, MAX_IRMAOS);
  const [lote, ...textos] = await Promise.all([
    chamar(token, caminhoDeItens([...mlbs, ...outros].slice(0, 20), "id,title,permalink,attributes,domain_id,catalog_product_id"), "GET", undefined, 2),
    ...outros.map((m) => lerTexto(token, m)),
  ]);
  const itens = new Map<string, Bruto>((Array.isArray(lote.json) ? (lote.json as LinhaDoLote[]) : []).flatMap((l) => { const b = anuncioDaLinha(l); return b ? [[String(b.id), b] as const] : []; }));
  const proprios = mlbs.map((m) => itens.get(m)).filter((b): b is Bruto => Boolean(b)), [primeiro] = proprios;
  const nome = (b: Bruto) => `${String(b.title ?? "")} (${String(b.id)})`, link = (b: Bruto) => comLink(linkSeguro(String(b.permalink ?? "").replace(/^http:/, "https:")));
  const fontes: FonteDeDados[] = [
    ...proprios.map((b) => ({ origem: "ficha" as const, nome: nome(b), ...link(b), atributos: lerAtributos(b.attributes) })),
    ...outros.flatMap((m, i) => { const b = itens.get(m); return b ? [{ origem: "loja" as const, nome: nome(b), ...link(b), atributos: [...lerAtributos(b.attributes), ...linhasComoFicha(textos[i])] }] : []; }),
  ];
  const peso = proprios.flatMap((b) => lista(b.attributes)).find((a) => /PACKAGE_WEIGHT$/.test(String(a.id)) && a.value_name);
  if (peso) fontes.push({ origem: "pacote", nome: "Pacote cadastrado no anúncio", atributos: [{ nome: "Peso", valor: String(peso.value_name) }] });

  const faltam = () => acharDados(perguntas, fontes).some((d) => !d || d.origem === "pacote");
  const doCatalogo = [...new Set([...itens.values()].map((b) => String(b.catalog_product_id ?? "")).filter((id) => /^MLB\d+$/.test(id)))];
  if (doCatalogo.length && faltam()) {
    const p = await produto(token, doCatalogo[0]);
    if (p) fontes.push({ origem: "catalogo", nome: String(p.name ?? ""), ...comLink(paginaDoProduto(p.id)), atributos: fichaDoProduto(p) });
  }
  if (primeiro && faltam()) {
    const lidos = await parecidos(token, String(primeiro.title ?? ""), String(primeiro.domain_id ?? ""), new Set(doCatalogo));
    // A busca já traz a ficha. O texto do produto, que costuma ter o resto das medidas, só vem abrindo cada um.
    const abertos = await Promise.all(lidos.slice(0, 3).map((p) => produto(token, String(p.id))));
    for (const [i, p] of lidos.entries()) fontes.push({ origem: "parecidos", nome: String(p.name ?? ""), ...comLink(paginaDoProduto(p.id)), atributos: abertos[i] ? fichaDoProduto(abertos[i]) : lerAtributos(p.attributes) });
  }
  return fontes;
}

/** Procura no ML os dados que faltam neste texto e guarda o que achou. */
export async function procurarDados(db: Firestore, e: { mlbs: readonly string[]; irmaos: readonly string[]; texto: string; por: string; agora: number }): Promise<DadosDaDescricao> {
  const perguntas = perguntasDoTexto(e.texto), vazio: DadosDaDescricao = { em: e.agora, por: e.por, dados: perguntas.map(() => null), fontes: [], pesquisado: 0 };
  if (!perguntas.length) return vazio;
  const fontes = await lerFontes(await abrirToken(), e.mlbs, e.irmaos, perguntas);
  // Nem a ficha do próprio anúncio veio: o ML não respondeu. Não guarda, pra tentar de novo na próxima.
  if (!fontes.some((f) => f.origem === "ficha")) return vazio;
  return guardarDados(db, e.texto, { ...vazio, dados: acharDados(perguntas, fontes), fontes });
}
