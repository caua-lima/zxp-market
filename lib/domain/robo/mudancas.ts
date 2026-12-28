/**
 * AS MUDANÇAS DE CAMPANHA, limpas e em ordem: só ROAS objetivo e verba, com o antes e o
 * depois conhecidos. É a matéria-prima do histórico (historico.ts).
 *
 * O Dash registra sozinho desde 23/12/2026 (lib/ml/ads-alteracoes-auto.ts). As de antes
 * vieram do "Histórico de alterações" que o Mercado Livre mostra dentro de cada campanha
 * (90 dias, sem API): coladas uma vez, uma por linha.
 *
 * Puro.
 */
import { normalizar } from "../busca-texto";
import { hojeNaOperacao } from "../periodos";
import type { AdsAlteracao } from "../types";

export type CampoDaMudanca = "roas" | "verba";
export type Mudanca = { id: string; campanha: string; nome: string; /** Momento da última, em ms. */ em: number; dia: string; campo: CampoDaMudanca; de: number; para: number };

const CAMPO: Partial<Record<NonNullable<AdsAlteracao["tipo"]>, CampoDaMudanca>> = { roas_alvo: "roas", orcamento: "verba" };
/** "17,4x" → 17,4 · "R$ 1.250/dia" → 1250. */
export const numeroBR = (t: string | undefined): number => Number((t ?? "").replace(/[^\d,]/g, "").replace(",", ".")) || 0;

/** A mesma mudança chega de dois lugares: o ML mostra só hora e minuto, o Dash guarda o segundo. */
const MESMO_MOMENTO = 10 * 60_000;

/** O "início" que o Dash gravou sem saber o valor de antes, quando o histórico do ML já conta essa mudança inteira. */
export function jaContada(e: Pick<AdsAlteracao, "id" | "campaignId" | "createdAt">, todas: readonly Pick<AdsAlteracao, "id" | "campaignId" | "createdAt" | "origem">[]): boolean {
  return e.id.endsWith("_inicio") && todas.some((x) => x.origem === "historico_ml" && x.campaignId === e.campaignId && Math.abs(x.createdAt - e.createdAt) < MESMO_MOMENTO);
}

/**
 * Uma mudança por campanha, campo e dia, da mais antiga para a mais nova. Duas no mesmo dia
 * (subiu, corrigiu) viram uma, do primeiro valor ao último: não há como medir cada metade.
 */
export function mudancasDe(alteracoes: readonly AdsAlteracao[]): Mudanca[] {
  const porDia = new Map<string, Mudanca>();
  for (const e of [...alteracoes].sort((a, b) => a.createdAt - b.createdAt)) {
    const campo = e.tipo && CAMPO[e.tipo], de = numeroBR(e.valorAnterior), para = numeroBR(e.valorNovo);
    if (!campo || de <= 0 || para <= 0) continue;
    const dia = hojeNaOperacao(e.createdAt), chave = `${e.campaignId}|${campo}|${dia}`, antes = porDia.get(chave);
    porDia.set(chave, { id: e.id, campanha: String(e.campaignId), nome: e.campaignName, em: e.createdAt, dia, campo, de: antes?.de ?? de, para });
  }
  return [...porDia.values()].filter((m) => m.de !== m.para).sort((a, b) => a.em - b.em);
}

// ── As de antes do Dash ────────────────────────────────────────────────────

export type MudancaColada = { campanha: string; nome: string; em: number; campo: CampoDaMudanca; de: number; para: number };
/** "23/12/2026 17:17 · Nome da campanha · verba · 30 → 20" */
const LINHA = /^\s*(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})\s*·\s*(.+?)\s*·\s*(ROAS|verba)\s*·\s*(\d+(?:,\d+)?)\s*(?:→|->|para)\s*(\d+(?:,\d+)?)\s*$/i;

export function lerColadas(texto: string, campanhas: Readonly<Record<string, string>>): { mudancas: MudancaColada[]; naoEntendi: string[] } {
  const porNome = new Map(Object.entries(campanhas).map(([id, nome]) => [normalizar(nome), { id, nome }]));
  const mudancas: MudancaColada[] = [], naoEntendi: string[] = [];
  for (const linha of texto.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const m = linha.match(LINHA), c = m && porNome.get(normalizar(m[6])), em = m ? Date.parse(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-03:00`) : NaN;
    const de = numeroBR(m?.[8]), para = numeroBR(m?.[9]);
    if (!m || !c || !Number.isFinite(em) || de <= 0 || para <= 0) { naoEntendi.push(linha); continue; }
    mudancas.push({ campanha: c.id, nome: c.nome, em, campo: m[7].toLowerCase() === "roas" ? "roas" : "verba", de, para });
  }
  return { mudancas, naoEntendi };
}

const roas = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}x`, verba = (v: number) => `R$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}/dia`;

const PREFIXO = "adsml_";
/** Uma mudança de antes do Dash no formato da lista de alterações. */
export function comoRegistro(m: Omit<Mudanca, "dia">, iguais: readonly Pick<AdsAlteracao, "campaignId" | "productId" | "productName">[]): AdsAlteracao {
  const fala = m.campo === "roas" ? roas : verba, irma = iguais.find((e) => e.campaignId === m.campanha && e.productId);
  return {
    id: m.id, campaignId: m.campanha, campaignName: m.nome, productId: irma?.productId ?? "", productName: irma?.productName ?? m.nome,
    tipo: m.campo === "roas" ? "roas_alvo" : "orcamento", valorAnterior: fala(m.de), valorNovo: fala(m.para),
    nota: "", origem: "historico_ml", createdBy: "automatico", createdByName: "Histórico do Mercado Livre", createdAt: m.em,
  };
}

/** As coladas que o Dash ainda não tinha registrado. */
export const registrosDasColadas = (coladas: readonly Omit<Mudanca, "id" | "dia">[], existentes: readonly AdsAlteracao[]): AdsAlteracao[] =>
  coladas.filter((m) => !existentes.some((e) => e.campaignId === m.campanha && e.tipo && CAMPO[e.tipo] === m.campo && numeroBR(e.valorNovo) === m.para && Math.abs(e.createdAt - m.em) < MESMO_MOMENTO))
    .map((m) => comoRegistro({ ...m, id: `${PREFIXO}${m.campanha}_${m.em}_${m.campo}` }, existentes));

/** A lista de alterações da tela com as de antes do Dash no lugar, da mais nova para a mais antiga. */
export function comAsAntigas(registros: readonly AdsAlteracao[], mudancas: readonly Mudanca[]): AdsAlteracao[] {
  const antigas = mudancas.filter((m) => m.id.startsWith(PREFIXO)).map((m) => comoRegistro(m, registros));
  return antigas.length ? [...registros.filter((e) => !jaContada(e, antigas)), ...antigas].sort((a, b) => b.createdAt - a.createdAt) : [...registros];
}
