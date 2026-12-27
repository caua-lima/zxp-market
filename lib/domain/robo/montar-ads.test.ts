import { describe, expect, it } from "vitest";
import { decidir, momentoDe } from "./regras-ads";
import { diaAVenda, lucroMedioPorVenda, montarCampanhas, noRadar, type AnuncioDoRobo, type DadosDoAds, type ItemDoAds, type ProdutoDoRobo } from "./montar-ads";

/** Loja inventada: caneca (Full e agências) e prato (agências). */
const HOJE = "2026-03-20";
const produto = (x: Partial<ProdutoDoRobo> & { id: string }): ProdutoDoRobo => ({ name: x.id, mlbs: [], ativo: true, custo: 10, impostoPct: 4, ...x });
const PRODUTOS = [
  produto({ id: "canecaFull", name: "Caneca", grupo: "Caneca", mlbs: ["MLB1"], canal: "full" }),
  produto({ id: "canecaAg", name: "Caneca Agências", grupo: "Caneca", mlbs: ["2"], canal: "agencias" }),
  produto({ id: "prato", name: "Prato Agências", mlbs: ["MLB3"], canal: "agencias" }),
];
const an = (available: number, logistic: string, criadoEm = Date.parse("2025-06-01T12:00:00Z"), inventoryId = ""): AnuncioDoRobo => ({ available, logistic, status: "active", inventoryId, criadoEm });
const item = (x: Partial<ItemDoAds> & { itemId: string; campaignId: string }): ItemDoAds => ({
  title: x.itemId, campaignName: "", clicks: 50, prints: 1000, cost: 20, directSales: 200, directUnits: 5, totalSales: 400, totalUnits: 10, lucroLiquido: 40, lucroDiretoLiquido: 10,
  diretoDisponivel: true, margemAntesAds: 0.15, custoDisponivel: true, lucroPorVenda: 6, dailyBudget: 30, roasTarget: 15, ...x,
});
const dados = (x: Partial<DadosDoAds> = {}): DadosDoAds => ({
  hoje: HOJE, itens: [item({ itemId: "MLB1", campaignId: "10" })], parados: [],
  campanhas: [{ id: "10", name: " Caneca - Full", status: "active", dailyBudget: 30, roasTarget: 15, anunciosCadastrados: 1, real: { clicks: 52, prints: 1100, cost: 20, receitaAtribuida: 260, receitaDireta: 200, vendasDiretas: 5 } }],
  faltaOntem: false, historico: [], produtos: PRODUTOS, naoLidos: [],
  anuncios: { MLB1: an(60, "fulfillment"), MLB2: an(9, "xd_drop_off"), MLB3: an(30, "xd_drop_off") },
  vendas: { dias: 30, porProduto: { canecaFull: 60, canecaAg: 90, prato: 15 }, porMlb: { MLB1: 60, MLB2: 90, MLB3: 15 }, financeiro: { prato: { receita: 300, taxaML: 40, frete: 20, unidades: 10 } } },
  envios: [], ...x,
});

describe("a ficha da campanha", () => {
  it("a margem é a da venda direta, a mesma conta da tela", () => {
    const [c] = montarCampanhas(dados());
    // 200 de venda direta × 15% − 20 de gasto = 10 de lucro, 5% de margem.
    expect(c).toMatchObject({ id: "10", nome: "Caneca - Full", produtos: ["Caneca"], status: "ativa", canal: "full", gasto: 20, cliques: 52, receitaDireta: 200, vendasDiretas: 5, verba: 30, roasAlvo: 15, semCusto: false });
    expect(c.lucroDireto).toBeCloseTo(10);
    expect(c.margemDireta).toBeCloseTo(5);
    expect(c.margemAntesAds).toBeCloseTo(15);
    expect(decidir(c, momentoDe(HOJE, 12))).toMatchObject({ acao: "subir_roas", para: 15.5 });
  });

  it("campanha sem gasto e sem anúncio também entra", () => {
    const cs = montarCampanhas(dados({ campanhas: [{ id: "20", name: "Prato - Agências", status: "active", anunciosCadastrados: 0, real: null }, { id: "30", name: "Velha", status: "paused", real: null }] }));
    expect(cs[0]).toMatchObject({ gasto: 0, anuncios: 0, canal: "agencias", margemDireta: null });
    expect(cs.map(noRadar)).toEqual([true, false]);
  });
});

describe("estoque do canal da campanha", () => {
  it("Full e agências do mesmo produto não se misturam", () => {
    const cs = montarCampanhas(dados({
      itens: [item({ itemId: "MLB1", campaignId: "10" }), item({ itemId: "MLB2", campaignId: "11" })],
      campanhas: [{ id: "10", name: "Caneca - Full", status: "active" }, { id: "11", name: "Caneca - Agências", status: "active" }],
    }));
    expect(cs[0].estoque).toEqual({ unidades: 60, dias: 30, chegando: null, emCasa: 9 });
    expect(cs[1].estoque).toEqual({ unidades: 9, dias: 3, chegando: null });
    expect(decidir(cs[1], momentoDe(HOJE, 12)).acao).toBe("pausar");
  });

  it("anúncio que o ML não respondeu não vira estoque zerado", () => {
    const semUm = { MLB1: an(60, "fulfillment"), MLB3: an(30, "xd_drop_off") };
    const cs = montarCampanhas(dados({ anuncios: semUm, naoLidos: ["MLB2"] }));
    expect(cs[0].estoque).toBeNull();
    expect(montarCampanhas(dados({ anuncios: null }))[0].estoque).toBeNull();
    expect(montarCampanhas(dados({ vendas: null }))[0].estoque).toBeNull();
  });

  it("o que está indo pro Full conta para o Full, e só o do mesmo produto", () => {
    const envios = [{ dia: "2026-03-25", itens: [{ mlb: "MLB1", unidades: 40 }, { mlb: "MLB3", unidades: 9 }] }, { dia: "2026-03-22", itens: [{ mlb: "MLB3", unidades: 5 }] }];
    expect(montarCampanhas(dados({ envios }))[0].estoque?.chegando).toEqual({ dia: "2026-03-25", unidades: 40 });
    expect(diaAVenda("2026-03-22", HOJE)).toBe("2026-03-25");
    expect(diaAVenda("2026-03-10", HOJE)).toBe("2026-03-21");
  });

  it("campanha com dois produtos só pausa quando os dois estão acabando", () => {
    const dupla = (prato: number) => montarCampanhas(dados({
      itens: [item({ itemId: "MLB2", campaignId: "11" }), item({ itemId: "MLB3", campaignId: "11" })], campanhas: [{ id: "11", name: "Louças - Agências", status: "active", roasTarget: 15 }],
      anuncios: { MLB1: an(60, "fulfillment"), MLB2: an(9, "xd_drop_off"), MLB3: an(prato, "xd_drop_off") },
    }))[0];
    expect(dupla(30).estoque).toMatchObject({ unidades: 30, dias: 60, curto: { nome: "Caneca", unidades: 9, dias: 3 } });
    const d = decidir(dupla(30), momentoDe(HOJE, 12));
    expect(d.acao).not.toBe("pausar");
    expect(d.avisos.join(" ")).toContain("Caneca só tem estoque para 3 dias");
    expect(decidir(dupla(2), momentoDe(HOJE, 12)).acao).toBe("pausar");
  });
});

describe("quanto uma venda deixa e a idade do produto", () => {
  it("sem venda nos 5 dias, usa as vendas do mês", () => {
    // Ticket 30 − (60 ÷ 10) de taxa e frete − 10 de custo − 4% de imposto.
    expect(lucroMedioPorVenda(PRODUTOS[2], dados().vendas)).toBeCloseTo(12.8);
    expect(lucroMedioPorVenda({ ...PRODUTOS[2], custo: 0 }, dados().vendas)).toBeNull();
    expect(lucroMedioPorVenda(PRODUTOS[0], dados().vendas)).toBeNull();
    const c = montarCampanhas(dados({ itens: [], parados: [{ itemId: "MLB3", title: "Prato", campaignId: "20", clicks: 1, prints: 90 }], campanhas: [{ id: "20", name: "Prato - Agências", status: "active" }] }))[0];
    expect(c.lucroDeUmaVenda).toBeCloseTo(12.8);
    expect(c.estoque).toMatchObject({ unidades: 30, dias: 60 });
  });

  it("anúncio novo de produto antigo não é produto novo", () => {
    const anuncios = { MLB1: an(60, "fulfillment", Date.parse("2026-03-15T12:00:00Z")), MLB2: an(90, "xd_drop_off", Date.parse("2025-03-20T12:00:00Z")), MLB3: an(30, "xd_drop_off", Date.parse("2026-03-01T12:00:00Z")) };
    expect(montarCampanhas(dados({ anuncios }))[0].diasDoProduto).toBe(365);
    expect(montarCampanhas(dados({ anuncios, itens: [item({ itemId: "MLB3", campaignId: "10" })] }))[0].diasDoProduto).toBe(19);
  });
});
