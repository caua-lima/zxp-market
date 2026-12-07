import { describe, expect, it } from "vitest";
import { avisoDoRecorte, ehProdutoTirado, margemSemProdutos, rotuloDoRecorte, termosPadraoDoMes } from "./margem-sem-produtos";

const periodo = {
  lucroComCustos: 1000,
  totalRetorno: 10000,
  anuncios: [
    { title: "Açaí Zero 1kg", retorno: 2000, lucro: -560 }, // −28%
    { title: "ACAI com guaraná 500g", retorno: 500, lucro: -140 },
    { title: "Limão Tahiti", retorno: 7500, lucro: 1700 },
  ],
};

describe("ehProdutoTirado", () => {
  it("acha o açaí com ou sem acento, maiúsculo ou não", () => {
    expect(ehProdutoTirado("Açaí Zero 1kg", ["açaí"])).toBe(true);
    expect(ehProdutoTirado("ACAI com guaraná", ["açaí"])).toBe(true);
    expect(ehProdutoTirado("Limão Tahiti", ["açaí"])).toBe(false);
    expect(ehProdutoTirado("qualquer", ["", "  "])).toBe(false);
  });
});

describe("margemSemProdutos", () => {
  it("tira o retorno e o lucro dos açaís e recalcula — os custos da empresa ficam inteiros", () => {
    const r = margemSemProdutos(periodo, ["açaí"])!;
    // (1000 − (−700)) ÷ (10000 − 2500) = 1700 ÷ 7500
    expect(r.margemSem).toBeCloseTo(22.67, 2);
    expect(r.lucroSem).toBe(1700);
    expect(r.retornoSem).toBe(7500);
    expect(r.tirados).toMatchObject({ anuncios: 2, retorno: 2500, lucro: -700 });
    expect(r.tirados.margem).toBeCloseTo(-28, 6);
  });

  it("nada a tirar (sem termo ou sem açaí no período): null, e a tela mostra a margem normal", () => {
    expect(margemSemProdutos(periodo, [])).toBeNull();
    expect(margemSemProdutos({ ...periodo, anuncios: [periodo.anuncios[2]] }, ["açaí"])).toBeNull();
  });

  it("só açaí no período: sem retorno sobrando, a margem 'sem' não existe", () => {
    expect(margemSemProdutos({ lucroComCustos: -700, totalRetorno: 2500, anuncios: periodo.anuncios.slice(0, 2) }, ["açaí"])!.margemSem).toBeNull();
  });
});

describe("termosPadraoDoMes", () => {
  it("novembro/2026 tira os açaís (o pedido) e só novembro: dezembro não os tira", () => {
    expect(termosPadraoDoMes("2026-11-01")).toEqual(["açaí"]);
    expect(termosPadraoDoMes("2026-12")).not.toContain("açaí");
  });
});

describe("Mate Tostado e Limão fora da margem (pedido de 06/12/2026)", () => {
  it("vale de dezembro/2026 em diante, até alguém fechar; novembro continua só com os açaís", () => {
    expect(termosPadraoDoMes("2026-12-06")).toEqual(["mate tostado limão"]);
    expect(termosPadraoDoMes("2027-03")).toEqual(["mate tostado limão"]);
    expect(termosPadraoDoMes("2026-11")).toEqual(["açaí"]);
    expect(termosPadraoDoMes("2026-10")).toEqual([]);
  });
  it("casa pelas palavras, em qualquer ordem e sem acento — e não pega os outros sabores", () => {
    const t = termosPadraoDoMes("2026-12");
    expect(ehProdutoTirado("Erva Mate Tereré Trot's Tostado e Limão 500g", t)).toBe(true);
    expect(ehProdutoTirado("MATE TOSTADO LIMAO", t)).toBe(true);
    expect(ehProdutoTirado("Erva Mate Trot's Limão Caipira 500g", t)).toBe(false);
    expect(ehProdutoTirado("Erva Mate Trot's Tostado Tradicional", t)).toBe(false);
    expect(ehProdutoTirado("Tereré Trot's Menta e Limão", t)).toBe(false);
  });
  it("deixa o aviso e o rótulo pra tela", () => {
    expect(rotuloDoRecorte("2026-12")).toBe("Mate Tostado e Limão");
    expect(avisoDoRecorte("2026-12")).toBe("Mate Tostado e Limão fora da margem (queima de preço e estoque)");
    expect(avisoDoRecorte("2026-10")).toBeNull();
  });
  it("tira as vendas dele da margem do período", () => {
    const r = margemSemProdutos({
      lucroComCustos: 800, totalRetorno: 10000,
      anuncios: [
        { title: "Erva Mate Trot's Tostado Limão 500g", retorno: 2000, lucro: -400 },
        { title: "Erva Mate Trot's Limão Caipira", retorno: 8000, lucro: 1200 },
      ],
    }, termosPadraoDoMes("2026-12"))!;
    expect(r.margemSem).toBeCloseTo(15, 6); // (800 + 400) ÷ 8000
    expect(r.tirados.margem).toBeCloseTo(-20, 6);
  });
});
