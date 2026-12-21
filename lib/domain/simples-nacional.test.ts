import { describe, expect, it } from "vitest";
import {
  aliquotaEfetiva, ANEXO_I, ANEXO_III, impostoDoPeriodo, janelaDoRbt12, mesesDoPeriodo, mesesInteiros,
  receitaGuardadaVale, somarMeses, ultimoDiaDoMes,
} from "./simples-nacional";

describe("alíquota efetiva", () => {
  it("primeira faixa é a nominal, e sem receita anterior também", () => {
    expect(aliquotaEfetiva(ANEXO_I, 100_000)).toBeCloseTo(0.04, 6);
    expect(aliquotaEfetiva(ANEXO_I, 0)).toBe(0.04);
    expect(aliquotaEfetiva(ANEXO_III, 0)).toBe(0.06);
  });
  it("desconta a parcela a deduzir", () => {
    // (500.000 × 9,5% − 13.860) ÷ 500.000 = 6,728%
    expect(aliquotaEfetiva(ANEXO_I, 500_000)).toBeCloseTo(0.06728, 6);
    expect(aliquotaEfetiva(ANEXO_I, 1_000_000)).toBeCloseTo(0.0845, 6);
  });
  it("não dá salto na virada das faixas (a dedução existe pra isso)", () => {
    for (const anexo of [ANEXO_I, ANEXO_III])
      for (const f of anexo.slice(0, 4))
        expect(Math.abs(aliquotaEfetiva(anexo, f.ate) - aliquotaEfetiva(anexo, f.ate + 1))).toBeLessThan(0.0001);
  });
});

describe("meses", () => {
  it("vira o ano nos dois sentidos", () => {
    expect(somarMeses("2026-12", 1)).toBe("2027-01");
    expect(somarMeses("2027-01", -1)).toBe("2026-12");
    expect(ultimoDiaDoMes("2028-02")).toBe("2028-02-29");
  });
  it("o RBT12 de janeiro são os 12 meses do ano anterior, sem o próprio mês", () => {
    const j = janelaDoRbt12("2027-01");
    expect(j).toHaveLength(12);
    expect([j[0], j[11]]).toEqual(["2026-01", "2026-12"]);
  });
  it("mês pela metade não conta como inteiro", () => {
    expect(mesesInteiros("2027-01-01", "2027-02-15")).toEqual(["2027-01"]);
    expect(mesesInteiros("2027-01-05", "2027-01-31")).toEqual([]);
    expect(mesesDoPeriodo("2026-12-20", "2027-01-05")).toEqual(["2026-12", "2027-01"]);
  });
});

describe("imposto do período", () => {
  const doze = Object.fromEntries(janelaDoRbt12("2027-01").map((m) => [m, 30_000]));
  it("a outra receita do CNPJ empurra a alíquota da loja pra cima", () => {
    const so = impostoDoPeriodo(ANEXO_I, ["2027-01"], doze);
    const com = impostoDoPeriodo(ANEXO_I, ["2027-01"], doze, 5_000);
    expect(so.meses[0].rbt12).toBe(360_000);
    expect(com.meses[0].rbt12).toBe(420_000);
    expect(com.aliquota).toBeGreaterThan(so.aliquota);
  });
  it("dois meses: a média pesa pela venda de cada um", () => {
    const r = impostoDoPeriodo(ANEXO_I, ["2027-01", "2027-02"], { ...doze, "2027-01": 10_000, "2027-02": 90_000 });
    const [jan, fev] = r.meses.map((m) => m.aliquota);
    expect(r.aliquota).toBeCloseTo(jan * 0.1 + fev * 0.9, 8);
  });
});

describe("receita guardada", () => {
  const dia = (s: string) => Date.parse(`${s}T12:00:00-03:00`);
  it("mês assentado vale pra sempre; mês recém-fechado relê uma vez por dia", () => {
    expect(receitaGuardadaVale("2026-10", dia("2026-11-15"), dia("2027-12-01"))).toBe(true);
    expect(receitaGuardadaVale("2026-12", dia("2027-01-02"), dia("2027-01-02") + 3_600_000)).toBe(true);
    expect(receitaGuardadaVale("2026-12", dia("2027-01-02"), dia("2027-01-04"))).toBe(false);
    expect(receitaGuardadaVale("2026-12", undefined, dia("2027-01-04"))).toBe(false);
  });
});
