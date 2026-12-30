"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import type { EstadoDoRobo } from "@/lib/robo/estado";
import { criarLoja } from "./loja";

/** O que o dono ensinou e as dúvidas em aberto, uma leitura só para a tela toda. */
export type EstadoDoSaber = EstadoDoRobo & { /** A conversa livre está ligada (tem chave da OpenAI). */ ia: boolean; lidoEm: number; lendo: boolean; erro: string };

const VALIDADE = 10 * 60_000, VAZIO: EstadoDoSaber = { saber: [], duvidas: [], ensino: false, treino: false, emTreino: false, ia: false, lidoEm: 0, lendo: false, erro: "" };
const loja = criarLoja(VAZIO);
export const useSaber = loja.useLoja, saberAgora = loja.agora, aoMudarSaber = loja.assinar;
let emCurso: Promise<void> | null = null;

export function lerSaber(forcar = false): Promise<void> {
  if (emCurso) return emCurso;
  if (!forcar && Date.now() - loja.agora().lidoEm < VALIDADE) return Promise.resolve();
  loja.mudar({ lendo: true });
  emCurso = (async () => {
    const r = await authedFetch("/api/robo/saber", { cache: "no-store" }).catch(() => null), j = (await r?.json().catch(() => null)) as (EstadoDoRobo & { ia: boolean }) | null;
    loja.mudar(r?.ok && j ? { ...j, lidoEm: Date.now(), lendo: false, erro: "" } : { lendo: false, erro: "Não consegui ler o que o Cauã ensinou." });
    emCurso = null;
  })();
  return emCurso;
}

export type Mandado<T> = { ok: true; j: T } | { ok: false; texto: string };
/** Pergunta, responde, ensina ou tira. A tela já fica com o estado novo que volta. */
export async function mandar<T extends object = object>(rota: "saber" | "duvidas", corpo: object): Promise<Mandado<T>> {
  const r = await authedFetch(`/api/robo/${rota}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as (EstadoDoRobo & T & { details?: string }) | null;
  if (!r?.ok || !j) return { ok: false, texto: j?.details ?? (r ? "Não deu certo agora. Tente de novo." : "Sem internet agora. Tente de novo.") };
  loja.mudar({ saber: j.saber, duvidas: j.duvidas, ensino: j.ensino, treino: j.treino, emTreino: j.emTreino, lidoEm: Date.now(), erro: "" });
  return { ok: true, j };
}
