import { describe, expect, it } from "vitest";
import { emprestimoValido, parcelasNosMeses, tabelaPrice, taxaMensal, type Emprestimo } from "./emprestimo";

// 10.000 em 12× a 2% ao mês → parcela de 945,60 (valor de tabela).
const E: Emprestimo = { valor: 10_000, parcela: 945.6, parcelas: 12, primeira: "2026-12-11" };

describe("empréstimo de parcela fixa", () => {
  it("acha a taxa embutida", () => expect(taxaMensal(E)).toBeCloseTo(0.02, 5));
  it("a primeira parcela paga juro sobre o valor inteiro, e o juro só cai", () => {
    const t = tabelaPrice(E);
    expect(t[0].juros).toBeCloseTo(200, 0);
    for (let i = 1; i < t.length; i++) expect(t[i].juros).toBeLessThan(t[i - 1].juros);
  });
  it("o principal soma o que foi pego e o saldo termina em zero", () => {
    const t = tabelaPrice(E);
    expect(t.reduce((s, p) => s + p.principal, 0)).toBeCloseTo(10_000, 0);
    expect(t[11].saldo).toBeCloseTo(0, 1);
  });
  it("só entram as parcelas dos meses pedidos, virando o ano", () => {
    const r = parcelasNosMeses(E, ["2027-01", "2027-02"]);
    expect(r.numeros).toEqual([2, 3]);
    expect(r.juros + r.principal).toBeCloseTo(2 * 945.6, 1);
    expect(parcelasNosMeses(E, ["2028-01"]).juros).toBe(0);
  });
  it("sem empréstimo, ou com cadastro que não fecha, é zero", () => {
    expect(parcelasNosMeses(null, ["2027-01"])).toEqual({ juros: 0, principal: 0, numeros: [] });
    expect(emprestimoValido({ ...E, parcela: 100 })).toBe(false);
  });
});
