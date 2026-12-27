"use client";

import { useSyncExternalStore } from "react";
import { authedFetch } from "@/lib/api/authed-fetch";
import { analisarAds, momentoDe } from "@/lib/domain/robo/regras-ads";
import type { LeituraPronta } from "@/lib/domain/robo/responder";
import type { AdsDoRobo } from "@/lib/robo/ads";

/**
 * A leitura dos 5 dias, uma só para a tela toda: o aviso da aba Ads e o robô mostram o
 * mesmo número, e abrir o robô depois do aviso não lê o Mercado Livre de novo.
 */
export type EstadoDaLeitura = { ads: AdsDoRobo | null; pronta: LeituraPronta | null; lendo: boolean; erro: string };

/** Mais velha que isto, lê de novo quando alguém precisa dela. */
const VALIDADE = 10 * 60_000;
const VAZIO: EstadoDaLeitura = { ads: null, pronta: null, lendo: false, erro: "" };
let estado = VAZIO, emCurso: Promise<LeituraPronta | null> | null = null;
const ouvintes = new Set<() => void>();
const mudar = (x: Partial<EstadoDaLeitura>) => { estado = { ...estado, ...x }; ouvintes.forEach((f) => f()); };
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

export const useLeituraDoAds = () => useSyncExternalStore(assinar, () => estado, () => VAZIO);

export function prontaDe(ads: AdsDoRobo): LeituraPronta {
  return { campanhas: ads.campanhas, analise: analisarAds(ads.campanhas, momentoDe(ads.hoje, ads.hora, ads.regras), ads.regras), regras: ads.regras, hoje: ads.hoje, de: ads.de, ate: ads.ate };
}

/** Lê (ou devolve a leitura que ainda vale). `null` = não deu, e o motivo fica em `erro`. */
export function lerAds(forcar = false): Promise<LeituraPronta | null> {
  if (emCurso) return emCurso;
  if (!forcar && estado.ads && Date.now() - estado.ads.lidoEm < VALIDADE) return Promise.resolve(estado.pronta);
  mudar({ lendo: true, erro: "" });
  emCurso = (async () => {
    try {
      const r = await authedFetch(`/api/robo/ads${forcar ? "?forcar=1" : ""}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as { ads?: AdsDoRobo; details?: string } | null;
      if (!r.ok || !j?.ads) { mudar({ lendo: false, erro: j?.details ?? "Não consegui ler o Ads agora. Tente de novo em um minuto." }); return null; }
      const pronta = prontaDe(j.ads);
      mudar({ ads: j.ads, pronta, lendo: false });
      return pronta;
    } catch {
      mudar({ lendo: false, erro: "Sem internet agora. Tente de novo." });
      return null;
    } finally { emCurso = null; }
  })();
  return emCurso;
}

/** Abre o robô de qualquer lugar da tela. */
const ABRIR = "robo:abrir";
export const abrirRobo = () => window.dispatchEvent(new CustomEvent(ABRIR));
export function aoPedirORobo(f: () => void): () => void {
  window.addEventListener(ABRIR, f);
  return () => window.removeEventListener(ABRIR, f);
}
