"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import { analisarAds, momentoDe } from "@/lib/domain/robo/regras-ads";
import type { LeituraPronta } from "@/lib/domain/robo/responder";
import { comRecados, type Saber } from "@/lib/domain/robo/saber";
import type { AdsDoRobo } from "@/lib/robo/ads";
import { criarLoja } from "./loja";
import { aoMudarSaber, lerSaber, saberAgora } from "./saber";

/**
 * A leitura dos 5 dias, uma só para a tela toda: o aviso da aba Ads e o robô mostram o
 * mesmo número, e abrir o robô depois do aviso não lê o Mercado Livre de novo.
 */
export type EstadoDaLeitura = { ads: AdsDoRobo | null; pronta: LeituraPronta | null; lendo: boolean; erro: string };

/** Mais velha que isto, lê de novo quando alguém precisa dela. */
const VALIDADE = 10 * 60_000;
const VAZIO: EstadoDaLeitura = { ads: null, pronta: null, lendo: false, erro: "" };
const loja = criarLoja(VAZIO);
export const useLeituraDoAds = loja.useLoja;
let emCurso: Promise<LeituraPronta | null> | null = null;

export function prontaDe(ads: AdsDoRobo, saber: readonly Saber[]): LeituraPronta {
  const campanhas = comRecados(ads.campanhas, saber, ads.hoje);
  return { campanhas, analise: analisarAds(campanhas, momentoDe(ads.hoje, ads.hora, ads.regras), ads.regras), regras: ads.regras, hoje: ads.hoje, de: ads.de, ate: ads.ate };
}

// Recado novo do dono vale na hora, sem ler o Mercado Livre de novo.
let saberUsado: readonly Saber[] = [];
aoMudarSaber(() => {
  const { ads } = loja.agora(), { saber } = saberAgora();
  if (ads && saber !== saberUsado) { saberUsado = saber; loja.mudar({ pronta: prontaDe(ads, saber) }); }
});

/** Lê (ou devolve a leitura que ainda vale). `null` = não deu, e o motivo fica em `erro`. */
export function lerAds(forcar = false): Promise<LeituraPronta | null> {
  if (emCurso) return emCurso;
  const antes = loja.agora();
  if (!forcar && antes.ads && Date.now() - antes.ads.lidoEm < VALIDADE) return Promise.resolve(antes.pronta);
  loja.mudar({ lendo: true, erro: "" });
  emCurso = (async () => {
    try {
      // Os recados junto: a lista já sai com "não mexa" onde ele pediu.
      const [r] = await Promise.all([authedFetch(`/api/robo/ads${forcar ? "?forcar=1" : ""}`, { cache: "no-store" }), lerSaber(forcar)]);
      const j = (await r.json().catch(() => null)) as { ads?: AdsDoRobo; details?: string } | null;
      if (!r.ok || !j?.ads) { loja.mudar({ lendo: false, erro: j?.details ?? "Não consegui ler o Ads agora. Tente de novo em um minuto." }); return null; }
      saberUsado = saberAgora().saber;
      const pronta = prontaDe(j.ads, saberUsado);
      loja.mudar({ ads: j.ads, pronta, lendo: false });
      return pronta;
    } catch {
      loja.mudar({ lendo: false, erro: "Sem internet agora. Tente de novo." });
      return null;
    } finally { emCurso = null; }
  })();
  return emCurso;
}

/** Abre o robô de qualquer lugar da tela, na conversa ou nas dúvidas. */
export type AbaDoRobo = "conversa" | "saber" | "duvidas";
const ABRIR = "robo:abrir";
export const abrirRobo = (aba: AbaDoRobo = "conversa") => window.dispatchEvent(new CustomEvent(ABRIR, { detail: aba }));
export function aoPedirORobo(f: (aba: AbaDoRobo) => void): () => void {
  const ouvir = (e: Event) => f((e as CustomEvent<AbaDoRobo>).detail ?? "conversa");
  window.addEventListener(ABRIR, ouvir);
  return () => window.removeEventListener(ABRIR, ouvir);
}
