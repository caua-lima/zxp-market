import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { acharDados, aindaVale, ehParecido, emComum, lerDadosDaDescricao, linhasComoFicha, linkSeguro, mesmoTipo, semDados, type AtributoLido, type DadosDaDescricao, type FonteDeDados } from "@/lib/domain/anuncio/achar-dados";
import { perguntasDasLacunas, type Pergunta } from "@/lib/domain/anuncio/dados-que-faltam";
import { lacunasDaDescricao } from "@/lib/domain/anuncio/descricao";
import { palavrasDe, PALAVRAS_SOLTAS, semAcento } from "@/lib/domain/anuncio/palavras";
import { chamar, deuCerto, type Bruto } from "./chamar";
import { anuncioDaLinha, caminhoDeItens, type LinhaDoLote } from "./itens-em-lote";
import { abrirToken, COLECAO, lerTexto, marcaDe } from "./no-ar";

/**
 * Lê no Mercado Livre o que pode completar uma descrição com dado faltando: a
 * ficha do próprio anúncio, os outros anúncios do mesmo produto, o produto do
 * catálogo (pela ligação do anúncio ou pelo código de barras) e os parecidos de
 * outras lojas. Só leitura.
 *
 * São no máximo umas treze chamadas, quando o dono abre a correção, e uma vez por
 * texto: o resultado fica em `anuncios_no_ar/dados_{marca}`.
 */

const MAX_IRMAOS = 3, MAX_PARECIDOS = 16, MAX_ATRIBUTOS = 40;
export const perguntasDoTexto = (texto: string): Pergunta[] => perguntasDasLacunas(lacunasDaDescricao(texto));
const documento = (db: Firestore, texto: string) => db.collection(COLECAO).doc(`dados_${marcaDe(texto)}`);

export async function dadosGuardados(db: Firestore, texto: string, agora = Date.now()): Promise<DadosDaDescricao | null> {
  const perguntas = perguntasDoTexto(texto), d = perguntas.length ? lerDadosDaDescricao((await documento(db, texto).get()).data(), perguntas.length) : null;
  return d && aindaVale(d, agora) ? d : null;
}
export async function guardarDados(db: Firestore, texto: string, d: DadosDaDescricao): Promise<DadosDaDescricao> {
  await documento(db, texto).set(JSON.parse(JSON.stringify(d)) as Bruto);
  return d;
}

const lista = (v: unknown) => (Array.isArray(v) ? (v as Bruto[]) : []);
/** Campo interno do cadastro: não diz nada do produto. As medidas do pacote enganam: não são as dele. */
const NAO_E_DO_PRODUTO = /PACKAGE|PACKING|SKU|SYI_|_ID$|ITEM_CONDITION|DATA_SOURCE|EMPTY_GTIN/;
const lerAtributos = (v: unknown): AtributoLido[] => lista(v).filter((a) => a?.name && a.value_name && !NAO_E_DO_PRODUTO.test(String(a.id))).map((a) => ({ nome: String(a.name), valor: String(a.value_name) })).slice(0, MAX_ATRIBUTOS);
const comLink = (link: string) => (link ? { link } : {});

async function produto(token: string, id: string): Promise<Bruto | null> {
  const r = await chamar(token, `/products/${id}`, "GET", undefined, 2);
  return deuCerto(r) ? r.json : null;
}
const fichaDoProduto = (p: Bruto): AtributoLido[] => [...lerAtributos(p.attributes), ...linhasComoFicha((p.short_description as Bruto | null | undefined)?.content)];
const paginaDoProduto = (id: unknown) => linkSeguro(/^MLB\d+$/.test(String(id)) ? `https://www.mercadolivre.com.br/p/${String(id)}` : "");

async function buscarProdutos(token: string, busca: Record<string, string>, vistos: Set<string>): Promise<Bruto[]> {
  const r = await chamar(token, `/products/search?${new URLSearchParams({ status: "active", site_id: "MLB", limit: "20", ...busca })}`, "GET", undefined, 2);
  const achados = (deuCerto(r) ? lista(r.json.results) : []).filter((p) => p?.id && p.name);
  for (const p of achados) vistos.add(String(p.name));
  return achados;
}

type Parecido = { produto: Bruto; outroTamanho: boolean };
/**
 * O nome do anúncio inteiro acha pouca coisa: sem resposta, procura só pelas
 * primeiras palavras. E a última busca é em todas as categorias, porque anúncio
 * na categoria errada não acharia nenhum igual a ele.
 */
async function parecidos(token: string, titulo: string, dominio: string, menos: ReadonlySet<string>, vistos: Set<string>): Promise<Parecido[]> {
  const curto = palavrasDe(titulo).filter((p) => !PALAVRAS_SOLTAS.has(semAcento(p))).slice(0, 5).join(" ");
  const iguais = new Map<string, Parecido>(), outros = new Map<string, Parecido>();
  const naCategoria: Record<string, string> = dominio ? { domain_id: dominio } : {}, buscas = [{ q: titulo, ...naCategoria }, ...(dominio ? [{ q: curto, ...naCategoria }] : []), { q: curto }];
  for (const busca of buscas) {
    for (const p of await buscarProdutos(token, busca, vistos)) {
      const id = String(p.id), nome = String(p.name);
      if (menos.has(id)) continue;
      if (ehParecido(titulo, nome)) iguais.set(id, { produto: p, outroTamanho: false });
      else if (mesmoTipo(titulo, nome)) outros.set(id, { produto: p, outroTamanho: true });
    }
    if (iguais.size >= 3) break;
  }
  // Os três primeiros são abertos: vêm antes os que mais dividem o nome.
  const noNome = (x: Parecido) => emComum(titulo, String(x.produto.name)), porNome = (l: Map<string, Parecido>) => [...l.values()].sort((a, b) => noNome(b) - noNome(a));
  return [...porNome(iguais), ...porNome(outros)].slice(0, MAX_PARECIDOS);
}

/** Tudo que o ML sabe deste produto e dos parecidos. O que não responder fica de fora: é uma ajuda, não uma trava. */
async function lerFontes(token: string, mlbs: readonly string[], irmaos: readonly string[], perguntas: readonly Pergunta[]): Promise<{ fontes: FonteDeDados[]; vistos: string[] }> {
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
  const titulo = String(primeiro?.title ?? ""), vistos = new Set<string>();
  const doCatalogo = [...new Set([...itens.values()].map((b) => String(b.catalog_product_id ?? "")).filter((id) => /^MLB\d+$/.test(id)))];
  const pelaFicha = async (id: string) => { const p = await produto(token, id); if (p) fontes.push({ origem: "catalogo", nome: String(p.name ?? ""), ...comLink(paginaDoProduto(p.id)), atributos: fichaDoProduto(p) }); };
  if (doCatalogo.length && faltam()) await pelaFicha(doCatalogo[0]);
  // O código de barras acha o mesmo produto. O nome confere: código comprado de revenda às vezes é de outra coisa.
  const codigo = proprios.flatMap((b) => lista(b.attributes)).find((a) => a.id === "GTIN" && a.value_name)?.value_name;
  if (codigo && faltam()) {
    const [mesmo] = (await buscarProdutos(token, { product_identifier: String(codigo) }, vistos)).filter((p) => !doCatalogo.includes(String(p.id)) && emComum(titulo, String(p.name)) >= 2);
    if (mesmo) { doCatalogo.push(String(mesmo.id)); await pelaFicha(String(mesmo.id)); }
  }
  if (primeiro && faltam()) {
    const lidos = await parecidos(token, titulo, String(primeiro.domain_id ?? ""), new Set(doCatalogo), vistos);
    // A busca já traz a ficha. O texto do produto, que costuma ter o resto das medidas, só vem abrindo cada um.
    const abertos = await Promise.all(lidos.slice(0, 3).map(({ produto: p }) => produto(token, String(p.id))));
    for (const [i, { produto: p, outroTamanho }] of lidos.entries()) fontes.push({ origem: "parecidos", nome: String(p.name ?? ""), ...comLink(paginaDoProduto(p.id)), ...(outroTamanho ? { outroTamanho } : {}), atributos: abertos[i] ? fichaDoProduto(abertos[i]) : lerAtributos(p.attributes) });
  }
  return { fontes, vistos: [...vistos].slice(0, 40) };
}

/**
 * As fichas que ajudam a preencher um anúncio novo: a do código de barras, que é o
 * mesmo produto, e as dos parecidos. Até quatro chamadas: a busca já traz a ficha.
 */
export async function fichasParaAnuncioNovo(e: { nome: string; dominio: string; gtin: string }): Promise<FonteDeDados[]> {
  const token = await abrirToken(), vistos = new Set<string>();
  const [mesmo] = e.gtin ? (await buscarProdutos(token, { product_identifier: e.gtin }, vistos)).filter((p) => emComum(e.nome, String(p.name)) >= 2) : [];
  const ler = (p: Bruto) => ({ nome: String(p.name ?? ""), ...comLink(paginaDoProduto(p.id)), atributos: lerAtributos(p.attributes) });
  const outros = await parecidos(token, e.nome, e.dominio, new Set(mesmo ? [String(mesmo.id)] : []), vistos);
  return [...(mesmo ? [{ origem: "catalogo" as const, ...ler(mesmo) }] : []), ...outros.map(({ produto: p, outroTamanho }) => ({ origem: "parecidos" as const, ...ler(p), ...(outroTamanho ? { outroTamanho } : {}) }))];
}

/** Procura no ML os dados que faltam neste texto e guarda o que achou. */
export async function procurarDados(db: Firestore, e: { mlbs: readonly string[]; irmaos: readonly string[]; texto: string; por: string; agora: number }): Promise<DadosDaDescricao> {
  const perguntas = perguntasDoTexto(e.texto), vazio = semDados(perguntas.length, e.por, e.agora);
  if (!perguntas.length) return vazio;
  const { fontes, vistos } = await lerFontes(await abrirToken(), e.mlbs, e.irmaos, perguntas);
  // Nem a ficha do próprio anúncio veio: o ML não respondeu. Não guarda, pra tentar de novo na próxima.
  if (!fontes.some((f) => f.origem === "ficha")) return vazio;
  return guardarDados(db, e.texto, { ...vazio, dados: acharDados(perguntas, fontes), fontes, vistos });
}
