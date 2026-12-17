import { describe, expect, it } from "vitest";
import { freteRealPorAnuncio, type PedidoParaFrete } from "./frete-real";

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
      ped("MLB1", 1, { pack_id: "123" }),
      ped("MLB1", 1, { shipping_id: "dividido" }), ped("MLB2", 1, { shipping_id: "dividido" }),
      ped("MLB1", 1, { items: [{ item_id: "MLB1", quantity: 2 }] }),
      ped("MLB1", 1, { items: [{ item_id: "MLB1", quantity: 1 }, { item_id: "MLB3", quantity: 1 }] }),
      ped("MLB1", null),
    ];
    expect(freteRealPorAnuncio([...base, ...sujos]).MLB1).toEqual({ frete: 9, pedidos: 3 });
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
