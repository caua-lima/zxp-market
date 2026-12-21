/**
 * O imposto de verdade do Simples Nacional.
 *
 * ─── POR QUE NÃO BASTA A ALÍQUOTA DO PRODUTO ────────────────────────────
 *
 * O cadastro guarda uma alíquota fixa por produto. No Simples ela não é fixa:
 * sobe com a receita dos 12 meses ANTERIORES (RBT12) do CNPJ inteiro. Quem
 * cresce paga mais por venda sem mudar nada, e a DRE com a alíquota velha
 * mostra um lucro que o DAS leva embora no mês seguinte.
 *
 *   alíquota efetiva = (RBT12 × nominal − parcela a deduzir) ÷ RBT12
 *
 * Puro e autossuficiente (sem `@/`).
 */

export type FaixaSimples = { ate: number; nominal: number; deduzir: number };

/** Comércio (LC 123/2006, Anexo I). */
export const ANEXO_I: readonly FaixaSimples[] = [
  { ate: 180_000, nominal: 0.04, deduzir: 0 },
  { ate: 360_000, nominal: 0.073, deduzir: 5_940 },
  { ate: 720_000, nominal: 0.095, deduzir: 13_860 },
  { ate: 1_800_000, nominal: 0.107, deduzir: 22_500 },
  { ate: 3_600_000, nominal: 0.143, deduzir: 87_300 },
  { ate: 4_800_000, nominal: 0.19, deduzir: 378_000 },
];

/** Serviços (LC 123/2006, Anexo III). */
export const ANEXO_III: readonly FaixaSimples[] = [
  { ate: 180_000, nominal: 0.06, deduzir: 0 },
  { ate: 360_000, nominal: 0.112, deduzir: 9_360 },
  { ate: 720_000, nominal: 0.135, deduzir: 17_640 },
  { ate: 1_800_000, nominal: 0.16, deduzir: 35_640 },
  { ate: 3_600_000, nominal: 0.21, deduzir: 125_640 },
  { ate: 4_800_000, nominal: 0.33, deduzir: 648_000 },
];

/** Fração (0,0557 = 5,57%). Sem receita anterior, vale a primeira faixa. */
export function aliquotaEfetiva(anexo: readonly FaixaSimples[], rbt12: number): number {
  if (!(rbt12 > 0)) return anexo[0].nominal;
  const f = anexo.find((x) => rbt12 <= x.ate) ?? anexo[anexo.length - 1];
  return (rbt12 * f.nominal - f.deduzir) / rbt12;
}

const comp = (ano: number, mes0: number) => {
  const d = new Date(Date.UTC(ano, mes0, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** "2027-01" + 1 → "2027-02". */
export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  return comp(a, m - 1 + n);
}

/** Os 12 meses antes de `mes`, do mais antigo ao mais novo. O próprio mês não entra. */
export const janelaDoRbt12 = (mes: string): string[] => Array.from({ length: 12 }, (_, i) => somarMeses(mes, i - 12));

/** Todos os meses tocados pelo período. */
export function mesesDoPeriodo(de: string, ate: string): string[] {
  const out: string[] = [];
  for (let m = de.slice(0, 7); m <= ate.slice(0, 7) && out.length < 60; m = somarMeses(m, 1)) out.push(m);
  return out;
}

export const ultimoDiaDoMes = (mes: string): string => {
  const [a, m] = mes.split("-").map(Number);
  return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** Só os meses que cabem INTEIROS no período: despesa mensal não se divide em dias. */
export const mesesInteiros = (de: string, ate: string): string[] =>
  mesesDoPeriodo(de, ate).filter((m) => `${m}-01` >= de && ultimoDiaDoMes(m) <= ate);

export type ImpostoDoPeriodo = {
  /** Alíquota efetiva do período, em % (5,57). */
  aliquota: number;
  meses: { mes: string; rbt12: number; aliquota: number }[];
};

/**
 * A alíquota do período. Com mais de um mês, cada um tem a sua, e a média é
 * ponderada pela venda: dezembro forte pesa mais que janeiro fraco.
 */
export function impostoDoPeriodo(
  anexo: readonly FaixaSimples[],
  meses: readonly string[],
  receitaDaLoja: Readonly<Record<string, number>>,
  outraReceitaMensal = 0,
): ImpostoDoPeriodo {
  const linhas = meses.map((mes) => {
    const rbt12 = janelaDoRbt12(mes).reduce((s, m) => s + (receitaDaLoja[m] ?? 0) + outraReceitaMensal, 0);
    return { mes, rbt12, aliquota: aliquotaEfetiva(anexo, rbt12) * 100 };
  });
  const peso = (m: string) => Math.max(receitaDaLoja[m] ?? 0, 0);
  const total = linhas.reduce((s, l) => s + peso(l.mes), 0);
  const aliquota = !linhas.length ? anexo[0].nominal * 100
    : total > 0 ? linhas.reduce((s, l) => s + l.aliquota * peso(l.mes), 0) / total
      : linhas.reduce((s, l) => s + l.aliquota, 0) / linhas.length;
  return { aliquota, meses: linhas };
}

/**
 * Receita de um mês guardada: vale pra sempre depois que o mês "assentou" (10
 * dias, quando os cancelamentos já caíram). Antes disso, uma releitura por dia.
 * Reler 12 meses de pedidos a cada abertura gastaria a cota do Firestore.
 */
export const DIAS_PRA_ASSENTAR = 10;
export function receitaGuardadaVale(mes: string, calculadoEm: number | undefined, agora: number): boolean {
  if (!calculadoEm) return false;
  const assentou = Date.parse(`${ultimoDiaDoMes(mes)}T23:59:59-03:00`) + DIAS_PRA_ASSENTAR * 86_400_000;
  return calculadoEm >= assentou || agora - calculadoEm < 86_400_000;
}
