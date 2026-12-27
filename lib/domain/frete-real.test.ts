import { describe, expect, it } from "vitest";
import { freteNoPreco, freteRealPorAnuncio, juntarPontos, pontosDeFrete, type PedidoParaFrete } from "./frete-real";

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

describe("frete para um preço de promoção", () => {
  const venda = (preco: number, frete: number) => ped("MLB1", frete, { items: [{ item_id: "MLB1", quantity: 1, unit_price: preco }] });
  const pontos = pontosDeFrete([venda(19, 6.85), venda(19, 6.85), venda(19.5, 6.85), venda(14.45, 5.65), venda(14.9, 5.65)]).MLB1;
  it("usa as vendas com preço parecido, porque o frete muda com o preço", () => {
    expect(pontos).toContainEqual([19, 6.85, 2]);
    expect(freteNoPreco(pontos, 19.2)).toEqual({ frete: 6.85, real: true });
    expect(freteNoPreco(pontos, 14.5)).toEqual({ frete: 5.65, real: true });
  });
  it("junta os dias sem perder a contagem", () => {
    expect(juntarPontos([[[19, 6.85, 2]], undefined, [[19, 6.85, 1], [14, 5.65, 1]]])).toEqual([[19, 6.85, 3], [14, 5.65, 1]]);
  });
  it("longe das vendas, vale o preço mais próximo", () => {
    expect(freteNoPreco([[19, 6.85, 30], [12, 5.65, 3]], 9)).toEqual({ frete: 5.65, real: false });
  });
  it("sem venda perto, é estimativa; com menos de 3 vendas no total, não sabe", () => {
    expect(freteNoPreco(pontos, 30)).toEqual({ frete: 6.85, real: false });
    expect(freteNoPreco([[19, 6.85, 2]], 40)).toBeNull();
    expect(freteNoPreco([], 19)).toBeNull();
  });
});
