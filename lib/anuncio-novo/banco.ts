import "server-only";
import { randomBytes } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { emPedacos, type ImagemLida } from "@/lib/domain/anuncio/arquivo-imagem";
import type { ConferenciaDaImagem } from "@/lib/domain/anuncio/ia";
import { APLICACAO_VENCE_MS, type FotoNoAr, type Refaz } from "@/lib/domain/anuncio/refazer";
import { emTurnos } from "@/lib/em-turnos";
import type { NumeroDaImagem } from "@/lib/domain/anuncio/imagens";
import {
  canaisQueFaltam, chaveDoSlot, idLimpo, lerRascunho, MAX_FOTOS, MAX_VERSOES, resumir, trabalhando, TRABALHO_VENCE_MS,
  type FotoDoProduto, type Mudanca, type Publicacao, type Rascunho, type ResumoDoRascunho, type VersaoDaImagem,
} from "@/lib/domain/anuncio/rascunho";

/**
 * Onde o anúncio em montagem mora.
 *
 * `anuncios_novos/{id}` é o rascunho, só texto. As imagens ficam à parte, em
 * `anuncios_novos_imagens`: o Firestore aceita até 1 MB por documento, então a
 * grande vai em pedaços ("abc", "abcp1", "abcp2"…). Id de imagem nunca é
 * reaproveitado — o navegador pode guardar cada uma pra sempre e não lê de novo.
 *
 * Toda gravação troca só o caminho que mudou. É o que deixa oito imagens
 * terminarem ao mesmo tempo enquanto alguém escreve a descrição.
 */

const COLECAO = "anuncios_novos";
const COLECAO_IMAGENS = "anuncios_novos_imagens";
const MAX_LISTA = 60;

/** Letras e números, 20 posições: serve de id e de pedaço de caminho no Firestore. */
export function novoId(): string {
  const ABC = "abcdefghijkmnpqrstuvwxyz23456789";
  return [...randomBytes(20)].map((b) => ABC[b % ABC.length]).join("");
}

/**
 * Toda escrita soma 1. As oito imagens terminam quase juntas e cada resposta traz
 * o anúncio inteiro: é por este número que a tela sabe qual é a mais nova.
 */
const maisUma = () => ({ rev: FieldValue.increment(1) });

export type Recusa = { recusa: "nao_existe" | "ja_publicado" | "muitas_fotos" | "trabalhando" | "publicando" | "publicacao_em_duvida" | "nao_e_refaz" | "aplicando" | "mudou" | "e_refaz" };

// ── rascunho ────────────────────────────────────────────────────────────

export async function criarRascunho(db: Firestore, inicial: Record<string, unknown>, por: string, agora: number): Promise<Rascunho> {
  const id = novoId();
  // JSON tira os `undefined`, que o Firestore recusa.
  const doc = { ...(JSON.parse(JSON.stringify(inicial)) as Record<string, unknown>), situacao: "montando", criadoEm: agora, criadoPor: por, atualizadoEm: agora, atualizadoPor: por, rev: 1 };
  await db.collection(COLECAO).doc(id).create(doc);
  return lerRascunho(id, doc);
}

export async function buscarRascunho(db: Firestore, id: string): Promise<Rascunho | null> {
  if (!idLimpo(id)) return null;
  const snap = await db.collection(COLECAO).doc(id).get();
  return snap.exists ? lerRascunho(id, snap.data()) : null;
}

/** Só os campos da lista: rascunho com estratégia e textos tem uns 20 KB, e a lista não usa. */
export async function listarRascunhos(db: Firestore): Promise<ResumoDoRascunho[]> {
  const snap = await db.collection(COLECAO).orderBy("atualizadoEm", "desc").limit(MAX_LISTA)
    .select("situacao", "atualizadoEm", "atualizadoPor", "miniatura", "produto.nome", "dados", "titulo", "imagens", "publicacoes", "refaz.mlb", "refaz.fotos", "refaz.aplicado", "avaliacao").get();
  return snap.docs.map((d) => resumir(lerRascunho(d.id, d.data())));
}

export async function gravarMudancas(db: Firestore, id: string, mudancas: readonly Mudanca[], por: string, agora: number): Promise<Rascunho | Recusa> {
  const ref = db.collection(COLECAO).doc(id);
  const antes = await buscarRascunho(db, id);
  if (!antes) return { recusa: "nao_existe" };
  if (antes.situacao === "publicado") return { recusa: "ja_publicado" };
  if (mudancas.length) {
    const campos: Record<string, unknown> = { ...maisUma(), atualizadoEm: agora, atualizadoPor: por };
    for (const m of mudancas) campos[m.caminho.join(".")] = m.valor === undefined ? null : (JSON.parse(JSON.stringify(m.valor)) as unknown);
    await ref.update(campos);
  }
  return (await buscarRascunho(db, id)) ?? { recusa: "nao_existe" };
}

export async function mudarSituacao(db: Firestore, id: string, situacao: "montando" | "pronto", por: string, agora: number): Promise<void> {
  await db.collection(COLECAO).doc(id).update({ ...maisUma(), situacao, atualizadoEm: agora, atualizadoPor: por });
}

export async function apagarRascunho(db: Firestore, id: string): Promise<void> {
  await apagarImagensDoRascunho(db, id);
  await db.collection(COLECAO).doc(id).delete();
}

// ── imagem ──────────────────────────────────────────────────────────────

export type ImagemGuardada = { bytes: Buffer; mime: ImagemLida["mime"]; largura: number; altura: number; rascunhoId: string };

async function guardarBytes(db: Firestore, e: { rascunhoId: string; bytes: Uint8Array; imagem: ImagemLida; por: string; agora: number }): Promise<string> {
  const id = novoId(), pedacos = emPedacos(e.bytes), col = db.collection(COLECAO_IMAGENS);
  // O primeiro pedaço por último: enquanto ele não existe, a imagem não existe.
  for (let i = pedacos.length - 1; i >= 1; i--) await col.doc(`${id}p${i}`).create({ rascunhoId: e.rascunhoId, bytes: Buffer.from(pedacos[i]) });
  await col.doc(id).create({
    rascunhoId: e.rascunhoId, mime: e.imagem.mime, largura: e.imagem.largura, altura: e.imagem.altura, pedacos: pedacos.length,
    bytes: Buffer.from(pedacos[0] ?? new Uint8Array()), criadoEm: e.agora, criadoPor: e.por,
  });
  return id;
}

export async function buscarImagem(db: Firestore, id: string): Promise<ImagemGuardada | null> {
  if (!idLimpo(id)) return null;
  const col = db.collection(COLECAO_IMAGENS);
  const snap = await col.doc(id).get();
  const d = snap.data();
  if (!d || !d.mime) return null;
  const partes = [Buffer.from(d.bytes as Uint8Array)];
  const total = Number(d.pedacos ?? 1);
  if (total > 1) {
    const resto = await db.getAll(...Array.from({ length: total - 1 }, (_, i) => col.doc(`${id}p${i + 1}`)));
    for (const r of resto) { const b = r.data()?.bytes as Uint8Array | undefined; if (!b) return null; partes.push(Buffer.from(b)); }
  }
  return { bytes: Buffer.concat(partes), mime: d.mime === "image/png" ? "image/png" : "image/jpeg", largura: Number(d.largura) || 0, altura: Number(d.altura) || 0, rascunhoId: String(d.rascunhoId ?? "") };
}

async function apagarBytes(db: Firestore, id: string): Promise<void> {
  const col = db.collection(COLECAO_IMAGENS), snap = await col.doc(id).get();
  const total = Number(snap.data()?.pedacos ?? 1);
  for (let i = 0; i < total; i++) await col.doc(i ? `${id}p${i}` : id).delete();
}

export async function apagarImagensDoRascunho(db: Firestore, rascunhoId: string): Promise<number> {
  const snap = await db.collection(COLECAO_IMAGENS).where("rascunhoId", "==", rascunhoId).select().get();
  for (const d of snap.docs) await d.ref.delete();
  return snap.docs.length;
}

/** As fotos de um anúncio que está no ar, na ordem. Ficam até o rascunho ser apagado. */
export async function guardarFotosNoAr(db: Firestore, rascunhoId: string, fotos: readonly { ml: string; bytes: Uint8Array; imagem: ImagemLida }[], por: string, agora: number): Promise<FotoNoAr[]> {
  return emTurnos(fotos, 4, async (f) => ({ id: await guardarBytes(db, { rascunhoId, bytes: f.bytes, imagem: f.imagem, por, agora }), ml: f.ml, largura: f.imagem.largura, altura: f.imagem.altura }));
}

/** O que o servidor sabe do anúncio no ar. A tela não escreve aqui. */
export async function gravarRefaz(db: Firestore, id: string, refaz: Refaz, por: string, agora: number, mais: Record<string, unknown> = {}): Promise<Rascunho | Recusa> {
  await db.collection(COLECAO).doc(id).update({ ...maisUma(), ...(JSON.parse(JSON.stringify({ refaz, ...mais })) as Record<string, unknown>), atualizadoEm: agora, atualizadoPor: por });
  return (await buscarRascunho(db, id)) ?? { recusa: "nao_existe" };
}

/** Um clique por vez: duas aplicações ao mesmo tempo misturariam as fotos. */
export async function comecarAplicacao(db: Firestore, id: string, por: string, agora: number, /** O rascunho que a pessoa viu na tela. */ rev?: number): Promise<Rascunho | Recusa> {
  const ref = db.collection(COLECAO).doc(id);
  return db.runTransaction(async (tx): Promise<Rascunho | Recusa> => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { recusa: "nao_existe" };
    const r = lerRascunho(id, snap.data());
    if (!r.refaz) return { recusa: "nao_e_refaz" };
    if (rev !== undefined && rev !== r.rev) return { recusa: "mudou" };
    if (r.refaz.aplicando && agora - r.refaz.aplicando.desde < APLICACAO_VENCE_MS) return { recusa: "aplicando" };
    tx.update(ref, { ...maisUma(), "refaz.aplicando": { desde: agora, por } });
    return r;
  });
}

/** Foto real do produto. `arrayUnion` porque várias sobem ao mesmo tempo. */
export async function guardarFoto(db: Firestore, r: Rascunho, e: { bytes: Uint8Array; imagem: ImagemLida; por: string; agora: number }): Promise<FotoDoProduto | Recusa> {
  if (r.situacao === "publicado") return { recusa: "ja_publicado" };
  if (r.fotos.length >= MAX_FOTOS) return { recusa: "muitas_fotos" };
  const id = await guardarBytes(db, { rascunhoId: r.id, ...e });
  const foto: FotoDoProduto = { id, largura: e.imagem.largura, altura: e.imagem.altura };
  await db.collection(COLECAO).doc(r.id).update({ ...maisUma(), fotos: FieldValue.arrayUnion(foto), atualizadoEm: e.agora, atualizadoPor: e.por });
  return foto;
}

/**
 * Imagem pronta de uma das 8 posições: gerada aqui ou colada do ChatGPT. Entra
 * já escolhida. Passou de 8 versões, sai a mais antiga; a que estava escolhida
 * até agora nunca sai sozinha, que a pessoa pode querer voltar pra ela.
 */
export async function guardarVersao(db: Firestore, r: Rascunho, n: NumeroDaImagem, e: { bytes: Uint8Array; imagem: ImagemLida; origem: VersaoDaImagem["origem"]; por: string; agora: number }): Promise<VersaoDaImagem | Recusa> {
  if (r.situacao === "publicado") return { recusa: "ja_publicado" };
  const id = await guardarBytes(db, { rascunhoId: r.id, bytes: e.bytes, imagem: e.imagem, por: e.por, agora: e.agora });
  const slot = `imagens.${chaveDoSlot(n)}`;
  const dados = { origem: e.origem, em: e.agora, por: e.por, largura: e.imagem.largura, altura: e.imagem.altura };
  const antes = r.imagens[n], daqui = antes.versoes.filter((v) => v.origem !== "no_ar"), sobra = daqui.length >= MAX_VERSOES ? daqui.filter((v) => v.id !== antes.escolhida).at(-1) : undefined;
  await db.collection(COLECAO).doc(r.id).update({
    [`${slot}.versoes.${id}`]: dados, [`${slot}.escolhida`]: id, [`${slot}.trabalho`]: null, ...(sobra ? { [`${slot}.versoes.${sobra.id}`]: FieldValue.delete() } : {}),
    ...maisUma(), atualizadoEm: e.agora, atualizadoPor: e.por,
  });
  if (sobra) await apagarBytes(db, sobra.id);
  return { id, ...dados };
}

/** Tira do rascunho antes de apagar os bytes: se cair no meio, sobra lixo no banco, nunca imagem quebrada na tela. */
export async function removerImagem(db: Firestore, r: Rascunho, imagemId: string, por: string, agora: number): Promise<void> {
  const mudou: Record<string, unknown> = {}, doNoAr = r.refaz?.fotos.some((f) => f.id === imagemId);
  const foto = r.fotos.find((f) => f.id === imagemId);
  if (foto) { mudou.fotos = FieldValue.arrayRemove(foto); if (r.fotoPrincipal === imagemId) mudou.fotoPrincipal = ""; }
  for (const [n, slot] of Object.entries(r.imagens)) if (!doNoAr && slot.versoes.some((v) => v.id === imagemId)) {
    const base = `imagens.${chaveDoSlot(Number(n))}`;
    mudou[`${base}.versoes.${imagemId}`] = FieldValue.delete();
    if (slot.escolhida === imagemId) mudou[`${base}.escolhida`] = slot.versoes.find((v) => v.id !== imagemId)?.id ?? "";
  }
  if (!Object.keys(mudou).length) return; // não é deste rascunho
  await db.collection(COLECAO).doc(r.id).update({ ...mudou, ...maisUma(), atualizadoEm: agora, atualizadoPor: por });
  // A foto do anúncio no ar é a cópia de segurança dele: sai da lista e o arquivo fica.
  if (!doNoAr) await apagarBytes(db, imagemId);
}

// ── trabalho em andamento ───────────────────────────────────────────────

/**
 * Marca "gerando" ANTES de chamar a IA. Em transação: dois cliques (ou duas
 * pessoas) na mesma imagem pagariam duas vezes por ela.
 */
export async function comecarTrabalho(db: Firestore, id: string, n: NumeroDaImagem, por: string, agora: number): Promise<{ trabalho: string; rascunho: Rascunho } | Recusa> {
  const ref = db.collection(COLECAO).doc(id);
  return db.runTransaction(async (tx): Promise<{ trabalho: string; rascunho: Rascunho } | Recusa> => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { recusa: "nao_existe" };
    const r = lerRascunho(id, snap.data());
    if (r.situacao === "publicado") return { recusa: "ja_publicado" };
    if (trabalhando(r.imagens[n].trabalho, agora)) return { recusa: "trabalhando" };
    const trabalho = novoId();
    tx.update(ref, { ...maisUma(), [`imagens.${chaveDoSlot(n)}.trabalho`]: { id: trabalho, desde: agora, por } });
    return { trabalho, rascunho: r };
  });
}

/** A falha fica escrita na posição: quem voltar depois vê o motivo em vez de um vazio. */
export async function falharTrabalho(db: Firestore, id: string, n: NumeroDaImagem, trabalho: { id: string; desde: number; por: string }, erro: string): Promise<void> {
  await db.collection(COLECAO).doc(id).update({ ...maisUma(), [`imagens.${chaveDoSlot(n)}.trabalho`]: { ...trabalho, erro: erro.slice(0, 400) } });
}

export async function gravarConferencia(db: Firestore, id: string, n: NumeroDaImagem, versao: string, c: ConferenciaDaImagem): Promise<void> {
  if (!idLimpo(versao)) return;
  await db.collection(COLECAO).doc(id).update({ ...maisUma(), [`imagens.${chaveDoSlot(n)}.versoes.${versao}.conferencia`]: c });
}

// ── publicação ──────────────────────────────────────────────────────────

/**
 * Só uma publicação por vez, e nunca duas do mesmo anúncio sem alguém olhar.
 *
 * Se a tentativa anterior morreu no meio (ou o ML não respondeu), o anúncio
 * pode já existir lá: aí só publica de novo com `mesmoAssim`, depois que a
 * pessoa conferiu.
 */
export async function comecarPublicacao(db: Firestore, id: string, por: string, agora: number, mesmoAssim = false): Promise<Rascunho | Recusa> {
  const ref = db.collection(COLECAO).doc(id);
  return db.runTransaction(async (tx): Promise<Rascunho | Recusa> => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { recusa: "nao_existe" };
    const r = lerRascunho(id, snap.data());
    if (r.refaz) return { recusa: "e_refaz" };
    if (r.situacao === "publicado" || (r.canais.length > 0 && !canaisQueFaltam(r).length)) return { recusa: "ja_publicado" };
    const t = r.publicando;
    if (t && !t.duvida && agora - t.desde < TRABALHO_VENCE_MS) return { recusa: "publicando" };
    if (t && !mesmoAssim) return { recusa: "publicacao_em_duvida" };
    tx.update(ref, { ...maisUma(), publicando: { desde: agora, por } });
    return { ...r, publicando: { desde: agora, por } };
  });
}

/** Gravado assim que o ML cria cada anúncio: se o resto falhar, o próximo clique não cria outro. */
export async function registrarPublicacao(db: Firestore, id: string, p: Publicacao): Promise<void> {
  await db.collection(COLECAO).doc(id).update({ ...maisUma(), publicacoes: FieldValue.arrayUnion(p), atualizadoEm: p.em, atualizadoPor: p.por });
}

/** Troca a publicação por ela mesma com os avisos do que não deu certo depois. */
export async function anotarAvisos(db: Firestore, id: string, mlb: string, avisos: readonly string[]): Promise<void> {
  if (!avisos.length) return;
  const r = await buscarRascunho(db, id);
  if (r) await db.collection(COLECAO).doc(id).update({ ...maisUma(), publicacoes: r.publicacoes.map((p) => (p.mlb === mlb ? { ...p, avisos: [...avisos] } : p)) });
}

export async function terminarPublicacao(db: Firestore, id: string, por: string, agora: number, duvida?: string): Promise<Rascunho | null> {
  const r = await buscarRascunho(db, id);
  if (!r) return null;
  const acabou = r.publicacoes.length > 0 && !canaisQueFaltam(r).length;
  await db.collection(COLECAO).doc(id).update({ ...maisUma(), publicando: duvida ? { desde: agora, por, duvida } : null, ...(acabou ? { situacao: "publicado" } : {}), atualizadoEm: agora, atualizadoPor: por });
  return buscarRascunho(db, id);
}

/** Depois de publicado, ficam as fotos reais e as imagens que foram pro anúncio. */
export async function apagarVersoesSobrando(db: Firestore, r: Rascunho): Promise<number> {
  const campos: Record<string, unknown> = maisUma(), ids: string[] = [];
  for (const [n, slot] of Object.entries(r.imagens)) for (const v of slot.versoes) if (v.id !== slot.escolhida) {
    ids.push(v.id);
    campos[`imagens.${chaveDoSlot(Number(n))}.versoes.${v.id}`] = FieldValue.delete();
  }
  if (!ids.length) return 0;
  await db.collection(COLECAO).doc(r.id).update(campos);
  for (const id of ids) await apagarBytes(db, id);
  return ids.length;
}
