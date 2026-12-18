import { describe, expect, it } from "vitest";
import { alturaAPedir, aprenderFolga, TAMANHO_INICIAL } from "./useJanelaDestacada";

/**
 * O Chrome desconta a faixa dele da altura pedida (no Chrome 159 do Mac,
 * medido: pedir 230 → 174, 280 → 224, 320 → 264). A janela tem que sobrar com
 * os 230 da referência.
 */
describe("altura pedida da janela destacada", () => {
  it("primeira abertura: pede com a folga medida no Chrome do Mac", () => {
    expect(alturaAPedir(null)).toBe(TAMANHO_INICIAL.height + 56);
  });

  it("aprende a folga do navegador e acerta as próximas", () => {
    expect(aprenderFolga(286, 230)).toBe(56);
    expect(alturaAPedir()).toBe(286);
    // Um navegador que não desconta nada: a próxima pede só 230.
    expect(aprenderFolga(286, 286)).toBe(0);
    expect(alturaAPedir()).toBe(230);
  });

  it("valor estranho (tela pequena cortou, zoom) não é aprendido", () => {
    aprenderFolga(286, 230);
    expect(aprenderFolga(286, 90)).toBe(56); // 196 de folga: o navegador cortou, não é moldura
    expect(aprenderFolga(286, 300)).toBe(56); // maior que o pedido
  });
});
