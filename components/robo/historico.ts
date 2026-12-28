"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import type { ResumoDoHistorico } from "@/lib/domain/robo/historico";
import type { HistoricoDoRobo } from "@/lib/robo/historico";
import { criarLoja } from "./loja";

/**
 * O que as mudanças de campanha ensinaram, uma leitura só para a tela toda. O resultado
 * guardado aparece na hora; os dias que faltam são lidos no Mercado Livre atrás disso.
 */
export type EstadoDoHistorico = { h: ResumoDoHistorico | null; antigas: number; faltam: number; lidoEm: number; lendo: boolean; erro: string };

const VALIDADE = 30 * 60_000;
const loja = criarLoja<EstadoDoHistorico>({ h: null, antigas: 0, faltam: 0, lidoEm: 0, lendo: false, erro: "" });
export const useHistorico = loja.useLoja, historicoAgora = loja.agora, aoMudarHistorico = loja.assinar;
let emCurso: Promise<void> | null = null;
/** O primeiro uso lê meses de uma vez; no dia a dia é um pedaço só. */
const MAXIMO_DE_PEDACOS = 40;

async function pedir<T>(corpo?: object): Promise<T> {
  const r = await authedFetch("/api/robo/historico", { cache: "no-store", ...(corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {}) }), j = (await r.json().catch(() => null)) as (T & { details?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.details ?? "Não consegui ler o histórico agora. Tente de novo em um minuto.");
  return j;
}
const guardar = (r: Partial<HistoricoDoRobo>) => loja.mudar({ faltam: r.faltam ?? 0, ...(r.h !== undefined ? { h: r.h, antigas: r.antigas ?? 0, lidoEm: Date.now() } : {}) });

/** Volta assim que o resultado guardado chega; o que falta continua sendo lido. */
export function lerHistorico(forcar = false): Promise<void> {
  if (emCurso) return emCurso;
  if (!forcar && Date.now() - loja.agora().lidoEm < VALIDADE) return Promise.resolve();
  loja.mudar({ lendo: true, erro: "" });
  const falhou = (e: unknown) => loja.mudar({ erro: e instanceof TypeError || !(e instanceof Error) ? "Sem internet agora. Tente de novo." : e.message });
  const primeiro = pedir<HistoricoDoRobo>().then(guardar, falhou);
  emCurso = primeiro;
  void primeiro.then(async () => {
    try {
      for (let i = 0; i < MAXIMO_DE_PEDACOS && loja.agora().faltam > 0; i++) {
        const r = await pedir<Partial<HistoricoDoRobo> & { lidos: number }>({});
        guardar(r);
        // Nada andou: o Mercado Livre está recusando. Insistir só gastaria chamada.
        if (!r.lidos) break;
      }
    } catch (e) { falhou(e); } finally { loja.mudar({ lendo: false }); emCurso = null; }
  });
  return primeiro;
}

/** Guarda as mudanças de antes do Dash. Devolve o que deu errado, ou vazio. */
export async function trazerAntigas(texto: string): Promise<string> {
  try { guardar(await pedir<HistoricoDoRobo>({ mudancas: texto })); return ""; } catch (e) { return e instanceof Error ? e.message : "Não deu certo agora."; }
}
