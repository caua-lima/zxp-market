import { describe, expect, it } from "vitest";
import { cupomDoItem, cupomDoPagamento } from "./cupom-vendedor";

describe("cupom cobrado do vendedor", () => {
  // As cobranças de um pagamento real de R$ 28,47 (líquido R$ 13,23).
  const encargos = [
    { type: "coupon", accounts: { from: "ml" }, amounts: { original: 5 } },
    { type: "coupon", accounts: { from: "collector" }, amounts: { original: 5, refunded: 0 } },
    { type: "shipping", accounts: { from: "collector" }, amounts: { original: 6.95 } },
    { type: "fee", accounts: { from: "collector" }, amounts: { original: 2.57 } },
  ];

  it("soma só o que sai da conta do vendedor", () => {
    expect(cupomDoPagamento(encargos)).toBe(5);
  });

  it("estornado não é custo; sem cobrança é zero", () => {
    expect(cupomDoPagamento([{ type: "coupon", accounts: { from: "collector" }, amounts: { original: 5, refunded: 5 } }])).toBe(0);
    expect(cupomDoPagamento(undefined)).toBe(0);
  });

  it("rateia entre os itens pelo valor", () => {
    expect(cupomDoItem(5, 30, 40) + cupomDoItem(5, 10, 40)).toBeCloseTo(5);
    expect(cupomDoItem(5, 10, 0)).toBe(0);
  });
});
