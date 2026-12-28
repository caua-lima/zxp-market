"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import type { DiaDoAds } from "@/lib/domain/robo/diario";
import type { AdsAlteracao } from "@/lib/domain/types";
import { criarLoja } from "./loja";

/**
 * O histórico das campanhas na tela. O que já está guardado aparece na hora; o que falta é
 * lido no Mercado Livre em pedaços, com a contagem à vista.
 */
export type RespostaDoHistorico = { hoje: string; dias: Record<string, DiaDoAds>; nomes: Record<string, string>; alteracoes: AdsAlteracao[]; faltam: number };
export type EstadoDoHistorico = { h: RespostaDoHistorico | null; faltam: number; lendo: boolean; erro: string };

const loja = criarLoja<EstadoDoHistorico>({ h: null, faltam: 0, lendo: false, erro: "" });
export const useHistorico = loja.useLoja;
let emCurso: Promise<void> | null = null;
/** O primeiro uso lê meses de uma vez; no dia a dia é um pedaço só. */
const MAXIMO_DE_PEDACOS = 40;

async function pedir<T>(opcoes: RequestInit = {}): Promise<T> {
  const r = await authedFetch("/api/robo/historico", { cache: "no-store", ...opcoes }), j = (await r.json().catch(() => null)) as (T & { details?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.details ?? "Não consegui ler o histórico agora. Tente de novo em um minuto.");
  return j;
}

export function lerHistorico(): Promise<void> {
  if (emCurso) return emCurso;
  loja.mudar({ lendo: true, erro: "" });
  emCurso = (async () => {
    try {
      let h = await pedir<RespostaDoHistorico>();
      loja.mudar({ h, faltam: h.faltam });
      let leu = false;
      for (let i = 0; i < MAXIMO_DE_PEDACOS && loja.agora().faltam > 0; i++) {
        const r = await pedir<{ lidos: number; faltam: number }>({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ de: "2026-09-01" }) });
        loja.mudar({ faltam: r.faltam });
        // Nada andou: o Mercado Livre está recusando. Insistir só gastaria chamada.
        if (!r.lidos) break;
        leu = true;
      }
      if (leu) { h = await pedir<RespostaDoHistorico>(); loja.mudar({ h, faltam: h.faltam }); }
    } catch (e) {
      loja.mudar({ erro: e instanceof Error ? e.message : "Sem internet agora. Tente de novo." });
    } finally { loja.mudar({ lendo: false }); emCurso = null; }
  })();
  return emCurso;
}
