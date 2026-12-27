/**
 * A IDENTIDADE VAZXPRESS nas telas do Mercado Livre e na janelinha da extensão.
 *
 * As mesmas cores do Dash (app/globals.css, tokens --vx-*), num lugar só: antes cada
 * arquivo tinha as suas, parte do ML e parte da identidade dourada antiga.
 * lib/domain/marca-extensao.test.ts confere que estas são as do Dash e que nenhuma
 * antiga voltou.
 *
 * O que é nosso vai em fundo azul-noite de propósito: na página branca do ML, dá pra
 * separar de longe o que é o ML falando e o que é a extensão.
 */
export const C = {
  fundo: "#020412", superficie: "#0B1930", elevada: "#112440", linha: "#263D5C", contorno: "#56779D",
  texto: "#F7FBFF", texto2: "#BDCEE5", texto3: "#91A9C5",
  azul: "#0095F6", ciano: "#19CFFF", link: "#5DCBFF", sobreAzul: "#00101F",
  sucesso: "#41DFB2", atencao: "#FFD070", erro: "#FF8E9C",
};
export const DEGRADE = `linear-gradient(115deg,${C.azul},${C.ciano})`;
export const FONTE = "system-ui,-apple-system,sans-serif";

/** A cor da margem, como no Dash: bate a meta, abaixo dela, prejuízo. */
export const COR_DA_MARGEM = { saudavel: C.sucesso, atencao: C.atencao, prejuizo: C.erro };

/** A etiqueta que entra embaixo do "Você recebe": o fundo é sempre o nosso, a cor diz a situação. */
export const chip = (cor) => `background:${C.superficie};color:${cor};border:1px solid ${C.contorno};`;
/** Sem conta pra mostrar (carregando, sem custo): apagada. */
export const APAGADA = chip(C.texto2);

/** "65,223,178", pros halos em rgba(). */
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");
