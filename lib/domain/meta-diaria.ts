/**
 * Meta do dia — quanto precisa vender HOJE pra chegar na meta do mês.
 *
 * ─── POR QUE ISTO EXISTE COMO MÓDULO ────────────────────────────────────
 *
 * O cálculo estava copiado em dois lugares (Dashboard e MetasTab), e as duas
 * cópias tinham o MESMO bug: usavam `meta1` fixo em vez da meta vigente. Com
 * a Meta 1 já batida, "o que falta" dava zero e o painel anunciava "meta do
 * mês batida" com 100% — enquanto a Meta 3, que era a ativa, estava em 87%.
 *
 * Duas cópias de uma regra divergem na primeira correção; uma delas ficaria
 * certa e a outra continuaria mentindo. Por isso vira função única e testada.
 *
 * ─── POR QUE A META VIGENTE, E NÃO A PRIMEIRA ───────────────────────────
 *
 * Meta 1/2/3 são degraus: quando o faturamento passa da 1, o alvo real vira a
 * 2, e assim por diante (ver selectActiveGoal em gauge.ts). A meta do dia tem
 * que perseguir o degrau em que se está — senão ela zera assim que o primeiro
 * é batido e para de orientar o resto do mês inteiro.
 *
 * ─── POR QUE O ACUMULADO ATÉ ONTEM ──────────────────────────────────────
 *
 * O alvo do dia usa o faturamento até ONTEM. Se usasse o de hoje, cada venda
 * que entrasse reduziria o próprio alvo — a meta fugiria da medição e o
 * ponteiro nunca sairia do lugar.
 */

export type EntradaMetaDiaria = {
  /** Meta vigente do mês (1, 2 ou 3) — ver selectActiveGoal. */
  metaAtiva: number;
  /** Faturamento acumulado do mês, incluindo hoje. */
  faturamentoMes: number;
  /** Faturamento só de hoje — descontado pra usar o acumulado até ontem. */
  faturamentoHoje: number;
  /** Dias que faltam no mês, hoje incluso. null = período não é o mês atual. */
  diasRestantes: number | null;
  /** Total de dias do mês — base da meta plana. */
  diasNoMes: number;
};

export type MetaDiaria = {
  /**
   * O alvo de hoje. 0 = a meta do mês já foi batida (nada mais a fazer).
   * null = não há meta configurada.
   */
  diaria: number | null;
  /** Meta do mês ÷ dias do mês — a referência de "ritmo plano". */
  plana: number | null;
};

export function calcularMetaDiaria(e: EntradaMetaDiaria): MetaDiaria {
  if (!(e.metaAtiva > 0) || !(e.diasNoMes > 0)) return { diaria: null, plana: null };

  const plana = e.metaAtiva / e.diasNoMes;

  // Período que não é o mês corrente não tem "hoje" pra perseguir: a única
  // leitura honesta é o ritmo plano.
  if (e.diasRestantes == null || e.diasRestantes <= 0) return { diaria: plana, plana };

  const ateOntem = Math.max(e.faturamentoMes - e.faturamentoHoje, 0);
  const falta = Math.max(e.metaAtiva - ateOntem, 0);
  return { diaria: falta / e.diasRestantes, plana };
}

/**
 * Quanto deveria ter vendido até hoje pra estar no ritmo da meta vigente.
 * É a linha "Ideal até hoje" — e usa a mesma meta ativa, pelo mesmo motivo.
 */
export function idealAteHoje(metaAtiva: number, diaAtual: number, diasNoMes: number): number {
  if (!(metaAtiva > 0) || !(diasNoMes > 0)) return 0;
  const dia = Math.min(Math.max(diaAtual, 0), diasNoMes);
  return (metaAtiva / diasNoMes) * dia;
}

// ─── A ESCADA DO DIA ────────────────────────────────────────────────────
//
// Meta 1, 2 e 3 do mês viram três alvos para HOJE, cada um com a mesma conta
// (o que falta daquela meta até ontem ÷ dias que restam). Bater o alvo da
// Meta 1 hoje já mostra quanto falta pra Meta 2, e depois pra Meta 3: o dia
// vira um jogo de degraus em vez de parar no "meta batida" às três da tarde.
//
// Os três alvos ficam parados o dia todo (usam o acumulado até ontem); só o
// degrau da vez anda com as vendas. Degrau que o mês já passou antes de hoje
// tem alvo 0 e conta como batido — ele aparece com o ✓, não some.

export type DegrauDoDia = {
  /** 1, 2 ou 3: a posição entre as metas configuradas, como em selectActiveGoal. */
  num: number;
  /** A meta do mês que este degrau persegue. */
  metaDoMes: number;
  /** Quanto vender hoje por este degrau. 0 = o mês já passou dele antes de hoje. */
  alvo: number;
};

/** Os degraus de hoje, na ordem das metas (as não configuradas ficam de fora). */
export function degrausDoDia(e: {
  metas: readonly (number | null | undefined)[];
  faturamentoMes: number;
  faturamentoHoje: number;
  diasRestantes: number | null;
  diasNoMes: number;
}): (DegrauDoDia & { plana: number })[] {
  const metas = e.metas.filter((v): v is number => typeof v === "number" && v > 0);
  return metas.map((metaDoMes, i) => {
    const { diaria, plana } = calcularMetaDiaria({
      metaAtiva: metaDoMes,
      faturamentoMes: e.faturamentoMes,
      faturamentoHoje: e.faturamentoHoje,
      diasRestantes: e.diasRestantes,
      diasNoMes: e.diasNoMes,
    });
    return { num: i + 1, metaDoMes, alvo: diaria ?? 0, plana: plana ?? 0 };
  });
}

export type LeituraDaEscada<D extends DegrauDoDia = DegrauDoDia> = {
  /** O degrau da vez: o primeiro que hoje ainda não bateu (o último, se bateu todos). */
  degrau: D;
  /** Quantos degraus o dia já bateu, contando os que o mês passou antes de hoje. */
  batidos: number;
  /** Bateu todos os degraus de hoje. */
  todos: boolean;
  /** O mês passou da última meta antes de hoje: não há alvo pra hoje. */
  mesBatido: boolean;
  /** Vendido hoje ÷ alvo do degrau da vez, em %. Pode passar de 100. */
  pct: number;
  /** Quanto falta pro degrau da vez (0 se bateu todos). */
  falta: number;
};

/**
 * Em que degrau o dia está com `vendidoHoje`. A barra conta o total do dia
 * contra o alvo da vez: bateu a Meta 1 com 1.700 de um alvo 2 de 2.500, a
 * barra já começa em 68%, não do zero.
 */
export function lerEscada<D extends DegrauDoDia>(degraus: readonly D[], vendidoHoje: number): LeituraDaEscada<D> | null {
  if (degraus.length === 0) return null;
  const hoje = Math.max(Number.isFinite(vendidoHoje) ? vendidoHoje : 0, 0);
  const i = degraus.findIndex((d) => hoje < d.alvo);
  const todos = i === -1;
  const degrau = todos ? degraus[degraus.length - 1] : degraus[i];
  const mesBatido = !(degrau.alvo > 0);
  return {
    degrau,
    batidos: todos ? degraus.length : i,
    todos,
    mesBatido,
    pct: degrau.alvo > 0 ? (hoje / degrau.alvo) * 100 : 100,
    falta: Math.max(degrau.alvo - hoje, 0),
  };
}
