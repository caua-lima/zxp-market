import "server-only";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { cifrar, decifrar, derivarChave } from "@/lib/cofre-cripto";
import { cabeNoLimite, emDolar, lerLimite, LIMITE_PADRAO_USD, mesDoUso, type Tarefa } from "@/lib/domain/anuncio/custo-ia";

/**
 * A chave da OpenAI e o quanto ela já gastou no mês.
 *
 * O dono cola a chave na tela e ela é guardada CIFRADA, com o mesmo cofre das
 * senhas (lib/cofre-cripto.ts): o banco, ou um backup dele, não abre nada.
 * Nenhuma rota devolve a chave — a tela só mostra o final, pra conferir qual é.
 *
 * `OPENAI_API_KEY` na Vercel também serve, e vale quando não há chave guardada.
 *
 *   ia_config/openai        → { cifrada, final, limiteUsd, por, em }
 *   ia_config/uso_2026-12   → { usd, ler_fotos, escrever, imagem, conferir_imagem, pesquisar }
 */

const COLECAO = "ia_config";
const DOC_CHAVE = "openai";

const segredo = () => derivarChave(process.env.SENHAS_COFRE_CHAVE || process.env.FIREBASE_PRIVATE_KEY || "");

/** Formato das chaves da OpenAI: "sk-…", "sk-proj-…". Só pra recusar colagem errada na hora. */
export const pareceChave = (v: unknown): v is string => typeof v === "string" && /^sk-[A-Za-z0-9_-]{20,300}$/.test(v.trim());

type Guardado = { cifrada?: string; final?: string; limiteUsd?: number; por?: string; em?: number };

async function ler(db: Firestore, agora: number): Promise<{ config: Guardado; gasto: number; uso: Record<string, unknown> }> {
  const col = db.collection(COLECAO);
  const [c, u] = await db.getAll(col.doc(DOC_CHAVE), col.doc(`uso_${mesDoUso(agora)}`));
  const uso = u.data() ?? {};
  return { config: (c.data() ?? {}) as Guardado, gasto: Number(uso.usd) || 0, uso };
}

export type EstadoDaIA = {
  ligada: boolean;
  /** Existe uma chave guardada, mas o segredo do servidor mudou: precisa colar de novo. */
  ilegivel: boolean;
  origem: "dash" | "vercel" | null;
  final: string;
  por: string;
  em: number;
  limiteUsd: number;
  gastoUsd: number;
  imagens: number;
};

export async function estadoDaIA(db: Firestore, agora: number): Promise<EstadoDaIA> {
  const { config, gasto, uso } = await ler(db, agora);
  const guardada = config.cifrada ? decifrar(config.cifrada, segredo()) : null;
  const daVercel = process.env.OPENAI_API_KEY?.trim() ?? "";
  const origem = guardada ? "dash" : daVercel ? "vercel" : null;
  return {
    ligada: origem !== null, ilegivel: Boolean(config.cifrada) && !guardada, origem,
    final: guardada ? String(config.final ?? "") : daVercel.slice(-4), por: guardada ? String(config.por ?? "") : "", em: guardada ? Number(config.em) || 0 : 0,
    limiteUsd: config.limiteUsd === undefined ? LIMITE_PADRAO_USD : lerLimite(config.limiteUsd), gastoUsd: Math.round(gasto * 10_000) / 10_000, imagens: Number(uso.imagem) || 0,
  };
}

export async function guardarChave(db: Firestore, chave: string, por: string, agora: number): Promise<void> {
  const limpa = chave.trim();
  await db.collection(COLECAO).doc(DOC_CHAVE).set({ cifrada: cifrar(limpa, segredo()), final: limpa.slice(-4), por, em: agora }, { merge: true });
}

export async function apagarChave(db: Firestore): Promise<void> {
  await db.collection(COLECAO).doc(DOC_CHAVE).set({ cifrada: FieldValue.delete(), final: FieldValue.delete(), por: FieldValue.delete(), em: FieldValue.delete() }, { merge: true });
}

export async function mudarLimite(db: Firestore, limite: unknown): Promise<void> {
  await db.collection(COLECAO).doc(DOC_CHAVE).set({ limiteUsd: lerLimite(limite) }, { merge: true });
}

export type Abertura = { ok: true; chave: string } | { ok: false; codigo: "sem_chave" | "limite_do_mes"; texto: string };

/** Antes de cada chamada: tem chave, e ela ainda cabe no limite do mês? */
export async function abrirIA(db: Firestore, tarefa: Tarefa, agora: number): Promise<Abertura> {
  const { config, gasto } = await ler(db, agora);
  const chave = (config.cifrada ? decifrar(config.cifrada, segredo()) : null) ?? process.env.OPENAI_API_KEY?.trim();
  if (!chave) return { ok: false, codigo: "sem_chave", texto: "O automático está desligado: falta a chave da OpenAI. Use o botão de copiar o pedido pro ChatGPT." };
  const limite = config.limiteUsd === undefined ? LIMITE_PADRAO_USD : lerLimite(config.limiteUsd);
  if (!cabeNoLimite({ gasto, limite, tarefa })) {
    return { ok: false, codigo: "limite_do_mes", texto: `O gasto com IA chegou no limite do mês (${emDolar(gasto)} de ${emDolar(limite)}). O dono pode aumentar em Criar anúncio › ChatGPT, ou use o botão de copiar o pedido.` };
  }
  return { ok: true, chave };
}

/** Soma sem ler: `increment` aguenta as sete imagens terminando ao mesmo tempo. */
export async function somarGasto(db: Firestore, tarefa: Tarefa, usd: number, agora: number): Promise<void> {
  await db.collection(COLECAO).doc(`uso_${mesDoUso(agora)}`).set({ usd: FieldValue.increment(usd), [tarefa]: FieldValue.increment(1), em: agora }, { merge: true });
}
