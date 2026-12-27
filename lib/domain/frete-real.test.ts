import { describe, expect, it } from "vitest";
import { faixaDoEnvio, freteNoPreco, fretesPorFaixa, pontosDeFrete, type PedidoParaFrete } from "./frete-real";

const ped = (mlb: string, frete: number | null, extra: Partial<PedidoParaFrete> = {}, i = Math.random()): PedidoParaFrete => ({
  status: "paid", pack_id: null, shipping_id: `s${i}`, shipping_cost: frete,
  items: [{ item_id: mlb, quantity: 1, unit_price: 20 }], ...extra,
});

describe("quais vendas dizem o frete", () => {
  it("fora: cancelado, pacote dividido, envio dividido, mais de uma unidade, frete desconhecido", () => {
    const item = (item_id: string, quantity = 1) => ({ item_id, quantity, unit_price: 20 });
    expect(pontosDeFrete([
      ped("MLB1", 9), ped("1", 9),
      ped("MLB1", 1, { status: "cancelled" }),
      ped("MLB1", 1, { pack_id: "123" }), ped("MLB1", 1, { pack_id: "123" }),
      ped("MLB1", 1, { shipping_id: "dividido" }), ped("MLB1", 1, { shipping_id: "dividido" }),
      ped("MLB1", 1, { items: [item("MLB1", 2)] }), ped("MLB1", 1, { items: [item("MLB1"), item("MLB3")] }),
      ped("MLB1", null),
    ])).toEqual({ MLB1: [[20, 9, 2]] });
  });
  it("número de pacote com um pedido só dentro é venda limpa: no Full o ML põe em todas", () => {
    expect(pontosDeFrete([1, 2, 3].map((i) => ped("MLB1", 2.4, { pack_id: `p${i}` }))).MLB1).toEqual([[20, 2.4, 3]]);
  });
  it("frete zero (comprador pagou tudo) é dado de verdade", () => {
    expect(freteNoPreco(pontosDeFrete([ped("MLB1", 0), ped("MLB1", 0)]).MLB1, 20)).toBe(0);
  });
});

describe("frete para um preço de promoção", () => {
  const venda = (preco: number, frete: number) => ped("MLB1", frete, { items: [{ item_id: "MLB1", quantity: 1, unit_price: preco }] });
  it("junta as vendas do dia por preço e frete", () => {
    expect(pontosDeFrete([venda(19, 6.85), venda(19, 6.85), venda(14.45, 5.65)]).MLB1).toEqual([[19, 6.85, 2], [14.45, 5.65, 1]]);
  });
  it("o envio é um só dentro da faixa e pula na virada", () => {
    expect([18.9, 19, 28.99, 29, 78.97, 79, 250].map(faixaDoEnvio)).toEqual([0, 1, 1, 2, 3, 4, 8]);
    const pontos: [number, number, number, string][] = [[76.6, 9.15, 9, "2026-03-10"], [89.9, 16.45, 2, "2026-03-12"]];
    expect(freteNoPreco(pontos, 78.9)).toBe(9.15);
    expect(freteNoPreco(pontos, 79)).toBe(16.45);
    // Nunca vendeu nesta faixa: não chuta pelo preço mais próximo.
    expect(freteNoPreco(pontos, 48)).toBeNull();
  });
  it("vale o envio de agora, e não o de quando o pacote media outra coisa", () => {
    const pontos: [number, number, number, string][] = [[20.4, 3, 20, "2026-03-05"], [20.9, 1.8, 2, "2026-03-15"]];
    expect(freteNoPreco(pontos, 20.9)).toBe(1.8);
    // Uma venda diferente sozinha ainda não muda a conta.
    expect(freteNoPreco([[20.4, 3, 20, "2026-03-05"], [20.9, 1.8, 1, "2026-03-15"]], 20.9)).toBe(3);
  });
  it("uma venda só não prova nada", () => {
    expect(freteNoPreco([[20, 3, 1, "2026-03-05"]], 20)).toBeNull();
    expect(freteNoPreco([], 19)).toBeNull();
  });
  it("um envio por faixa já vendida, e onde ele não vendeu vale o anúncio irmão", () => {
    const meu: [number, number, number, string][] = [[76.6, 9.15, 4, "2026-03-10"]], irmao: [number, number, number, string][] = [[75, 8, 4, "2026-03-10"], [89.9, 16.45, 3, "2026-03-12"]];
    expect(fretesPorFaixa(meu)).toEqual([[49, 79, 9.15]]);
    expect(fretesPorFaixa(meu, irmao)).toEqual([[49, 79, 9.15], [79, 100, 16.45]]);
    expect(fretesPorFaixa([[250, 20, 2, "2026-03-10"], [10, 5, 2, "2026-03-10"]])).toEqual([[0, 19, 5], [200, null, 20]]);
  });
});
