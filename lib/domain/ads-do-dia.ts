import type { CampanhaAgregada } from "./ads-campaigns";

/**
 * A leitura de UM dia do Ads (pedido do dono, 30/12/2026: a Luiza abre "Ontem" todo dia).
 * Aqui a lista não segue a ordem do painel: vem do pior para o melhor.
 */
export type GrupoDoDia = "prejuizo" | "baixa" | "boa" | "semconta" | "semgasto";

type C = Pick<CampanhaAgregada, "cost" | "lucroAposAds" | "margem" | "receita">;

/** `meta` = a margem líquida que a loja busca, em %. */
export function grupoDoDia(c: C, meta: number): GrupoDoDia {
  if (c.cost <= 0) return "semgasto";
  if (c.lucroAposAds == null) return "semconta";
  if (c.lucroAposAds < 0) return "prejuizo";
  return c.margem != null && c.margem >= meta ? "boa" : "baixa";
}

export const ORDEM_DO_DIA: readonly GrupoDoDia[] = ["prejuizo", "semconta", "baixa", "boa", "semgasto"];

/** Prejuízo no topo (o maior primeiro), depois margem baixa, depois as boas; quem não gastou, no fim. */
export function pioresPrimeiro<T extends C>(campanhas: readonly T[], meta: number): T[] {
  const ordem = (c: C) => ORDEM_DO_DIA.indexOf(grupoDoDia(c, meta));
  return [...campanhas].sort((a, b) => {
    const g = ordem(a) - ordem(b);
    if (g) return g;
    const grupo = grupoDoDia(a, meta);
    if (grupo === "prejuizo") return a.lucroAposAds! - b.lucroAposAds!;
    if (grupo === "semgasto") return b.receita - a.receita;
    if (grupo === "semconta") return b.cost - a.cost;
    return (a.margem ?? 0) - (b.margem ?? 0);
  });
}

export function contarDoDia(campanhas: readonly C[], meta: number): Record<GrupoDoDia, number> {
  const n: Record<GrupoDoDia, number> = { prejuizo: 0, semconta: 0, baixa: 0, boa: 0, semgasto: 0 };
  for (const c of campanhas) n[grupoDoDia(c, meta)]++;
  return n;
}
