/**
 * O que o dono ensina ao robô, e as perguntas que esperam por ele. Puro: quem guarda é
 * lib/robo/saber.ts.
 *
 * O robô só responde o que tem regra. O resto ele diz que não sabe, manda para o dono, e a
 * resposta vale de um destes jeitos:
 *
 *   sempre    → vira conhecimento: a mesma pergunta, de qualquer pessoa, já sai respondida;
 *   campanha  → aparece na ficha daquela campanha até um dia. Com `segurar`, ninguém mexe
 *               nela até lá, e isso vale mais que qualquer regra;
 *   so_esta   → responde quem perguntou e não ensina nada.
 */
import { normalizar } from "../busca-texto";
import { diaCurto, type CampanhaDoRobo } from "./regras-ads";

export type CampanhaCitada = { id: string; nome: string };
export type Saber = {
  id: string;
  /** Como a pergunta costuma vir. */
  pergunta: string;
  resposta: string;
  por: string;
  em: number;
  /** Só desta campanha. */
  campanha?: CampanhaCitada;
  /** Último dia em que vale ("2026-03-20"). Sem isto, vale até ele tirar. */
  ate?: string;
  /** Ninguém mexe na campanha enquanto valer. */
  segurar?: boolean;
};
export type Duvida = {
  id: string;
  pergunta: string;
  de: { email: string; nome: string };
  em: number;
  /** A aba em que a pessoa estava. */
  aba: string;
  campanha?: CampanhaCitada;
  /** O que o robô tinha dito, para o dono ver os mesmos números. */
  oQueEuDisse?: string;
  situacao: "aberta" | "respondida" | "descartada";
  resposta?: string;
  respondidaEm?: number;
};
export type QuantoVale = "sempre" | "campanha" | "so_esta";

export const MAX_PERGUNTA = 400, MAX_RESPOSTA = 2000, MAX_SABER = 300;
/** Dúvidas fechadas que ficam no histórico. */
const FECHADAS = 60;
/** Pergunta sobre um momento: a resposta de hoje não serve amanhã. */
const DE_AGORA = /\b(hoje|agora|ontem|amanha|semana|ainda|ja|neste|nesta|deste|desta|domingo|segunda|terca|quarta|quinta|sexta|sabado)\b/;
/** Quanto a resposta vale, se o dono não mudar. */
export const valePadrao = (d: Pick<Duvida, "pergunta" | "campanha">): QuantoVale => (d.campanha ? "campanha" : DE_AGORA.test(normalizar(d.pergunta)) ? "so_esta" : "sempre");
/** Dias que um recado de campanha vale, quando ele não diz outro: o mesmo da análise. */
export const DIAS_DO_RECADO = 5;

/** Texto de uma pessoa: sem espaço sobrando, com linhas em branco no máximo duplas, e curto. */
export function limparTexto(v: unknown, maximo: number): string {
  return typeof v === "string" ? v.replace(/\r/g, "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, maximo).trim() : "";
}
export function lerCampanhaCitada(v: unknown): CampanhaCitada | undefined {
  const c = v as Partial<CampanhaCitada> | null, id = String(c?.id ?? "").trim(), nome = limparTexto(c?.nome, 120);
  return c && typeof c === "object" && /^[A-Za-z0-9_-]{1,64}$/.test(id) && nome ? { id, nome } : undefined;
}
export const ehDia = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** "27/12", no fuso da loja. */
export const diaDe = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
export const aindaVale = (s: Pick<Saber, "ate">, hoje: string) => !s.ate || s.ate >= hoje;
/** O que responde pergunta de qualquer um. O de campanha só aparece na ficha dela. */
export const conhecimento = (saber: readonly Saber[], hoje: string) => saber.filter((s) => !s.campanha && aindaVale(s, hoje));
export const deCampanha = (saber: readonly Saber[], hoje: string) => saber.filter((s) => s.campanha && aindaVale(s, hoje));

/** Põe na ficha de cada campanha o que o dono disse dela. O recado que segura mais recente é o que manda. */
export function comRecados(campanhas: readonly CampanhaDoRobo[], saber: readonly Saber[], hoje: string): CampanhaDoRobo[] {
  const valem = deCampanha(saber, hoje).sort((a, b) => b.em - a.em);
  if (!valem.length) return [...campanhas];
  return campanhas.map((c) => {
    const dela = valem.filter((s) => s.campanha!.id === c.id), segura = dela.find((s) => s.segurar);
    return {
      ...c, ...(segura ? { recado: { texto: segura.resposta, ate: segura.ate ?? null } } : {}),
      ...(dela.length > (segura ? 1 : 0) ? { notas: dela.filter((s) => s !== segura).map((s) => `O Cauã disse${s.ate ? ` (vale até ${diaCurto(s.ate)})` : ""}: ${s.resposta}`) } : {}),
    };
  });
}

/** Abertas primeiro, da mais antiga (espera há mais tempo); depois as fechadas, da mais nova. */
export function emOrdem(duvidas: readonly Duvida[]): Duvida[] {
  const abertas = duvidas.filter((d) => d.situacao === "aberta").sort((a, b) => a.em - b.em), fechadas = duvidas.filter((d) => d.situacao !== "aberta").sort((a, b) => (b.respondidaEm ?? b.em) - (a.respondidaEm ?? a.em));
  return [...abertas, ...fechadas];
}
/** O histórico não cresce para sempre. Pergunta sem resposta nunca é descartada por aqui. */
export const enxugar = (duvidas: readonly Duvida[]): Duvida[] => { const o = emOrdem(duvidas), n = o.filter((d) => d.situacao === "aberta").length; return o.slice(0, n + FECHADAS); };
