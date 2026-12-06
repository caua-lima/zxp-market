/**
 * Quais degraus de um período (mês ou dia) viram aviso, e como — N02/N03.
 *
 * ─── O PROBLEMA ─────────────────────────────────────────────────────────
 *
 * `marcosDeFaturamento` devolve TODOS os degraus abaixo do total, e a
 * deduplicação por chave era a única barreira. Isso bastava pra não repetir
 * o mesmo degrau, mas não sabia QUANDO ele foi cruzado:
 *
 *  - a primeira avaliação de um mês já avançado (deploy novo, empresa nova,
 *    painel fechado por dias) publicava uma festa de degraus históricos, cada
 *    um com push de validade nova — "R$ 15 mil no mês!" cinco dias depois;
 *  - uma subida de R$ 14 mil pra R$ 26 mil numa atualização só mandava três
 *    pushes de uma vez.
 *
 * ─── A REGRA ────────────────────────────────────────────────────────────
 *
 * Guardamos, por período, o maior degrau já registrado e o último valor
 * avaliado, com a hora. Um degrau novo é "recém-cruzado" só quando a última
 * avaliação foi há pouco (`frescorMs`): aí ele aconteceu entre as duas
 * avaliações, e celebrar agora é verdade. Sem avaliação recente, não se sabe
 * quando aconteceu — vai pra Central como histórico, sem push.
 *
 *  - Sem estado do período e sem avaliação recente de nenhum período →
 *    BOOTSTRAP: registra o maior degrau, sem push.
 *  - Vários degraus novos de uma vez → todos ficam registrados; só o MAIOR
 *    vira aviso (consolidação). Os outros não viram nem evento: o estado
 *    guarda a história, e a Central não enche de "R$ 5 mil", "R$ 10 mil"...
 *  - Queda (cancelamento) e volta → o maior degrau registrado não desce,
 *    então o mesmo degrau não é comemorado de novo.
 *  - Período novo (virou o dia/mês) com avaliação recente de OUTRO período →
 *    conta do zero naquele instante: o que cruzou desde então é recente.
 */

export type EstadoDoPeriodo = {
  /** Maior degrau já registrado neste período (0 = nenhum). Nunca desce. */
  maiorDegrau: number;
  ultimoValor: number;
  avaliadoEm: number;
};

export type PlanoDoPeriodo = {
  /** O degrau que vira evento agora (o maior novo), ou null. */
  degrau: number | null;
  /** Se o evento leva push (recém-cruzado) ou é só histórico na Central. */
  comPush: boolean;
  /** Quantos degraus novos foram cruzados nesta avaliação (inclui o avisado). */
  cruzados: number;
  /** "bootstrap": primeira vez sem base pra saber quando; "atrasado": base velha demais. */
  motivo: "recente" | "bootstrap" | "atrasado" | "nada";
  proximoEstado: EstadoDoPeriodo;
};

export function planejarDegraus(entrada: {
  degraus: number[];
  valorAtual: number;
  estado: EstadoDoPeriodo | null;
  /** Última avaliação de QUALQUER período (ms), pro período que acabou de começar. */
  ultimaAvaliacaoGlobal: number | null;
  agora: number;
  frescorMs: number;
}): PlanoDoPeriodo {
  const { degraus, valorAtual, estado, ultimaAvaliacaoGlobal, agora, frescorMs } = entrada;
  const valor = Number.isFinite(valorAtual) && valorAtual > 0 ? valorAtual : 0;
  const maiorAntes = estado?.maiorDegrau ?? 0;
  const alcancados = degraus.filter((d) => valor >= d);
  const maiorAgora = alcancados.length ? Math.max(...alcancados) : 0;
  const novos = alcancados.filter((d) => d > maiorAntes);

  const proximoEstado: EstadoDoPeriodo = {
    maiorDegrau: Math.max(maiorAntes, maiorAgora),
    ultimoValor: valor,
    avaliadoEm: agora,
  };

  if (novos.length === 0) return { degrau: null, comPush: false, cruzados: 0, motivo: "nada", proximoEstado };

  const maiorNovo = Math.max(...novos);
  // Quando foi a última vez que alguém olhou ESTE período (ou, se ele acabou de
  // começar, qualquer período): o cruzamento aconteceu depois disso.
  const base = estado?.avaliadoEm ?? ultimaAvaliacaoGlobal ?? null;
  if (base == null) return { degrau: maiorNovo, comPush: false, cruzados: novos.length, motivo: "bootstrap", proximoEstado };
  const recente = agora - base <= frescorMs && base <= agora;
  return {
    degrau: maiorNovo,
    comPush: recente,
    cruzados: novos.length,
    motivo: recente ? "recente" : "atrasado",
    proximoEstado,
  };
}

/** Janela de frescor dos marcos: política única, testada — não um número espalhado. */
export const FRESCOR_MARCOS_MS = 30 * 60_000;

/** Validade do push de um marco: o aviso de conquista não vale horas depois. */
export const VALIDADE_PUSH_MARCO_MS = 30 * 60_000;
