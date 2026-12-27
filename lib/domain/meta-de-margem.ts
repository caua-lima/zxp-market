/**
 * As duas metas de margem do mês. São métricas diferentes, com réguas diferentes
 * (correção do dono em 27/12/2026 — Pedidos media a margem bruta contra a meta da líquida):
 *
 *  - BRUTA: lucro do pedido ÷ valor da venda, antes do Ads e dos custos do mês. É a da
 *    aba Pedidos.
 *  - LÍQUIDA: o que sobra depois do Ads e dos custos. É a de Metas, Dashboard e Ads.
 *
 * As duas saem da meta cadastrada do mês. Antes, Pedidos e Ads liam `metas/config`, um
 * documento antigo que o formulário de Metas não grava: mudar a margem lá não mudava aqui.
 */
import type { GoalEntry } from "./types";

export const META_MARGEM_LIQUIDA_PADRAO = 10;
export const META_MARGEM_BRUTA_PADRAO = 15;

type ComMargem = Pick<GoalEntry, "mes" | "metaMargem" | "metaMargemBruta">;

/** Sem meta naquele mês, vale a mais recente cadastrada (a mesma regra da "meta ativa"). */
export function metasDeMargem(metas: readonly ComMargem[], mes: string): { liquida: number; bruta: number } {
  const m = metas.find((e) => e.mes === mes) ?? metas[0];
  return { liquida: m?.metaMargem ?? META_MARGEM_LIQUIDA_PADRAO, bruta: m?.metaMargemBruta ?? META_MARGEM_BRUTA_PADRAO };
}
