import { describe, expect, it } from "vitest";
import { blocosQueFaltam, comTarifas, mesesDe, montarDia, precisaLer, semTarifa } from "./diario";

/** Números inventados. */
const lidoEm = (dia: string) => ({ em: Date.parse(`${dia}T15:00:00-03:00`) });

describe("quais dias ler", () => {
  it("hoje nunca, o que falta sempre, e o fechado só quando ainda pode ter mudado", () => {
    expect(precisaLer("2026-03-20", "2026-03-20", undefined)).toBe(false);
    expect(precisaLer("2026-03-19", "2026-03-20", undefined)).toBe(true);
    // Lido no dia seguinte: vale até o outro dia, e aí é relido.
    expect(precisaLer("2026-03-19", "2026-03-20", lidoEm("2026-03-20"))).toBe(false);
    expect(precisaLer("2026-03-19", "2026-03-21", lidoEm("2026-03-20"))).toBe(true);
    // Lido com 4 dias: só mais uma vez, com 15, por causa das devoluções.
    expect(precisaLer("2026-03-10", "2026-03-20", lidoEm("2026-03-14"))).toBe(false);
    expect(precisaLer("2026-03-10", "2026-03-25", lidoEm("2026-03-14"))).toBe(true);
    expect(precisaLer("2026-03-10", "2026-09-25", lidoEm("2026-03-25"))).toBe(false);
  });
  it("os dias seguidos vão juntos, do mais novo para o mais antigo", () => {
    expect(blocosQueFaltam("2026-03-10", "2026-03-20", {}, 7)).toEqual([
      ["2026-03-13", "2026-03-14", "2026-03-15", "2026-03-16", "2026-03-17", "2026-03-18", "2026-03-19"], ["2026-03-10", "2026-03-11", "2026-03-12"],
    ]);
    // Dia solto não puxa os vizinhos: seriam pedidos lidos à toa.
    const quase = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`2026-03-${10 + i}`, lidoEm("2026-04-30")]));
    delete quase["2026-03-12"]; delete quase["2026-03-19"];
    expect(blocosQueFaltam("2026-03-10", "2026-03-20", quase)).toEqual([["2026-03-19"], ["2026-03-12"]]);
  });
  it("os meses do período", () => {
    expect(mesesDe("2026-09-30", "2026-12-01")).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(mesesDe("2026-12-31", "2027-01-01")).toEqual(["2026-12", "2027-01"]);
  });
});

describe("um dia guardado", () => {
  const campanha = { id: "1", nome: "Caneca - Full", clicks: 20, prints: 900, cost: 7.456, receitaDireta: 80, vendasDiretas: 2, receitaAtribuida: 120, vendasAtribuidas: 3 };
  it("junta as vendas do anúncio e deixa a campanha parada de fora", () => {
    const d = montarDia({
      em: 1, ads: { campanhas: [campanha, { ...campanha, id: "2", clicks: 0, prints: 0, cost: 0, receitaDireta: 0, receitaAtribuida: 0 }], anuncios: [{ itemId: "MLB1", campaignId: "1", cost: 7.456, directSales: 80 }, { itemId: "MLB2", campaignId: "2", cost: 0, directSales: 0 }] },
      vendas: [{ mlb: "MLB1", produtoId: "caneca", receita: 40, lucro: 8, unidades: 1, tarifa: 5.6 }, { mlb: "MLB1", produtoId: "caneca", receita: 80, lucro: 15, unidades: 2, tarifa: 3.2 }],
      fotos: [{ mlb: "MLB1", preco: 40, emPromocao: true, disponivel: 12, status: "active" }, { mlb: "MLB2", preco: 30, emPromocao: false, disponivel: 0, status: "paused" }],
    });
    expect(d).toEqual({ em: 1, c: { 1: [7.46, 20, 900, 80, 2, 120, 3] }, a: { MLB1: ["1", 7.46, 80] }, v: { MLB1: [120, 23, 3, "caneca", 8.8] }, f: { MLB1: [40, 1, 12, 1], MLB2: [30, 0, 0, 0] } });
  });
  it("sem custo o produto fica vazio, e sem o Ads o dia avisa", () => {
    const d = montarDia({ em: 1, ads: null, vendas: [{ mlb: "MLB1", produtoId: "caneca", receita: 40, lucro: 8, unidades: 1, tarifa: 5.6 }, { mlb: "MLB1", produtoId: null, receita: 40, lucro: 30, unidades: 1, tarifa: 5.6 }], fotos: [], semFrete: 2 });
    expect(d.v.MLB1[3]).toBe("");
    expect(d).toMatchObject({ semAds: true, semFrete: 2, c: {}, a: {} });
  });
  it("a tarifa entra depois num dia já guardado, pela fatia da venda, e o resto fica como estava", () => {
    const velho = { em: 1, c: { 1: [5, 10, 500, 45, 1, 55, 2] }, a: { MLB1: ["1", 5, 45] as [string, number, number] }, v: { MLB1: [120, 23, 3, "caneca"] as [number, number, number, string], MLB2: [30, 4, 1, "prato"] as [number, number, number, string] }, f: {} };
    expect(semTarifa(velho)).toBe(true);
    // Uma das três canecas foi cancelada depois: hoje os pedidos somam 80, e a tarifa continua 5% da venda.
    const novo = comTarifas(velho, [{ mlb: "MLB1", receita: 40, tarifa: 2 }, { mlb: "MLB1", receita: 40, tarifa: 2 }]);
    expect(novo).toEqual({ ...velho, v: { MLB1: [120, 23, 3, "caneca", 6], MLB2: [30, 4, 1, "prato", null] } });
    // O que não deu para saber não é perguntado de novo.
    expect(semTarifa(novo)).toBe(false);
    expect([semTarifa({ ...velho, v: {} }), semTarifa(undefined)]).toEqual([false, false]);
  });
});
