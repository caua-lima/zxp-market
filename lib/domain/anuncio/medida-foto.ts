import { MAX_BYTES } from "./arquivo-imagem";

/**
 * O que fazer com a foto antes de mandar: ir como está ou ser redesenhada menor?
 *
 * Foto de celular tem 4000 px e uns 5 MB: não cabe no envio e não ajuda a IA. Já
 * a imagem pronta do ChatGPT vai como veio, sem perder qualidade, a não ser que
 * passe do limite.
 */
export const LADO_DA_FOTO = 1600;
export const LADO_DA_ARTE = 2400;

export type ComoMandar = { redesenhar: false } | { redesenhar: true; largura: number; altura: number };

/** Cabe em `lado` sem distorcer e sem aumentar. */
export function caber(largura: number, altura: number, lado: number): { largura: number; altura: number } {
  const maior = Math.max(largura, altura), escala = maior > lado ? lado / maior : 1;
  return { largura: Math.max(1, Math.round(largura * escala)), altura: Math.max(1, Math.round(altura * escala)) };
}

export function comoMandar(e: { uso: "foto" | "arte"; mime: string; bytes: number; largura: number; altura: number }): ComoMandar {
  const lado = e.uso === "foto" ? LADO_DA_FOTO : LADO_DA_ARTE;
  const aceito = e.mime === "image/jpeg" || e.mime === "image/png";
  // PNG de foto real pesa muito e não precisa de transparência: vira JPEG.
  const leve = e.bytes <= (e.uso === "foto" ? 1_500_000 : MAX_BYTES - 200_000);
  if (aceito && leve && Math.max(e.largura, e.altura) <= lado) return { redesenhar: false };
  return { redesenhar: true, ...caber(e.largura, e.altura, lado) };
}
