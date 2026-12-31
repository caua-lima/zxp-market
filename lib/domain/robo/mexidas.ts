/**
 * A última vez que o ROAS e a verba de uma campanha mudaram, tirada do histórico que o
 * Dash grava sozinho (lib/ml/ads-alteracoes-auto.ts).
 *
 * É daqui que sai o "espera 5 dias". Mudar a verba não segura o ROAS (regra do dono), por
 * isso as duas datas andam separadas. Trocar a estratégia, reativar a campanha ou a
 * campanha ser nova zera a contagem do ROAS: os números de antes não valem mais.
 */
import { ehToqueDaMadrugada } from "../ads-aprendizado";
import { hojeNaOperacao } from "../periodos";
import type { AdsAlteracao } from "../types";
import type { Mexida } from "./regras-ads";

/** "17,4x" e "R$ 1.030/dia" → número. */
export function lerValor(texto: string | undefined): number | null {
  const t = texto?.match(/\d[\d.]*(?:,\d+)?/)?.[0];
  return t ? Number(t.replace(/\./g, "").replace(",", ".")) : null;
}

/** A hora de Brasília com fração: 9h30 → 9,5. */
export function horaNaOperacao(ms: number): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms).split(":").map(Number);
  return h + m / 60;
}

const zeraOroas = (e: AdsAlteracao) => e.tipo === "roas_alvo"
  || (e.tipo === "status" && /^ativa\b/i.test(e.valorNovo ?? ""))
  || (e.origem === "automatico" && /_(inicio|estrategia)$/.test(e.id));

export function ultimasMexidas(historico: readonly AdsAlteracao[], campaignId: string): { roas: Mexida | null; verba: Mexida | null } {
  let roas: AdsAlteracao | null = null, verba: AdsAlteracao | null = null;
  for (const e of historico) {
    if (String(e.campaignId) !== campaignId || ehToqueDaMadrugada(e)) continue;
    if (zeraOroas(e) && e.createdAt > (roas?.createdAt ?? 0)) roas = e;
    if (e.tipo === "orcamento" && e.createdAt > (verba?.createdAt ?? 0)) verba = e;
  }
  const mexida = (e: AdsAlteracao | null, comValor: boolean): Mexida | null => e && {
    dia: hojeNaOperacao(e.createdAt), hora: horaNaOperacao(e.createdAt), de: comValor ? lerValor(e.valorAnterior) : null, para: comValor ? lerValor(e.valorNovo) : null,
  };
  return { roas: mexida(roas, roas?.tipo === "roas_alvo"), verba: mexida(verba, true) };
}
