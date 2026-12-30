"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import type { ResumoDoHistorico } from "@/lib/domain/robo/historico";
import { comHistorico } from "@/lib/domain/robo/historico-ficha";
import { analisarAds, momentoDe } from "@/lib/domain/robo/regras-ads";
import type { LeituraPronta } from "@/lib/domain/robo/responder";
import { comRecados, type Saber } from "@/lib/domain/robo/saber";
import type { AdsDoRobo } from "@/lib/robo/ads";
import { aoMudarHistorico, historicoAgora, lerHistorico } from "./historico";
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
export const useLeituraDoAds = loja.useLoja, leituraAgora = loja.agora;
let emCurso: Promise<LeituraPronta | null> | null = null;

export function prontaDe(ads: AdsDoRobo, saber: readonly Saber[], h: ResumoDoHistorico | null): LeituraPronta {
  const campanhas = comRecados(ads.campanhas, saber, ads.hoje);
  return { campanhas, analise: comHistorico(analisarAds(campanhas, momentoDe(ads.hoje, ads.hora, ads.regras), ads.regras), campanhas, h, ads.regras), regras: ads.regras, hoje: ads.hoje, de: ads.de, ate: ads.ate, estoques: ads.estoques };
}

// Recado novo do dono e histórico que acabou de chegar valem na hora, sem ler o Mercado Livre de novo.
let usados: { saber: readonly Saber[]; h: ResumoDoHistorico | null } = { saber: [], h: null };
function refazer() {
  const { ads } = loja.agora(), { saber } = saberAgora(), { h } = historicoAgora();
  if (ads && (saber !== usados.saber || h !== usados.h)) { usados = { saber, h }; loja.mudar({ pronta: prontaDe(ads, saber, h) }); }
}
aoMudarSaber(refazer);
aoMudarHistorico(refazer);

/** As campanhas decididas, com o que o histórico diz de cada uma. Se ele não vier, a lista sai do mesmo jeito. */
export async function lerAds(forcar = false): Promise<LeituraPronta | null> {
  const [pronta] = await Promise.all([lerCampanhas(forcar), lerHistorico()]);
  return pronta && (loja.agora().pronta ?? pronta);
}

/** Lê (ou devolve a leitura que ainda vale). `null` = não deu, e o motivo fica em `erro`. */
export function lerCampanhas(forcar = false): Promise<LeituraPronta | null> {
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
      usados = { saber: saberAgora().saber, h: historicoAgora().h };
      const pronta = prontaDe(j.ads, usados.saber, usados.h);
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
