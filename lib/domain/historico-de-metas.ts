/**
 * O histórico de metas: cada mês com meta, o que foi vendido e se bateu.
 *
 * Refeito em 27/12/2026 (o dono: "está ridícula a visualização"). A lista antiga vinha
 * do mês mais distante pro mais antigo: com 2027 inteiro planejado, abria em doze meses
 * zerados, e os meses com venda ficavam no fim. Aqui o mês sabe se já aconteceu, e a
 * tela mostra um ano por vez em ordem de calendário.
 *
 * Puro: a tela é components/metas/HistoricoDeMetas.tsx.
 */
import { META_MARGEM_LIQUIDA_PADRAO } from "./meta-de-margem";
import type { GoalEntry } from "./types";

/** O resultado do mês. `null` = a consulta falhou; ausente = ainda carregando. */
export type ResultadoDoMes = { faturamento: number; lucro: number | null; margem: number | null };
export type Situacao = "futuro" | "carregando" | "sem_dado" | "andamento" | "bateu" | "abaixo";

export type MesDeMeta = {
  mes: string;
  id: string;
  /** Meta 1, 2 e 3, só as que existem, em ordem. */
  metas: number[];
  metaLucro: number | null;
  metaMargem: number;
  resultado: ResultadoDoMes | null;
  situacao: Situacao;
  /** Quantas metas foram batidas (0 a 3). */
  batidas: number;
  /** Realizado ÷ Meta 1. */
  pct: number | null;
  /** Realizado − Meta 1. */
  diferenca: number | null;
  /** Onde o mês em andamento fecha se mantiver o ritmo. */
  projecao: number | null;
  margemNaMeta: boolean | null;
};

export type Hoje = { mes: string; dia: number; diasNoMes: number };

export function montarHistorico(entradas: readonly GoalEntry[], resultados: Readonly<Record<string, ResultadoDoMes | null | undefined>>, hoje: Hoje): MesDeMeta[] {
  // Duas metas no mesmo mês: vale a primeira, que é a mais recente (a lista vem assim).
  const porMes = new Map<string, GoalEntry>();
  for (const e of entradas) if (!porMes.has(e.mes)) porMes.set(e.mes, e);
  return [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map((e) => {
    const metas = [e.meta1, e.meta2, e.meta3].filter((v): v is number => typeof v === "number" && v > 0);
    const futuro = e.mes > hoje.mes, lido = futuro ? null : resultados[e.mes];
    const r = lido ?? null, meta1 = metas[0] ?? 0, emAndamento = e.mes === hoje.mes;
    const batidas = r ? metas.filter((m) => r.faturamento >= m).length : 0;
    const situacao: Situacao = futuro ? "futuro" : lido === undefined ? "carregando" : !r ? "sem_dado"
      : batidas > 0 ? "bateu" : emAndamento ? "andamento" : "abaixo";
    const metaMargem = e.metaMargem ?? META_MARGEM_LIQUIDA_PADRAO;
    return {
      mes: e.mes, id: e.id, metas, metaLucro: e.metaLucro ?? null, metaMargem, resultado: r, situacao, batidas,
      pct: r && meta1 > 0 ? (r.faturamento / meta1) * 100 : null,
      diferenca: r && meta1 > 0 ? r.faturamento - meta1 : null,
      projecao: r && emAndamento && hoje.dia > 0 && hoje.dia < hoje.diasNoMes ? (r.faturamento / hoje.dia) * hoje.diasNoMes : null,
      margemNaMeta: r?.margem == null ? null : r.margem >= metaMargem,
    };
  });
}

export const anosDoHistorico = (meses: readonly MesDeMeta[]): string[] => [...new Set(meses.map((m) => m.mes.slice(0, 4)))].sort();

/** Os meses que vale consultar: os que já começaram. Mês futuro não tem venda pra ler. */
export const mesesParaBuscar = (entradas: readonly Pick<GoalEntry, "mes">[], mesAtual: string): string[] =>
  [...new Set(entradas.map((e) => e.mes))].filter((m) => m <= mesAtual).sort().reverse();

export type ResumoDoAno = {
  /** Meses que já terminaram, com resultado. */
  fechados: number; bateram: number;
  /** Vendido e planejado (Meta 1) nos mesmos meses: os fechados e o atual. */
  realizado: number; planejado: number;
  melhor: { mes: string; pct: number } | null;
  margemMedida: number; margemNaMeta: number;
  /** A soma do ano inteiro na primeira meta e na mais alta de cada mês. */
  planoDoAno: number; planoMaximo: number;
};

export function resumirAno(meses: readonly MesDeMeta[], mesAtual: string): ResumoDoAno {
  const soma = (l: readonly MesDeMeta[], f: (m: MesDeMeta) => number) => l.reduce((s, m) => s + f(m), 0);
  const comResultado = meses.filter((m) => m.resultado && m.pct != null), fechados = comResultado.filter((m) => m.mes < mesAtual);
  const melhor = comResultado.reduce<MesDeMeta | null>((a, m) => (!a || m.pct! > a.pct! ? m : a), null);
  const comMargem = fechados.filter((m) => m.margemNaMeta != null);
  return {
    fechados: fechados.length, bateram: fechados.filter((m) => m.batidas > 0).length,
    realizado: soma(comResultado, (m) => m.resultado!.faturamento), planejado: soma(comResultado, (m) => m.metas[0]),
    melhor: melhor ? { mes: melhor.mes, pct: melhor.pct! } : null,
    margemMedida: comMargem.length, margemNaMeta: comMargem.filter((m) => m.margemNaMeta).length,
    planoDoAno: soma(meses, (m) => m.metas[0] ?? 0), planoMaximo: soma(meses, (m) => m.metas.at(-1) ?? 0),
  };
}

/** Eixo com números redondos: o topo e as linhas de grade (de 0 ao topo). */
export function eixoRedondo(maximo: number, linhas = 5): { topo: number; marcas: number[] } {
  if (!(maximo > 0)) return { topo: 1, marcas: [0] };
  const bruto = maximo / linhas, base = 10 ** Math.floor(Math.log10(bruto));
  const passo = ([1, 2, 2.5, 5, 10].find((n) => n * base >= bruto) ?? 10) * base;
  const n = Math.ceil(maximo / passo);
  return { topo: n * passo, marcas: Array.from({ length: n + 1 }, (_, i) => i * passo) };
}

export const maiorValor = (meses: readonly MesDeMeta[]): number =>
  Math.max(0, ...meses.flatMap((m) => [...m.metas, m.resultado?.faturamento ?? 0, m.projecao ?? 0]));

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const mesCurto = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1] ?? mes;
/** "R$ 40 mil", "R$ 2,4 mi": pro eixo, onde o número inteiro não cabe. */
export function reaisCurto(v: number): string {
  const f = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return v >= 1e6 ? `R$ ${f(v / 1e6)} mi` : v >= 1e3 ? `R$ ${f(v / 1e3)} mil` : `R$ ${f(v)}`;
}

/** A frase do mês, a mesma no balão, na tabela e pro leitor de tela. */
export function fraseDaSituacao(m: MesDeMeta): string {
  if (m.situacao === "futuro") return "Ainda não começou";
  if (m.situacao === "carregando") return "Carregando";
  if (m.situacao === "sem_dado") return "Não carregou";
  if (m.situacao === "andamento") return "Em andamento";
  if (m.situacao === "abaixo") return "Não bateu";
  return m.metas.length > 1 ? `Bateu a Meta ${m.batidas}` : "Bateu a meta";
}
