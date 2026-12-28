import { describe, expect, it } from "vitest";
import { indexarProdutos, itensVendidos, lucroAntesDoAds, vendasPorItem } from "./vendas-por-anuncio";

/** Loja inventada: a conta da aba Ads, que o diário do robô usa dia a dia. */
const doc = (id: string, d: object) => ({ id, data: () => ({ id, ...d }) }) as unknown as FirebaseFirestore.QueryDocumentSnapshot;
const { porMlb, porSku } = indexarProdutos([
  doc("caneca", { name: "Caneca", mlbs: ["MLB1", "MLB2"], custoMedio: 12, custoMedioFaixas: [{ desde: "2026-01-01", custo: 10 }, { desde: "2026-03-11", custo: 12 }], imposto: 10 }),
  doc("prato", { name: "Prato", sku: "PRT", custoMedio: 5, imposto: 0 }),
]);
const pedido = (id: string, dia: string, itens: [string, number, number, string?][], extra: object = {}) => ({
  order_id: id, status: "paid", date_created: `${dia}T10:00:00.000-03:00`, shipping_id: `E${id}`, shipping_cost: 6,
  items: itens.map(([item_id, unit_price, quantity, sku = ""]) => ({ item_id, unit_price, quantity, sku, sale_fee: 3 })), ...extra,
});
const conta = (pedidos: object[], cancelados: string[] = [], devolvidos: string[] = []) => [pedidos as FirebaseFirestore.DocumentData[], porMlb, porSku, new Set(cancelados), new Set(devolvidos)] as const;

describe("venda e lucro por anúncio", () => {
  const pedidos = [
    pedido("1", "2026-03-10", [["MLB1", 40, 1]]),
    pedido("2", "2026-03-11", [["MLB1", 40, 2]]),
    pedido("3", "2026-03-11", [["MLB2", 30, 1], ["MLB9", 20, 1, "PRT"]]),
    pedido("4", "2026-03-11", [["MLB7", 15, 1]]),
  ];

  it("a soma dos dias é a do período, com o custo de cada dia", () => {
    const itens = itensVendidos(...conta(pedidos)), { porItem, porProduto } = vendasPorItem(...conta(pedidos));
    // 40 − 10 de custo − 4 de imposto − 3 de tarifa − 6 de envio = 17; no dia 11 o custo já é 12.
    expect(itens.filter((x) => x.mlb === "MLB1").map(lucroAntesDoAds)).toEqual([17, 80 - 24 - 8 - 6 - 6]);
    expect(lucroAntesDoAds(porItem.get("MLB1")!)).toBeCloseTo(17 + 36);
    expect(porItem.get("MLB1")).toMatchObject({ unidades: 3, receita: 120, semCusto: false });
    // Dois anúncios do mesmo produto somam nele, e o envio do pacote é dividido entre os itens.
    expect(porProduto.get("caneca")).toMatchObject({ unidades: 4, receita: 150, envio: 6 + 6 + 3 });
    expect(porItem.get("MLB9")).toMatchObject({ cmv: 5, envio: 3 });
  });
  it("anúncio sem produto no Estoque avisa que o custo é desconhecido", () => {
    expect(vendasPorItem(...conta(pedidos)).porItem.get("MLB7")).toMatchObject({ semCusto: true, cmv: 0 });
    expect(itensVendidos(...conta(pedidos)).find((x) => x.mlb === "MLB7")!.produtoId).toBeNull();
  });
  it("cancelado e devolvido não contam", () => {
    const com = [...pedidos, pedido("5", "2026-03-11", [["MLB1", 40, 1]], { status: "cancelled" })];
    expect(itensVendidos(...conta(com, [], ["2"])).map((x) => x.mlb)).toEqual(["MLB1", "MLB2", "MLB9", "MLB7"]);
  });
});
