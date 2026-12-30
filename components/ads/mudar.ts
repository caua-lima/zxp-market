"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import { chaveDa, type MotivoDaMudanca, type MudancaDeAds, type ResultadoDaMudanca } from "@/lib/domain/ads-mudar";
import { lerAds, lerCampanhas, leituraAgora } from "@/components/robo/leitura";
import { criarLoja } from "@/components/robo/loja";

/**
 * Mudar o Ads direto no Mercado Livre, de qualquer tela: uma janela só, aberta pelo robô,
 * pela lista de campanhas e pelo histórico. Quem confere e grava é /api/robo/ads/mudar.
 */
export type Sugerida = MudancaDeAds & { porque?: string; avisos?: readonly string[] };
export type CampanhaNaMao = { id: string; nome: string; roas: number; verba: number };
export type JanelaAberta = { tipo: "lista"; mudancas: Sugerida[]; motivo: MotivoDaMudanca } | { tipo: "mao"; campanha: CampanhaNaMao };

const loja = criarLoja<{ janela: JanelaAberta | null; /** Já aplicadas nesta tela, até a leitura nova chegar. */ feitas: ReadonlySet<string> }>({ janela: null, feitas: new Set() });
export const useMudar = loja.useLoja;
export const abrirMudancas = (mudancas: Sugerida[], motivo: MotivoDaMudanca = "robo") => { if (mudancas.length) loja.mudar({ janela: { tipo: "lista", mudancas, motivo } }); };
export const abrirNaMao = (campanha: CampanhaNaMao) => loja.mudar({ janela: { tipo: "mao", campanha } });
export const fecharMudancas = () => loja.mudar({ janela: null });
export const marca = (m: MudancaDeAds) => `${chaveDa(m)}|${m.para}`;

/** A aba Ads relê quando ouve isto. */
const MUDOU = "ads:mudou";
export function aoMudarOAds(f: () => void): () => void {
  window.addEventListener(MUDOU, f);
  return () => window.removeEventListener(MUDOU, f);
}

async function reler() {
  // Uma leitura que já estava em curso saiu antes da mudança: espera ela e lê de novo.
  if (leituraAgora().ads || leituraAgora().lendo) { await lerCampanhas(); await lerAds(true); }
  loja.mudar({ feitas: new Set() });
}

export type Aplicada = { ok: true; resultados: ResultadoDaMudanca[]; aviso?: string } | { ok: false; texto: string };
export async function aplicar(mudancas: readonly MudancaDeAds[], motivo: MotivoDaMudanca, confirmacoes: { certeza?: boolean; falei?: boolean }): Promise<Aplicada> {
  const limpas = mudancas.map(({ id, nome, campo, de, para }) => ({ id, nome, campo, de, para }));
  const r = await authedFetch("/api/robo/ads/mudar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mudancas: limpas, motivo, ...confirmacoes }) }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { resultados?: ResultadoDaMudanca[]; aviso?: string; details?: string } | null;
  if (!r || !j) { window.dispatchEvent(new Event(MUDOU)); return { ok: false, texto: "A resposta não chegou. A mudança pode ter ido: confira o valor na lista antes de tentar de novo." }; }
  if (!r.ok || !j.resultados) return { ok: false, texto: j.details ?? "Não deu certo agora. Tente de novo." };
  const { resultados, aviso } = j;
  loja.mudar({ feitas: new Set([...loja.agora().feitas, ...resultados.filter((x) => x.situacao === "feito" || x.situacao === "ja_estava").map(marca)]) });
  // Recusada porque alguém já mexeu também pede leitura nova: a tela está velha.
  if (resultados.some((x) => x.situacao !== "nao_tentou") && !aviso) { window.dispatchEvent(new Event(MUDOU)); void reler(); }
  return { ok: true, resultados, aviso };
}
