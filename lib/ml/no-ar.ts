import "server-only";
import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { getMlAccessToken } from "@/app/api/ml/token";
import { achadosNoAr, depoisDaTroca, juntarComAnterior, lerConferencia, type AnuncioNoAr, type ConferenciaNoAr } from "@/lib/domain/anuncio/no-ar";
import { traduzirErrosDoML } from "@/lib/domain/anuncio/publicacao";
import { chamar, deuCerto, esperar, type Bruto, type Resposta } from "./chamar";
import { anuncioDaLinha, caminhoDeItens, type LinhaDoLote } from "./itens-em-lote";
import { sellerIdAtual } from "./vendedor";

/**
 * As descrições dos anúncios que já estão no ar: ler todas quando o dono pede,
 * e trocar uma quando ele clica em aplicar.
 *
 * Trocar é a única escrita, e tem duas travas: só entra se o texto no ar ainda
 * for o que a pessoa viu, e o texto de antes fica guardado pra dar pra voltar.
 *
 * `anuncios_no_ar/conferencia` é o resultado da última leitura (a tela abre com
 * um documento, sem falar com o ML). `anuncios_no_ar/{MLB}` é o texto de antes, e
 * `anuncios_no_ar/dados_{marca}` é o que se achou pros dados que faltam nele.
 */

export const COLECAO = "anuncios_no_ar";
const ULTIMA = "conferencia";
/** Descrições lidas ao mesmo tempo: rápido, sem o ML pedir pra esperar. */
const JUNTAS = 8;

export class FalhaNoAr extends Error {}

const igualar = (t: unknown) => String(t ?? "").replace(/\r\n?/g, "\n").trim();
export const marcaDe = (t: string) => createHash("sha256").update(igualar(t)).digest("hex").slice(0, 16);

export async function abrirToken(): Promise<string> {
  const token = await getMlAccessToken().catch(() => null);
  if (!token) throw new FalhaNoAr("A conta do Mercado Livre está desconectada. Conecte de novo na aba Acesso.");
  return token;
}

/** Faz `f` em todos, no máximo `n` por vez, na ordem de entrada. */
async function emTurnos<T, R>(itens: readonly T[], n: number, f: (i: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let proximo = 0;
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, async () => { while (proximo < itens.length) { const i = proximo++; saida[i] = await f(itens[i]); } }));
  return saida;
}

/** O texto no ar, ou `null` se o ML não respondeu. Anúncio sem descrição devolve vazio. */
export async function lerTexto(token: string, mlb: string): Promise<string | null> {
  const r = await chamar(token, `/items/${mlb}/description`, "GET", undefined, 3);
  if (r.status === 404) return "";
  // As descrições antigas, em HTML, só vêm em `text`.
  return deuCerto(r) ? igualar(r.json.plain_text || r.json.text) : null;
}

export async function buscarConferencia(db: Firestore): Promise<ConferenciaNoAr | null> {
  return lerConferencia((await db.collection(COLECAO).doc(ULTIMA).get()).data());
}
const guardar = async (db: Firestore, c: ConferenciaNoAr) => { await db.collection(COLECAO).doc(ULTIMA).set(JSON.parse(JSON.stringify(c)) as Bruto); return c; };

async function listarAnuncios(token: string, status: "active" | "paused"): Promise<string[]> {
  const ids: string[] = [], vendedor = await sellerIdAtual();
  for (let offset = 0; offset < 1000; offset += 100) {
    const r = await chamar(token, `/users/${vendedor}/items/search?status=${status}&limit=100&offset=${offset}`, "GET", undefined, 3);
    if (!deuCerto(r) || !Array.isArray(r.json.results)) throw new FalhaNoAr("O Mercado Livre não respondeu a lista de anúncios. Tente de novo em instantes.");
    ids.push(...(r.json.results as unknown[]).map(String));
    if (r.json.results.length < 100) break;
  }
  return ids;
}

/** Lê tudo de novo. São umas 50 leituras no ML pra 40 anúncios, e só quando o dono pede. */
export async function conferirNoAr(db: Firestore, por: string, agora: number): Promise<ConferenciaNoAr> {
  const token = await abrirToken();
  const ids = [...new Set((await Promise.all([listarAnuncios(token, "active"), listarAnuncios(token, "paused")])).flat())];
  const lotes = Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20));
  const [basicos, textos, antes] = await Promise.all([
    emTurnos(lotes, 3, (l) => chamar(token, caminhoDeItens(l, "id,title,status,permalink,thumbnail,shipping,catalog_listing,catalog_product_id"), "GET", undefined, 3)),
    emTurnos(ids, JUNTAS, (id) => lerTexto(token, id)),
    buscarConferencia(db),
  ]);
  const itens = new Map(basicos.flatMap((r) => (Array.isArray(r.json) ? (r.json as LinhaDoLote[]) : [])).flatMap((l) => { const b = anuncioDaLinha(l); return b ? [[String(b.id), b] as const] : []; }));
  const semLer: string[] = [], anuncios: AnuncioNoAr[] = [];
  ids.forEach((mlb, i) => {
    const b = itens.get(mlb), texto = textos[i], produto = String(b?.catalog_product_id ?? ""), catalogo = /^MLB\d+$/.test(produto) ? produto : null;
    if (!b || texto === null) { semLer.push(mlb); return; }
    // No anúncio de catálogo a página é do Mercado Livre: descrição vazia lá não é falta.
    if (!texto && b.catalog_listing === true) return;
    anuncios.push({
      mlb, titulo: String(b.title ?? mlb), miniatura: String(b.thumbnail ?? "").replace(/^http:/, "https:"), link: String(b.permalink ?? "").replace(/^http:/, "https:"),
      pausado: b.status !== "active", full: (b.shipping as Bruto | undefined)?.logistic_type === "fulfillment", marca: marcaDe(texto), achados: achadosNoAr(texto, catalogo), catalogo, trocada: null,
    });
  });
  return guardar(db, juntarComAnterior({ em: agora, por, conferidos: ids.length - semLer.length, semLer, anuncios }, antes));
}

/** O texto de agora, lido na hora de corrigir. Sem texto nenhum, vem junto o que o catálogo usa no produto. */
export async function descricaoDeAgora(mlb: string, catalogo: string | null = null): Promise<{ texto: string; doCatalogo: string }> {
  const token = await abrirToken(), texto = await lerTexto(token, mlb);
  if (texto === null) throw new FalhaNoAr("O Mercado Livre não respondeu. Tente de novo em instantes.");
  if (texto || !catalogo) return { texto, doCatalogo: "" };
  // É só um ponto de partida: se o catálogo não responder, a pessoa escreve do zero.
  const p = await chamar(token, `/products/${catalogo}`, "GET", undefined, 2);
  return { texto, doCatalogo: deuCerto(p) ? igualar((p.json.short_description as Bruto | null | undefined)?.content) : "" };
}

// ── trocar ──────────────────────────────────────────────────────────────

export type Troca = { mlb: string; ok: boolean; texto?: string };

/** O ML aponta a posição do caractere que recusou: mostra o pedaço, que número ninguém acha. */
function recusaDoML(r: Resposta, texto: string): string {
  const posicao = Number(JSON.stringify(r.json.cause ?? "").match(/plain_text\[(\d+)\]/)?.[1]);
  if (Number.isFinite(posicao)) return `O Mercado Livre recusou este pedaço do texto: "${texto.slice(Math.max(0, posicao - 12), posicao + 12).replace(/\s+/g, " ").trim()}". Tire o que não for texto simples.`;
  return traduzirErrosDoML(r.json, r.status, null)[0].texto;
}

/** `emDuvida`: o ML não respondeu nem se o texto entrou. */
type Recusado = { texto: string; emDuvida?: true };

async function mandar(token: string, mlb: string, texto: string): Promise<Recusado | null> {
  let r = await chamar(token, `/items/${mlb}/description?api_version=2`, "PUT", { plain_text: texto });
  // Anúncio que nunca teve descrição: é criar, não trocar.
  if (r.status === 404) r = await chamar(token, `/items/${mlb}/description`, "POST", { plain_text: texto });
  if (deuCerto(r)) return null;
  if (r.status !== 0 && r.status < 500) return { texto: recusaDoML(r, texto) };
  // Sem resposta não quer dizer que não entrou: olha antes de dizer que falhou.
  await esperar(1500);
  const agora = await lerTexto(token, mlb);
  if (agora === igualar(texto)) return null;
  return agora === null
    ? { emDuvida: true, texto: "O Mercado Livre não respondeu, e não deu pra ver se a descrição entrou. Espere uns minutos e abra este anúncio de novo." }
    : { texto: "O Mercado Livre não respondeu, e a descrição continua a antiga. Tente de novo." };
}

/** Põe a lista em dia e anota na trilha quem mexeu em quê. */
async function fechar(db: Firestore, trocas: Troca[], texto: string, trocada: AnuncioNoAr["trocada"], quem: { por: string; agora: number; detalhe: string }) {
  const c = await buscarConferencia(db), mlbs = trocas.filter((t) => t.ok).map((t) => t.mlb);
  const conferencia = c && mlbs.length ? await guardar(db, depoisDaTroca(c, { mlbs, texto, marca: marcaDe(texto), trocada })) : c;
  await Promise.all(mlbs.map((mlb) => db.collection("auditLog").doc(`audit_${quem.agora}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "editar", entidade: "anuncio", entidadeId: mlb, entidadeLabel: (c?.anuncios.find((a) => a.mlb === mlb)?.titulo ?? mlb).slice(0, 80), detalhe: quem.detalhe, por: quem.por, em: quem.agora,
  }).catch(() => {})));
  return { trocas, conferencia };
}

/** Troca a descrição de quem ainda tem o texto que a pessoa viu (`antes`). Um por vez. */
export async function trocarDescricao(db: Firestore, e: { mlbs: readonly string[]; antes: string; texto: string; por: string; agora: number }): Promise<{ trocas: Troca[]; conferencia: ConferenciaNoAr | null }> {
  const token = await abrirToken(), texto = igualar(e.texto), trocas: Troca[] = [];
  for (const mlb of e.mlbs) {
    const atual = await lerTexto(token, mlb);
    if (atual === null) { trocas.push({ mlb, ok: false, texto: "O Mercado Livre não respondeu. Nada mudou." }); continue; }
    if (atual === texto) { trocas.push({ mlb, ok: true }); continue; }
    if (atual !== igualar(e.antes)) { trocas.push({ mlb, ok: false, texto: "A descrição deste anúncio mudou depois que você abriu. Feche e abra de novo pra ver a atual." }); continue; }
    // O texto de antes é guardado primeiro: se algo cair no meio, dá pra voltar.
    const guardado = db.collection(COLECAO).doc(mlb), anterior = (await guardado.get()).data();
    await guardado.set({ antes: atual, depois: texto, em: e.agora, por: e.por });
    const recusa = await mandar(token, mlb, texto);
    // Não entrou: volta a valer o que estava guardado da troca anterior, que é o original.
    if (recusa && !recusa.emDuvida) await (anterior ? guardado.set(anterior) : guardado.delete());
    trocas.push(recusa ? { mlb, ok: false, texto: recusa.texto } : { mlb, ok: true });
  }
  return fechar(db, trocas, texto, { em: e.agora, por: e.por, ...(igualar(e.antes) ? {} : { semAntes: true as const }) }, { por: e.por, agora: e.agora, detalhe: "descrição corrigida pelo Criar anúncio" });
}

/** Põe de volta o texto que estava antes da troca. */
export async function voltarDescricao(db: Firestore, e: { mlb: string; por: string; agora: number }): Promise<{ trocas: Troca[]; conferencia: ConferenciaNoAr | null }> {
  const guardado = (await db.collection(COLECAO).doc(e.mlb).get()).data() as { antes?: unknown; depois?: unknown } | undefined;
  if (typeof guardado?.antes !== "string") throw new FalhaNoAr("Não achei o texto de antes deste anúncio.");
  if (!guardado.antes) throw new FalhaNoAr("Este anúncio não tinha descrição antes. Pra mudar a nova, abra o anúncio no Mercado Livre.");
  const token = await abrirToken(), antes = guardado.antes, atual = await lerTexto(token, e.mlb);
  if (atual === null) throw new FalhaNoAr("O Mercado Livre não respondeu. Nada mudou.");
  if (atual !== igualar(guardado.depois) && atual !== antes) throw new FalhaNoAr("A descrição mudou de novo depois da troca. Confira no Mercado Livre antes de voltar.");
  const recusa = atual === antes ? null : await mandar(token, e.mlb, antes);
  if (recusa) throw new FalhaNoAr(recusa.texto);
  await db.collection(COLECAO).doc(e.mlb).delete();
  return fechar(db, [{ mlb: e.mlb, ok: true }], antes, null, { por: e.por, agora: e.agora, detalhe: "descrição voltou ao texto de antes" });
}
