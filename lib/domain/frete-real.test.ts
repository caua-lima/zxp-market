import { describe, expect, it } from "vitest";
import { faixaDoEnvio, freteNoPreco, freteRealPorAnuncio, pontosDeFrete, type PedidoParaFrete } from "./frete-real";

const ped = (mlb: string, frete: number | null, extra: Partial<PedidoParaFrete> = {}, i = Math.random()): PedidoParaFrete => ({
  status: "paid", pack_id: null, shipping_id: `s${i}`, shipping_cost: frete,
  items: [{ item_id: mlb, quantity: 1 }], ...extra,
});

describe("frete real por anúncio", () => {
  it("mediana do frete dos pedidos limpos (Sertanejo: 9,15, não os 16,45 da página)", () => {
    const r = freteRealPorAnuncio([ped("MLB6577305336", 9.15), ped("MLB6577305336", 9.15), ped("6577305336", 7.81), ped("MLB6577305336", 9.15)]);
    expect(r.MLB6577305336).toEqual({ frete: 9.15, pedidos: 4 });
  });

  it("menos de 3 pedidos limpos: não diz nada", () => {
    expect(freteRealPorAnuncio([ped("MLB1", 9), ped("MLB1", 9)])).toEqual({});
  });

  it("fora: cancelado, pacote, envio dividido, mais de uma unidade, frete desconhecido", () => {
    const base = [ped("MLB1", 9), ped("MLB1", 9), ped("MLB1", 9)];
    const sujos = [
      ped("MLB1", 1, { status: "cancelled" }),
      ped("MLB1", 1, { pack_id: "123" }), ped("MLB2", 1, { pack_id: "123" }),
      ped("MLB1", 1, { shipping_id: "dividido" }), ped("MLB2", 1, { shipping_id: "dividido" }),
      ped("MLB1", 1, { items: [{ item_id: "MLB1", quantity: 2 }] }),
      ped("MLB1", 1, { items: [{ item_id: "MLB1", quantity: 1 }, { item_id: "MLB3", quantity: 1 }] }),
      ped("MLB1", null),
    ];
    expect(freteRealPorAnuncio([...base, ...sujos]).MLB1).toEqual({ frete: 9, pedidos: 3 });
  });

  it("número de pacote com um pedido só dentro é venda limpa: no Full o ML põe em todas", () => {
    expect(freteRealPorAnuncio([1, 2, 3].map((i) => ped("MLB1", 2.4, { pack_id: `p${i}` }))).MLB1).toEqual({ frete: 2.4, pedidos: 3 });
  });

  it("frete zero (comprador pagou tudo) é dado de verdade", () => {
    expect(freteRealPorAnuncio([ped("MLB1", 0), ped("MLB1", 0), ped("MLB1", 0)]).MLB1).toEqual({ frete: 0, pedidos: 3 });
  });

  it("anúncio com poucos pedidos herda a mediana do produto", () => {
    const pedidos = [ped("MLB_A", 9.15), ped("MLB_A", 9.15), ped("MLB_A", 9.15), ped("MLB_B", 8.15)];
    const r = freteRealPorAnuncio(pedidos, [["MLB_A", "MLB_B", "MLB_C"]]);
    expect(r.MLB_A).toEqual({ frete: 9.15, pedidos: 3 });
    expect(r.MLB_B).toEqual({ frete: 9.15, pedidos: 4 });
    expect(r.MLB_C).toEqual({ frete: 9.15, pedidos: 4 });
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
});
