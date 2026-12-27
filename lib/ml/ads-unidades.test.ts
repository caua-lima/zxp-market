import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { unidadesDe } = await import("./ads");

describe("unidades de venda do Ads", () => {
  it("conta unidades, como o painel: 5 compras, uma delas com 3 pacotes, são 7", () => {
    const linha = { metrics: { direct_items_quantity: 5, direct_units_quantity: 7, indirect_items_quantity: 1, indirect_units_quantity: 2 } };
    expect(unidadesDe(linha, "direct")).toBe(7);
    expect(unidadesDe(linha, "indirect")).toBe(2);
  });
  it("sem a unidade, fica com as compras; zero é zero, e não falta de dado", () => {
    expect(unidadesDe({ metrics: { direct_items_quantity: 5 } }, "direct")).toBe(5);
    expect(unidadesDe({ metrics: { direct_items_quantity: 5, direct_units_quantity: 0 } }, "direct")).toBe(0);
    expect(unidadesDe({}, "indirect")).toBe(0);
  });
});
