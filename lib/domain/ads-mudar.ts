/**
 * MUDAR O ADS PELO DASH (pedido do dono, 30/12/2026): ROAS objetivo e verba do dia, pela
 * sugestão do robô ou na mão, direto no Mercado Livre pela API oficial do Product Ads.
 *
 * Aqui fica o que é regra, sem rede: o que pode ser pedido, o que o ML aceita, quando pedir
 * "tem certeza?" e se a campanha ainda está como a pessoa viu. Quem grava é lib/ml/ads-mudar.ts.
 */
import { verbaBR as reaisBR } from "./robo/regras-ads";
import type { AcaoAds, DecisaoAds } from "./robo/regras-ads";

/**
 * Mostra ou esconde, para todos, os botões que mudam o Ads (Aplicar, Mudar e Desfazer) e o que o
 * robô explica sobre eles. Desligado em 30/12/2026, a pedido do dono: o Mercado Livre responde 401
 * "User does not have permission to write" mesmo com a permissão na conexão. Quando ele liberar,
 * é só trocar para true.
 */
export const MUDAR_ADS_PELO_DASH: boolean = false;

export type CampoDoAds = "roas" | "verba";
export type MudancaDeAds = { id: string; nome: string; campo: CampoDoAds; /** O valor que a pessoa viu na tela. */ de: number; para: number };
/** De onde veio: entra no histórico. */
export type MotivoDaMudanca = "robo" | "mao" | "desfazer";

/** O ML aceita ROAS objetivo de 1x a 35x. */
export const ROAS_MINIMO = 1, ROAS_MAXIMO = 35;
export const VERBA_MINIMA = 1;
/** Trava do Dash, não do ML: um zero a mais não pode virar R$ 3.000 por dia. */
export const VERBA_MAXIMA = 1000;
export const MAX_MUDANCAS = 30;

const casas = (v: number) => Math.round(v * 100) / 100;
/** 16,9 e 16.90000001 são o mesmo valor. */
export const igual = (a: number, b: number) => Math.abs(a - b) < 0.006;

export const valorEmTexto = (campo: CampoDoAds, v: number) => (campo === "roas" ? v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 }) : `${reaisBR(v)} por dia`);
export const NOME_DO_CAMPO: Record<CampoDoAds, string> = { roas: "ROAS objetivo", verba: "Verba" };
export const emTexto = (m: Pick<MudancaDeAds, "campo" | "de" | "para">) => `${NOME_DO_CAMPO[m.campo]}: de ${m.de > 0 ? valorEmTexto(m.campo, m.de) : "nada"} para ${valorEmTexto(m.campo, m.para)}`;
export const chaveDa = (m: Pick<MudancaDeAds, "id" | "campo">) => `${m.id}|${m.campo}`;

/** "17,5", "17.5" e "R$ 1.250,00" → número. Vazio ou estranho = null. */
export function lerNumero(t: string): number | null {
  const s = t.replace(/[R$\sx]/gi, "");
  if (!/^\d{1,3}(\.\d{3})+(,\d+)?$|^\d+([.,]\d+)?$/.test(s)) return null;
  const n = Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Por que este valor não pode ir. null = pode. */
export function recusaDoValor(campo: CampoDoAds, para: number): string | null {
  if (!Number.isFinite(para)) return "Escreva um número.";
  if (campo === "roas") return para < ROAS_MINIMO || para > ROAS_MAXIMO ? `O Mercado Livre só aceita ROAS de ${ROAS_MINIMO} a ${ROAS_MAXIMO}.` : null;
  return para < VERBA_MINIMA ? `A verba mínima é ${reaisBR(VERBA_MINIMA)} por dia.` : para > VERBA_MAXIMA ? `Pelo Dash, a verba vai até ${reaisBR(VERBA_MAXIMA)} por dia. Acima disso, mude no Mercado Livre.` : null;
}

/** Salto fora do costume da loja: quase sempre é erro de digitação. */
export function saltoGrande(m: Pick<MudancaDeAds, "campo" | "de" | "para">): string | null {
  if (m.de <= 0) return null;
  if (m.campo === "roas") return Math.abs(m.para - m.de) > 5 ? `É um salto grande: o ROAS vai de ${valorEmTexto("roas", m.de)} para ${valorEmTexto("roas", m.para)}.` : null;
  return m.para > m.de * 2 ? `É mais que o dobro da verba de hoje, ${reaisBR(m.de)}.` : m.para < m.de / 2 ? `É menos da metade da verba de hoje, ${reaisBR(m.de)}.` : null;
}

/** O que chegou da tela. Um item errado recusa tudo: não se aplica metade de um pedido estranho. */
export function lerMudancas(v: unknown): { mudancas: MudancaDeAds[] } | { erro: string } {
  if (!Array.isArray(v) || !v.length) return { erro: "Não veio nenhuma mudança." };
  if (v.length > MAX_MUDANCAS) return { erro: `São no máximo ${MAX_MUDANCAS} mudanças de uma vez.` };
  const mudancas: MudancaDeAds[] = [], vistas = new Set<string>();
  for (const x of v as Record<string, unknown>[]) {
    const id = String(x?.id ?? ""), campo = x?.campo, de = x?.de, para = x?.para, nome = String(x?.nome ?? "").trim().slice(0, 120);
    if (!/^\d{1,20}$/.test(id) || (campo !== "roas" && campo !== "verba") || typeof de !== "number" || !Number.isFinite(de) || de < 0 || typeof para !== "number") return { erro: "Não entendi uma das mudanças. Atualize a tela." };
    const m: MudancaDeAds = { id, nome: nome || id, campo, de: casas(de), para: casas(para) }, recusa = recusaDoValor(campo, m.para);
    if (recusa) return { erro: `${m.nome}: ${recusa}` };
    if (vistas.has(chaveDa(m))) return { erro: `${m.nome} veio duas vezes.` };
    vistas.add(chaveDa(m));
    mudancas.push(m);
  }
  return { mudancas };
}

export type CampanhaNoMl = { id: string; nome: string; roas: number; verba: number; status: string; atualizadaEm: number };
export const valorDe = (c: Pick<CampanhaNoMl, "roas" | "verba">, campo: CampoDoAds) => c[campo];

/** A campanha ainda está como a pessoa viu? Alguém pode ter mexido no ML nesse meio tempo. */
export function conferir(m: MudancaDeAds, c: CampanhaNoMl | undefined): "aplicar" | "ja_estava" | { recusa: string } {
  if (!c) return { recusa: "Não achei esta campanha no Mercado Livre." };
  if (/deleted|exclu/i.test(c.status)) return { recusa: "Esta campanha foi excluída no Mercado Livre." };
  const agora = valorDe(c, m.campo);
  if (igual(agora, m.para)) return "ja_estava";
  if (!igual(agora, m.de)) return { recusa: `Não mudei: alguém já mexeu nela. Agora está em ${valorEmTexto(m.campo, agora)}.` };
  return "aplicar";
}

export type SituacaoDaMudanca = "feito" | "ja_estava" | "recusado" | "sem_confirmar" | "nao_tentou";
export type ResultadoDaMudanca = MudancaDeAds & { situacao: SituacaoDaMudanca; texto: string };

const CAMPO_DA_ACAO: Partial<Record<AcaoAds, CampoDoAds>> = { subir_roas: "roas", baixar_roas: "roas", subir_verba: "verba", cortar_verba: "verba" };

/** A sugestão do robô, pronta para aplicar. null = não é mudança de ROAS nem de verba, ou não tem o número. */
export function mudancaDaDecisao(d: DecisaoAds): MudancaDeAds | null {
  const campo = CAMPO_DA_ACAO[d.acao];
  if (!campo || d.grupo !== "mexer" || d.de == null || d.para == null || d.de <= 0 || igual(d.de, d.para) || recusaDoValor(campo, d.para)) return null;
  return { id: d.id, nome: d.nome, campo, de: d.de, para: casas(d.para) };
}
