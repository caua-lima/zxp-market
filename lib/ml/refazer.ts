import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { buscarImagem, comecarAplicacao, criarRascunho, apagarRascunho, buscarRascunho, gravarRefaz, guardarFotosNoAr, type Recusa } from "@/lib/anuncio-novo/banco";
import { lerImagem, type ImagemLida } from "@/lib/domain/anuncio/arquivo-imagem";
import { atributosPraVoltar, compararRefaz, igualNoAr, mesmasFotos, partesPraVoltar, type ComparacaoDoRefaz } from "@/lib/domain/anuncio/comparar-refaz";
import { conferirAnuncio } from "@/lib/domain/anuncio/conferencia";
import type { DadoDoProduto } from "@/lib/domain/anuncio/dados";
import { consertarCorte } from "@/lib/domain/anuncio/modelo";
import { traduzirErrosDoML } from "@/lib/domain/anuncio/publicacao";
import type { Rascunho } from "@/lib/domain/anuncio/rascunho";
import { NOME_DA_PARTE_DO_REFAZ, PARTES_DO_REFAZ, valorNoAr, type EstadoNoAr, type ParteDoRefaz, type Refaz } from "@/lib/domain/anuncio/refazer";
import { emTurnos } from "@/lib/em-turnos";
import type { CategoriaLida } from "./categorias";
import { lerCategoria } from "./categorias";
import { chamar, deuCerto, esperar, type Bruto } from "./chamar";
import { anuncioDaLinha, caminhoDeItens, type LinhaDoLote } from "./itens-em-lote";
import { abrirToken, FalhaNoAr, lerTexto, listarAnuncios } from "./no-ar";
import { sellerIdAtual } from "./vendedor";

/**
 * Refazer um anúncio que já está no ar, sem criar outro.
 *
 * Trazer só lê. Aplicar é do dono, parte por parte, com três travas: o que está no
 * ar tem que ser o que a tela mostrou, o de antes já está guardado desde que o
 * anúncio foi trazido, e o que o Mercado Livre recusar não derruba o resto.
 */

const ATRIBUTOS_DA_LISTA = "id,title,status,thumbnail,shipping,catalog_listing";
const MLB = /^MLB\d{1,15}$/;
export const mlbValido = (v: unknown): string => (MLB.test(String(v ?? "")) ? String(v) : "");

// ── escolher ────────────────────────────────────────────────────────────

export type AnuncioPraRefazer = { mlb: string; titulo: string; miniatura: string; full: boolean; pausado: boolean };
const VALE_MS = 5 * 60_000;
let guardada: { em: number; lista: AnuncioPraRefazer[] } | null = null;
export const esquecerLista = () => { guardada = null; };

/** Os anúncios da loja que dá pra refazer. No de catálogo a página é do Mercado Livre, e ele não entra. */
export async function listarPraRefazer(agora = Date.now()): Promise<AnuncioPraRefazer[]> {
  if (guardada && agora - guardada.em < VALE_MS) return guardada.lista;
  const token = await abrirToken();
  const ids = [...new Set((await Promise.all([listarAnuncios(token, "active"), listarAnuncios(token, "paused")])).flat())];
  const lotes = Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20));
  const respostas = await emTurnos(lotes, 3, (l) => chamar(token, caminhoDeItens(l, ATRIBUTOS_DA_LISTA), "GET", undefined, 3));
  if (respostas.some((r) => !deuCerto(r))) throw new FalhaNoAr("O Mercado Livre não respondeu a lista de anúncios. Tente de novo em instantes.");
  const lista = respostas.flatMap((r) => (Array.isArray(r.json) ? (r.json as LinhaDoLote[]) : [])).flatMap((l): AnuncioPraRefazer[] => {
    const b = anuncioDaLinha(l);
    return b && b.catalog_listing !== true ? [{ mlb: String(b.id), titulo: String(b.title ?? b.id), miniatura: String(b.thumbnail ?? "").replace(/^http:/, "https:"), full: (b.shipping as Bruto | undefined)?.logistic_type === "fulfillment", pausado: b.status !== "active" }] : [];
  }).sort((a, z) => Number(a.pausado) - Number(z.pausado) || a.titulo.localeCompare(z.titulo, "pt-BR"));
  guardada = { em: agora, lista };
  return lista;
}

// ── trazer ──────────────────────────────────────────────────────────────

type NoML = { item: Bruto; estado: EstadoNoAr };
const objetos = (v: unknown) => (Array.isArray(v) ? (v as Bruto[]).filter((x) => x && typeof x === "object") : []);

async function lerNoML(token: string, mlb: string): Promise<NoML> {
  const [i, descricao] = await Promise.all([chamar(token, `/items/${mlb}`, "GET", undefined, 3), lerTexto(token, mlb)]);
  if (i.status === 404) throw new FalhaNoAr("O Mercado Livre não achou este anúncio.");
  if (!deuCerto(i) || !i.json.id || descricao === null) throw new FalhaNoAr("O Mercado Livre não respondeu. Tente de novo em instantes.");
  return {
    item: i.json,
    estado: {
      // Na conta do modelo novo, o nome que se troca é o da família; o título final é montado pelo ML.
      titulo: String(i.json.family_name || i.json.title || "").trim(), descricao,
      atributos: objetos(i.json.attributes).filter((a) => a.id && a.value_name && String(a.value_id ?? "") !== "-1").map((a) => ({ id: String(a.id), nome: String(a.name ?? a.id), valor: String(a.value_name) })),
      fotos: objetos(i.json.pictures).map((p) => String(p.id ?? "")).filter(Boolean),
    },
  };
}

/** A foto no maior tamanho que o ML guarda. Só do endereço das fotos dele. */
async function baixarFoto(p: Bruto): Promise<{ ml: string; bytes: Uint8Array; imagem: ImagemLida } | null> {
  const ml = String(p.id ?? ""), comum = String(p.secure_url ?? p.url ?? "").replace(/^http:/, "https:");
  for (const url of [/^[\w-]+$/.test(ml) ? `https://http2.mlstatic.com/D_${ml}-F.jpg` : "", comum]) {
    if (!/^https:\/\/[a-z0-9-]+\.mlstatic\.com\//.test(url)) continue;
    const r = await fetch(url, { headers: { Accept: "image/jpeg,image/png" }, signal: AbortSignal.timeout(20_000), redirect: "error" }).catch(() => null);
    if (!r?.ok) continue;
    const bytes = new Uint8Array(await r.arrayBuffer().catch(() => new ArrayBuffer(0))), imagem = lerImagem(bytes);
    if (imagem) return { ml, bytes, imagem };
  }
  return null;
}
async function baixarFotos(item: Bruto, menos: ReadonlySet<string> = new Set()) {
  const fotos = objetos(item.pictures).filter((p) => p.id && !menos.has(String(p.id)));
  const baixadas = await emTurnos(fotos, 4, baixarFoto);
  const falta = baixadas.findIndex((b) => !b);
  if (falta >= 0) throw new FalhaNoAr(`Não consegui baixar a foto ${falta + 1} do anúncio. Tente de novo em instantes.`);
  return baixadas.filter((b): b is NonNullable<typeof b> => Boolean(b));
}

/** O que a ficha de hoje diz vira sugestão: está no ar, mas ninguém conferiu aqui. */
function dadosDoNoAr(estado: EstadoNoAr, categoria: CategoriaLida): DadoDoProduto[] {
  const campos = new Map(categoria.ficha.campos.map((c) => [c.id, c.nome]));
  return estado.atributos.filter((a) => campos.has(a.id) && a.id !== "BRAND").map((a) => ({ id: `atributo:${a.id}`, nome: campos.get(a.id)!, atributo: a.id, valor: a.valor, situacao: "a_confirmar", origem: "anuncio" }));
}

/** Lê o anúncio que está no ar e monta o rascunho dele. Não muda nada no Mercado Livre. */
export async function trazerDoML(db: Firestore, mlb: string, por: string, agora: number): Promise<Rascunho> {
  const token = await abrirToken(), [{ item, estado }, vendedor] = await Promise.all([lerNoML(token, mlb), sellerIdAtual()]);
  if (String(item.seller_id) !== String(vendedor)) throw new FalhaNoAr("Este anúncio não é da sua loja.");
  if (item.catalog_listing === true) throw new FalhaNoAr("Este é um anúncio de catálogo: a página é do Mercado Livre, e as fotos e os textos não são seus pra trocar.");
  if (item.status !== "active" && item.status !== "paused") throw new FalhaNoAr("Este anúncio está encerrado ou em revisão. Só dá pra refazer um que está ativo ou pausado.");
  if (Array.isArray(item.variations) && item.variations.length) throw new FalhaNoAr("Este anúncio tem variações dentro dele, e aqui cada anúncio é um produto só. Refaça pelo Mercado Livre.");
  if (!estado.fotos.length) throw new FalhaNoAr("Este anúncio está sem foto. Crie as imagens num anúncio novo.");
  const [categoria, fotos] = await Promise.all([lerCategoria(String(item.category_id)), baixarFotos(item)]);

  const nome = String(item.title || estado.titulo).slice(0, 120), vendeu = Number(item.sold_quantity ?? 1) > 0;
  const r = await criarRascunho(db, {
    produto: { nome, marca: valorNoAr(estado, "BRAND"), sobre: estado.descricao.trim() ? `Descrição que está no anúncio hoje:\n${estado.descricao}`.slice(0, 6000) : "" },
    categoria: { id: categoria.id, nome: categoria.nome, caminho: categoria.caminho, limiteTitulo: categoria.limiteTitulo },
    dados: dadosDoNoAr(estado, categoria), codigo: { gtin: valorNoAr(estado, "GTIN"), motivoSemGtin: "" }, titulo: estado.titulo,
  }, por, agora);
  try {
    const guardadas = await guardarFotosNoAr(db, r.id, fotos, por, agora), capa = guardadas[0];
    const refaz: Refaz = {
      mlb, link: String(item.permalink ?? "").replace(/^http:/, "https:"), full: (item.shipping as Bruto | undefined)?.logistic_type === "fulfillment", vendeu, trazidoEm: agora,
      original: estado, noAr: estado, fotos: guardadas, enviadas: {}, aplicando: null, aplicado: null,
    };
    // A capa é a única foto com só o produto: é dela que as imagens novas saem, até alguém pôr uma foto real.
    const pronto = await gravarRefaz(db, r.id, refaz, por, agora, { fotos: [{ id: capa.id, largura: capa.largura, altura: capa.altura }], fotoPrincipal: capa.id });
    if ("recusa" in pronto) throw new FalhaNoAr("Este rascunho foi apagado enquanto o anúncio era trazido.");
    return pronto;
  } catch (e) { await apagarRascunho(db, r.id).catch(() => {}); throw e; }
}

/** Alguém mexeu no anúncio por fora: lê de novo, sem perder o que foi feito aqui. A cópia de antes não muda. */
export async function lerDeNovo(db: Firestore, id: string, por: string, agora: number): Promise<Rascunho | Recusa> {
  const r = await buscarRascunho(db, id);
  if (!r) return { recusa: "nao_existe" };
  if (!r.refaz) return { recusa: "nao_e_refaz" };
  const { item, estado } = await lerNoML(await abrirToken(), r.refaz.mlb);
  const jaTem = new Set([...r.refaz.fotos.map((f) => f.ml), ...Object.values(r.refaz.enviadas)]);
  const novas = await guardarFotosNoAr(db, id, await baixarFotos(item, jaTem), por, agora);
  return gravarRefaz(db, id, { ...r.refaz, noAr: estado, original: r.refaz.aplicado ? r.refaz.original : estado, vendeu: Number(item.sold_quantity ?? 1) > 0, fotos: [...r.refaz.fotos, ...novas], aplicando: null }, por, agora);
}

// ── aplicar ─────────────────────────────────────────────────────────────

export type ResultadoDaParte = { parte: ParteDoRefaz; ok: boolean; texto?: string };
export type ResultadoDoRefaz = { partes: ResultadoDaParte[]; avisos: string[]; anuncio: Rascunho };

const MUDOU = "Isto mudou no Mercado Livre depois que você abriu. Toque em Ler o anúncio de novo e compare outra vez.";
const SEM_RESPOSTA = "O Mercado Livre não respondeu, e a mudança não apareceu no anúncio. Tente de novo.";

/** Troca um pedaço do anúncio. Sem resposta, olha se entrou antes de dizer que não. */
async function trocar(token: string, mlb: string, corpo: Bruto, entrou: (e: EstadoNoAr) => boolean): Promise<string | null> {
  const r = await chamar(token, `/items/${mlb}`, "PUT", corpo);
  if (deuCerto(r)) return null;
  if (r.status !== 0 && r.status < 500) return traduzirErrosDoML(r.json, r.status, null).find((e) => !e.aviso)?.texto ?? "O Mercado Livre recusou.";
  await esperar(1500);
  const agora = await lerNoML(token, mlb).catch(() => null);
  return agora && entrou(agora.estado) ? null : SEM_RESPOSTA;
}
async function trocarTexto(token: string, mlb: string, texto: string): Promise<string | null> {
  let r = await chamar(token, `/items/${mlb}/description?api_version=2`, "PUT", { plain_text: texto });
  // Anúncio que nunca teve descrição: é criar, não trocar.
  if (r.status === 404) r = await chamar(token, `/items/${mlb}/description`, "POST", { plain_text: texto });
  if (deuCerto(r)) return null;
  if (r.status !== 0 && r.status < 500) return traduzirErrosDoML(r.json, r.status, null)[0]?.texto ?? "O Mercado Livre recusou a descrição.";
  await esperar(1500);
  return (await lerTexto(token, mlb)) === texto.trim() ? null : SEM_RESPOSTA;
}

async function subir(db: Firestore, token: string, id: string, nome: string): Promise<string> {
  const img = await buscarImagem(db, id);
  if (!img) throw new FalhaNoAr(`Não achei o arquivo da ${nome}. Escolha ou gere de novo.`);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(img.bytes)], { type: img.mime }), `foto.${img.mime === "image/png" ? "png" : "jpg"}`);
  const s = await chamar(token, "/pictures/items/upload", "POST", form, 2);
  if (!deuCerto(s) || !s.json.id) throw new FalhaNoAr(`O Mercado Livre não aceitou a ${nome}. As fotos do anúncio continuam as de antes.`);
  return String(s.json.id);
}

type Trabalho = { db: Firestore; token: string; refaz: Refaz; item: Bruto; vivo: EstadoNoAr };

/** Cada parte devolve o que deu errado, ou `null`. Quem está no ar diferente do que a tela mostrou não é tocado. */
const FAZER: Record<ParteDoRefaz, (t: Trabalho, c: ComparacaoDoRefaz) => Promise<string | null>> = {
  async fotos({ db, token, refaz, vivo }, c) {
    if (!mesmasFotos(vivo.fotos, refaz.noAr.fotos)) return MUDOU;
    // Sobe tudo antes de trocar: se uma falhar, o anúncio não ficou pela metade.
    const novas = await Promise.all(c.fotos.depois.map(async (f) => f.ml ?? (refaz.enviadas[f.id] = await subir(db, token, f.id, `imagem ${f.n} (${f.nome})`))));
    return trocar(token, refaz.mlb, { pictures: novas.map((id) => ({ id })) }, (e) => mesmasFotos(e.fotos, novas));
  },
  async descricao({ token, refaz, vivo }, c) {
    return vivo.descricao.trim() !== refaz.noAr.descricao.trim() ? MUDOU : trocarTexto(token, refaz.mlb, c.descricao.depois);
  },
  async ficha({ token, refaz, vivo }, c) {
    const { mudancas } = c.ficha;
    if (mudancas.some((m) => valorNoAr(vivo, m.id) !== m.antes)) return MUDOU;
    const recusa = await trocar(token, refaz.mlb, { attributes: mudancas.map((m) => ({ id: m.id, value_name: m.valor })) }, (e) => mudancas.every((m) => igualNoAr(valorNoAr(e, m.id), m.valor)));
    const modelo = mudancas.find((m) => m.id === "MODEL");
    if (recusa || !modelo) return recusa;
    // O ML pode salvar o campo Modelo cortado no meio de uma palavra.
    const inteiro = consertarCorte(modelo.valor, valorNoAr((await lerNoML(token, refaz.mlb)).estado, "MODEL"));
    return inteiro ? trocar(token, refaz.mlb, { attributes: [{ id: "MODEL", value_name: inteiro }] }, (e) => valorNoAr(e, "MODEL") === inteiro) : null;
  },
  async titulo({ token, refaz, item, vivo }, c) {
    if (Number(item.sold_quantity ?? 1) > 0) return "Este anúncio já vendeu, e o Mercado Livre não deixa mais trocar o título.";
    return vivo.titulo !== refaz.noAr.titulo ? MUDOU : trocar(token, refaz.mlb, item.family_name ? { family_name: c.titulo.depois } : { title: c.titulo.depois }, (e) => e.titulo === c.titulo.depois);
  },
};

const VOLTAR: Record<ParteDoRefaz, (t: Trabalho) => Promise<string | null>> = {
  async fotos({ db, token, refaz, vivo }) {
    if (!mesmasFotos(vivo.fotos, refaz.noAr.fotos)) return MUDOU;
    const antes = refaz.original.fotos, por = (ids: readonly string[]) => trocar(token, refaz.mlb, { pictures: ids.map((id) => ({ id })) }, (e) => mesmasFotos(e.fotos, ids));
    if (!(await por(antes))) return null;
    // O ML já tinha apagado as antigas: sobem de novo as que o Dash guardou.
    return por(await Promise.all(antes.map(async (ml, i) => { const f = refaz.fotos.find((x) => x.ml === ml); if (!f) throw new FalhaNoAr(`Não tenho mais a foto ${i + 1} de antes.`); return subir(db, token, f.id, `foto ${i + 1} de antes`); })));
  },
  async descricao({ token, refaz, vivo }) {
    if (vivo.descricao.trim() !== refaz.noAr.descricao.trim()) return MUDOU;
    return refaz.original.descricao.trim() ? trocarTexto(token, refaz.mlb, refaz.original.descricao) : "Antes não havia descrição, e o Mercado Livre não deixa apagar. Mude por lá.";
  },
  async ficha({ token, refaz, vivo }) {
    const mudar = atributosPraVoltar(refaz.original, refaz.noAr);
    if (mudar.some((m) => valorNoAr(vivo, m.id) !== valorNoAr(refaz.noAr, m.id))) return MUDOU;
    return trocar(token, refaz.mlb, { attributes: mudar.map((m) => (m.valor ? { id: m.id, value_name: m.valor } : { id: m.id, value_id: null, value_name: null })) }, (e) => mudar.every((m) => valorNoAr(e, m.id) === m.valor));
  },
  async titulo({ token, refaz, item, vivo }) {
    if (Number(item.sold_quantity ?? 1) > 0) return "O anúncio vendeu depois da troca, e o Mercado Livre não deixa mais mudar o título.";
    return vivo.titulo !== refaz.noAr.titulo ? MUDOU : trocar(token, refaz.mlb, item.family_name ? { family_name: refaz.original.titulo } : { title: refaz.original.titulo }, (e) => e.titulo === refaz.original.titulo);
  },
};

/** Faz uma parte por vez, lê o anúncio no fim e guarda o que está lá de verdade. */
async function executar(db: Firestore, r: Rascunho, partes: readonly ParteDoRefaz[], fazer: (p: ParteDoRefaz, t: Trabalho) => Promise<string | null>, quem: { por: string; agora: number; voltando: boolean }): Promise<ResultadoDoRefaz | Recusa> {
  const refaz: Refaz = { ...r.refaz!, enviadas: { ...r.refaz!.enviadas } }, resultados: ResultadoDaParte[] = [], avisos: string[] = [];
  let final: EstadoNoAr = refaz.noAr;
  try {
    const token = await abrirToken(), { item, estado } = await lerNoML(token, refaz.mlb);
    for (const parte of partes) {
      const texto = await fazer(parte, { db, token, refaz, item, vivo: estado }).catch((e: unknown) => {
        if (!(e instanceof FalhaNoAr)) console.error("refazer", refaz.mlb, parte, e);
        return e instanceof FalhaNoAr ? e.message : "Algo deu errado no Dash. Confira esta parte no Mercado Livre.";
      });
      resultados.push(texto ? { parte, ok: false, texto } : { parte, ok: true });
    }
    const certas = new Set(resultados.filter((x) => x.ok).map((x) => x.parte));
    if (certas.size) {
      const ler = () => lerNoML(token, refaz.mlb).catch(() => null);
      let depois = await ler();
      // O ML às vezes ainda responde o de antes logo depois de trocar.
      if (depois && ((certas.has("fotos") && mesmasFotos(depois.estado.fotos, estado.fotos)) || (certas.has("descricao") && depois.estado.descricao === estado.descricao))) { await esperar(1500); depois = await ler(); }
      if (!depois) avisos.push("As mudanças foram, mas não consegui ler o anúncio depois. Toque em Ler o anúncio de novo antes de mexer outra vez.");
      else {
        // Só o que foi trocado aqui passa a ser o conhecido: se outra coisa mudou por fora, a próxima vez ainda avisa.
        final = { titulo: certas.has("titulo") ? depois.estado.titulo : refaz.noAr.titulo, descricao: certas.has("descricao") ? depois.estado.descricao : refaz.noAr.descricao, atributos: certas.has("ficha") ? depois.estado.atributos : refaz.noAr.atributos, fotos: certas.has("fotos") ? depois.estado.fotos : refaz.noAr.fotos };
        if (item.status === "active" && depois.item.status !== "active") avisos.push("O anúncio estava ativo e agora não está. Abra ele no Mercado Livre pra ver o motivo.");
      }
    }
  } catch (e) {
    if (!(e instanceof FalhaNoAr)) console.error("refazer", refaz.mlb, e);
    if (!resultados.length) resultados.push(...partes.map((parte) => ({ parte, ok: false, texto: e instanceof FalhaNoAr ? e.message : "Algo deu errado no Dash. Nada mudou." })));
  }
  const certas = resultados.filter((x) => x.ok).map((x) => x.parte), antes = refaz.aplicado?.partes ?? [];
  const agora = quem.voltando ? antes.filter((p) => !certas.includes(p)) : PARTES_DO_REFAZ.filter((p) => antes.includes(p) || certas.includes(p));
  const novo: Refaz = { ...refaz, noAr: final, aplicando: null, aplicado: agora.length ? { em: certas.length ? quem.agora : refaz.aplicado?.em ?? quem.agora, por: quem.por, partes: agora } : null };
  const anuncio = await gravarRefaz(db, r.id, novo, quem.por, quem.agora, certas.length ? { situacao: "montando" } : {});
  if (certas.length) await db.collection("auditLog").doc(`audit_${quem.agora}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "editar", entidade: "anuncio", entidadeId: refaz.mlb, entidadeLabel: refaz.noAr.titulo.slice(0, 80), detalhe: `${quem.voltando ? "voltou ao que era" : "refeito"} pelo Criar anúncio: ${certas.map((p) => NOME_DA_PARTE_DO_REFAZ[p].toLowerCase()).join(", ")}`, por: quem.por, em: quem.agora,
  }).catch(() => {});
  return "recusa" in anuncio ? anuncio : { partes: resultados, avisos, anuncio };
}

/** Põe no anúncio as partes que o dono escolheu. */
export async function aplicarNoML(db: Firestore, id: string, pedidas: readonly ParteDoRefaz[], por: string, agora: number, rev?: number): Promise<ResultadoDoRefaz | Recusa> {
  const antes = await buscarRascunho(db, id);
  if (!antes) return { recusa: "nao_existe" };
  if (!antes.refaz || !antes.categoria) return { recusa: "nao_e_refaz" };
  const categoria = await lerCategoria(antes.categoria.id);
  const r = await comecarAplicacao(db, id, por, agora, rev);
  if ("recusa" in r) return r;
  const c = compararRefaz(r, categoria.ficha, conferirAnuncio(r, categoria.ficha), categoria.maxFotos)!;
  return executar(db, r, PARTES_DO_REFAZ.filter((p) => pedidas.includes(p)), async (p, t) => c[p].impede ?? (c[p].mudou ? FAZER[p](t, c) : null), { por, agora, voltando: false });
}

/** Devolve ao anúncio o que ele tinha quando foi trazido. */
export async function voltarNoML(db: Firestore, id: string, por: string, agora: number): Promise<ResultadoDoRefaz | Recusa> {
  const r = await comecarAplicacao(db, id, por, agora);
  if ("recusa" in r) return r;
  return executar(db, r, partesPraVoltar(r.refaz!), (p, t) => VOLTAR[p](t), { por, agora, voltando: true });
}

