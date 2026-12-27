/** A decisão do robô em uma palavra, para o selo das tabelas da aba Ads. Puro. */
import type { TomDecisao } from "../ads-decisao";
import type { DecisaoAds } from "./regras-ads";

export function seloDoRobo(d: DecisaoAds | null): { rotulo: string; tom: TomDecisao; texto: string } {
  if (!d) return { rotulo: "Robô", tom: "vazio", texto: "Escolha os últimos 5 dias para ver o que fazer." };
  if (d.grupo === "mexer") return { rotulo: "Mexer", tom: d.acao === "baixar_roas" || d.acao === "subir_verba" ? "bom" : "ruim", texto: d.titulo };
  if (d.grupo === "esperar") return { rotulo: "Esperar", tom: "atencao", texto: d.titulo };
  return d.grupo === "deixar" ? { rotulo: "Não mexer", tom: "neutro", texto: d.regra } : { rotulo: "Conferir", tom: "vazio", texto: d.titulo };
}
