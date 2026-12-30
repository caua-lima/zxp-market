import "server-only";
import { randomBytes } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { normalizar } from "@/lib/domain/busca-texto";
import { enxugar, MAX_SABER, type CampanhaCitada, type Duvida, type QuantoVale, type Saber } from "@/lib/domain/robo/saber";
import { papelDe } from "@/lib/domain/types";
import { caminhoDoTime } from "@/lib/empresas";

/**
 * O que o robô aprendeu e as dúvidas que esperam pelo dono. São dois documentos, e não um
 * por item: abrir o robô custa duas leituras, não importa o quanto ele já saiba.
 *
 *   robo_config/saber    → { itens: Saber[], professor?: e-mail, treinoFim?: quando o dono encerrou }
 *   robo_config/duvidas  → { itens: Duvida[] }
 */
const COLECAO = "robo_config";
/** Quem ensina é o Master com este primeiro nome: o robô decide do jeito dele. Sem ninguém assim, todo Master ensina. */
const NOME_DO_PROFESSOR = "caua";
/** Quem está aprendendo a tocar a loja: o robô lembra de falar com o dono antes, até ele encerrar. */
const NOME_DE_QUEM_APRENDE = "luiza";
export const ehQuemAprende = (nome: string) => normalizar(primeiroNome(nome)) === NOME_DE_QUEM_APRENDE;

export type Pessoa = { email: string; nome: string };
export type RecusaDoSaber = { recusa: "nao_existe" | "ja_fechada" | "cheio" };
export const foiRecusa = <T>(v: T | RecusaDoSaber): v is RecusaDoSaber => Boolean(v) && typeof v === "object" && "recusa" in (v as object);
export const primeiroNome = (nome: string) => nome.trim().split(/[\s@]+/)[0] ?? "";

const docs = (db: Firestore) => ({ saber: db.collection(COLECAO).doc("saber"), duvidas: db.collection(COLECAO).doc("duvidas") });
const itensDe = <T>(d: FirebaseFirestore.DocumentData | undefined): T[] => (Array.isArray(d?.itens) ? (d.itens as T[]) : []);
const novoId = () => randomBytes(8).toString("hex");
const semVazio = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Os Masters do time, com o nome de cada um. */
async function masters(db: Firestore): Promise<Pessoa[]> {
  const snap = await db.collection(caminhoDoTime()).get();
  return snap.docs.map((d) => ({ x: d.data() ?? {}, id: d.id })).filter(({ x }) => papelDe(x.role) === "owner")
    .map(({ x, id }) => ({ email: String(x.email ?? id).trim().toLowerCase(), nome: String(x.displayName ?? "") })).filter((p) => p.email);
}
const acharProfessor = (time: readonly Pessoa[]) => time.find((p) => normalizar(primeiroNome(p.nome)) === NOME_DO_PROFESSOR)?.email ?? null;

export type TudoQueSabe = { saber: Saber[]; duvidas: Duvida[]; /** E-mail. null = todo Master ensina. */ professor: string | null; /** O treinamento ainda está aberto. */ treino: boolean };

export async function lerTudoQueSabe(db: Firestore): Promise<TudoQueSabe> {
  const r = docs(db), [s, d] = await db.getAll(r.saber, r.duvidas);
  let professor = typeof s.data()?.professor === "string" ? (s.data()!.professor as string) : null;
  if (!professor) {
    professor = acharProfessor(await masters(db));
    if (professor) await r.saber.set({ professor }, { merge: true });
  }
  return { saber: itensDe<Saber>(s.data()), duvidas: itensDe<Duvida>(d.data()), professor, treino: typeof s.data()?.treinoFim !== "number" };
}

/** O dono encerra o treinamento, ou abre de novo. */
export async function mudarTreino(db: Firestore, aberto: boolean, agora: number): Promise<void> {
  await docs(db).saber.set({ treinoFim: aberto ? null : agora }, { merge: true });
}

/** Quem recebe a pergunta. Lê o time de novo: quem ensina pode ter saído, e pergunta é rara. */
async function paraQuemVai(db: Firestore): Promise<string[]> {
  const time = await masters(db), professor = acharProfessor(time);
  if (professor) await docs(db).saber.set({ professor }, { merge: true });
  return professor ? [professor] : time.map((p) => p.email);
}

/** Guarda a pergunta. A mesma pessoa perguntando a mesma coisa de novo não cria outra. */
export async function perguntarAoDono(db: Firestore, p: { pergunta: string; de: Pessoa; aba: string; campanha?: CampanhaCitada; oQueEuDisse?: string }, agora: number): Promise<{ duvida: Duvida; nova: boolean; para: string[] }> {
  const ref = docs(db).duvidas;
  const r = await db.runTransaction(async (tx) => {
    const itens = itensDe<Duvida>((await tx.get(ref)).data());
    const igual = itens.find((d) => d.situacao === "aberta" && d.de.email === p.de.email && normalizar(d.pergunta) === normalizar(p.pergunta) && d.campanha?.id === p.campanha?.id);
    if (igual) return { duvida: igual, nova: false };
    const duvida: Duvida = semVazio({ id: novoId(), pergunta: p.pergunta, de: p.de, em: agora, aba: p.aba, campanha: p.campanha, oQueEuDisse: p.oQueEuDisse || undefined, situacao: "aberta" as const });
    tx.set(ref, { itens: enxugar([...itens, duvida]) });
    return { duvida, nova: true };
  });
  return { ...r, para: r.nova ? await paraQuemVai(db) : [] };
}

/** Guarda o que ele ensinou. Com `id`, corrige o que já estava lá. */
export async function ensinar(db: Firestore, s: { id?: string; pergunta: string; resposta: string; campanha?: CampanhaCitada; ate?: string; segurar?: boolean }, por: string, agora: number): Promise<Saber | RecusaDoSaber> {
  const ref = docs(db).saber;
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() ?? {}, itens = itensDe<Saber>(d);
    if (s.id && !itens.some((x) => x.id === s.id)) return { recusa: "nao_existe" as const };
    if (!s.id && itens.length >= MAX_SABER) return { recusa: "cheio" as const };
    const novo: Saber = semVazio({ id: s.id ?? novoId(), pergunta: s.pergunta, resposta: s.resposta, por, em: agora, campanha: s.campanha, ate: s.ate, segurar: s.segurar || undefined });
    tx.set(ref, { ...d, itens: s.id ? itens.map((x) => (x.id === s.id ? novo : x)) : [novo, ...itens] });
    return novo;
  });
}

export async function esquecer(db: Firestore, id: string): Promise<true | RecusaDoSaber> {
  const ref = docs(db).saber;
  return db.runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() ?? {}, itens = itensDe<Saber>(d);
    if (!itens.some((x) => x.id === id)) return { recusa: "nao_existe" as const };
    tx.set(ref, { ...d, itens: itens.filter((x) => x.id !== id) });
    return true as const;
  });
}

/** Fecha a dúvida: com resposta, ou descartada (sem). Só a aberta muda, para dois toques não responderem duas vezes. */
export async function fecharDuvida(db: Firestore, id: string, resposta: string | null, agora: number): Promise<Duvida | RecusaDoSaber> {
  const ref = docs(db).duvidas;
  return db.runTransaction(async (tx) => {
    const itens = itensDe<Duvida>((await tx.get(ref)).data()), antes = itens.find((x) => x.id === id);
    if (!antes) return { recusa: "nao_existe" as const };
    if (antes.situacao !== "aberta") return { recusa: "ja_fechada" as const };
    const depois: Duvida = semVazio({ ...antes, situacao: resposta ? "respondida" as const : "descartada" as const, resposta: resposta ?? undefined, respondidaEm: agora });
    tx.set(ref, { itens: enxugar(itens.map((x) => (x.id === id ? depois : x))) });
    return depois;
  });
}

/** O que a resposta de uma dúvida ensina, conforme o quanto ela vale. `null` = nada. */
export function ensinamentoDa(d: Duvida, r: { resposta: string; quanto: QuantoVale; ate?: string; segurar?: boolean }): Parameters<typeof ensinar>[1] | null {
  if (r.quanto === "so_esta" || (r.quanto === "campanha" && !d.campanha)) return null;
  return { pergunta: d.pergunta, resposta: r.resposta, ...(r.quanto === "campanha" ? { campanha: d.campanha, ate: r.ate, segurar: r.segurar } : {}) };
}
