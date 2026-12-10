import { describe, expect, it } from "vitest";
import { visaoDaContaToda } from "./ads-conta-toda";

describe("visaoDaContaToda", () => {
  it("o mesmo Ads comparado ao faturamento da conta inteira", () => {
    const v = visaoDaContaToda(742.64, { receita: 18115.38, unidades: 700, lucroAntesAds: 2700, itens: 27 });
    expect(v.tacos).toBeCloseTo(4.1, 1);
    expect(v.roas).toBeCloseTo(24.39, 2);
    expect(v.lucroAposAds).toBeCloseTo(1957.36, 2);
    expect(v.margem).toBeCloseTo(10.8, 1);
    expect(v.itens).toBe(27);
  });

  it("sem faturamento não divide por zero", () => {
    const v = visaoDaContaToda(10, { receita: 0, unidades: 0, lucroAntesAds: 0, itens: 0 });
    expect(v.tacos).toBe(0);
    expect(v.margem).toBeNull();
    expect(visaoDaContaToda(0, { receita: 100, unidades: 1, lucroAntesAds: 20, itens: 1 }).roas).toBe(0);
  });
});
