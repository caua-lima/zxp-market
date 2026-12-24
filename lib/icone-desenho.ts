import { marcaDaInstalacao, svgAppIcon, svgAppIconVx, svgBadge, svgBadgeVx, svgMaskable, svgMaskableVx, type MarcaDaTela } from "@/lib/marca";
import { VX_SIMBOLO_PNG_BASE64 } from "@/lib/marca-vx-dados";

/**
 * O desenho de cada ícone, pela marca da INSTALAÇÃO (lib/marca.ts).
 *
 * Fica fora de lib/marca.ts porque lê os bytes do símbolo VX (~70 KB em
 * base64) — e lib/marca.ts vai pro navegador. Só as rotas de ícone, o
 * gerador do favicon e os testes passam por aqui.
 */
export const SIMBOLO_VX_DATA_URI = `data:image/png;base64,${VX_SIMBOLO_PNG_BASE64}`;

export function svgDoDesenho(desenho: "app" | "maskable" | "badge", marca: MarcaDaTela = marcaDaInstalacao()): string {
  if (marca === "vazxpress") {
    return desenho === "maskable" ? svgMaskableVx(SIMBOLO_VX_DATA_URI) : desenho === "badge" ? svgBadgeVx(SIMBOLO_VX_DATA_URI) : svgAppIconVx(SIMBOLO_VX_DATA_URI);
  }
  return desenho === "maskable" ? svgMaskable() : desenho === "badge" ? svgBadge() : svgAppIcon();
}

/** Data URI pronto pra usar em <img src=...> dentro do ImageResponse. */
export function comoDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
