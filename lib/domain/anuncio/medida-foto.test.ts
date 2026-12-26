import { describe, expect, it } from "vitest";
import { caber, comoMandar } from "./medida-foto";

describe("preparar a foto", () => {
  it("foto de celular vai menor, sem distorcer", () => {
    expect(comoMandar({ uso: "foto", mime: "image/jpeg", bytes: 5_000_000, largura: 3024, altura: 4032 })).toEqual({ redesenhar: true, largura: 1200, altura: 1600 });
  });
  it("arte pronta do ChatGPT vai como veio; só redesenha se não couber no envio", () => {
    expect(comoMandar({ uso: "arte", mime: "image/png", bytes: 3_000_000, largura: 1024, altura: 1536 })).toEqual({ redesenhar: false });
    expect(comoMandar({ uso: "arte", mime: "image/png", bytes: 6_000_000, largura: 1024, altura: 1536 })).toEqual({ redesenhar: true, largura: 1024, altura: 1536 });
  });
  it("formato que o Mercado Livre não aceita é convertido", () => {
    expect(comoMandar({ uso: "arte", mime: "image/webp", bytes: 200_000, largura: 1000, altura: 1000 })).toMatchObject({ redesenhar: true });
  });
  it("foto pequena nunca aumenta", () => {
    expect(caber(300, 200, 1600)).toEqual({ largura: 300, altura: 200 });
  });
});
