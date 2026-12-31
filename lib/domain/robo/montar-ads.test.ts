import { describe, expect, it } from "vitest";
import { decidir, momentoDe, noRadar } from "./regras-ads";
import { diaAVenda, lucroMedioPorVenda, montarCampanhas, montarEstoques, type AnuncioDoRobo, type DadosDoAds, type ItemDoAds, type ProdutoDoRobo } from "./montar-ads";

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

  it("a data do selo do ML vem junto, com a hora de Brasília", () => {
    const base = dados(), ficha = (ms?: number) => montarCampanhas({ ...base, campanhas: [{ ...base.campanhas[0], atualizadaEm: ms }] })[0].mudou;
    expect(ficha(Date.parse("2026-03-18T12:30:00Z"))).toMatchObject({ dia: "2026-03-18", hora: 9.5 });
    // De madrugada o ML regrava a campanha sem mudar nada: não é mudança.
    expect(ficha(Date.parse("2026-03-18T06:20:00Z"))).toBeUndefined();
    expect(ficha()).toBeUndefined();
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
    expect(decidir(cs[1], momentoDe(HOJE, 12)).porEstoque).toBe(true);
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

  it("campanha com dois produtos só está acabando quando os dois estão", () => {
    const dupla = (prato: number) => montarCampanhas(dados({
      itens: [item({ itemId: "MLB2", campaignId: "11" }), item({ itemId: "MLB3", campaignId: "11" })], campanhas: [{ id: "11", name: "Louças - Agências", status: "active", roasTarget: 15 }],
      anuncios: { MLB1: an(60, "fulfillment"), MLB2: an(9, "xd_drop_off"), MLB3: an(prato, "xd_drop_off") },
    }))[0];
    expect(dupla(30).estoque).toMatchObject({ unidades: 30, dias: 60, curto: { nome: "Caneca", unidades: 9, dias: 3 } });
    const d = decidir(dupla(30), momentoDe(HOJE, 12));
    expect(d.porEstoque).toBeUndefined();
    expect(d.avisos.join(" ")).toContain("Caneca só tem estoque para 3 dias");
    expect(decidir(dupla(2), momentoDe(HOJE, 12)).porEstoque).toBe(true);
  });
});

describe("em promoção ou no preço cheio", () => {
  const em = (a: AnuncioDoRobo, preco: number, cheio = preco): AnuncioDoRobo => ({ ...a, preco, cheio });
  const full = (preco: number, cheio?: number) => em(an(4, "fulfillment"), preco, cheio), casa = an(90, "xd_drop_off");
  const promocao = (anuncios: Record<string, AnuncioDoRobo>, x: Partial<DadosDoAds> = {}) => montarCampanhas(dados({ anuncios, ...x }))[0].promocao;
  it("olha todos os anúncios do produto naquele canal", () => {
    expect(promocao({ MLB1: full(20, 30), MLB2: em(casa, 25), MLB3: casa })).toEqual({ preco: 20, cheio: 30, anuncios: 1 });
    // Só o das agências está em promoção: a campanha é do Full.
    expect(promocao({ MLB1: full(30), MLB2: em(casa, 20, 30), MLB3: casa })).toBeNull();
    const dois = { produtos: [produto({ id: "canecaFull", name: "Caneca", grupo: "Caneca", mlbs: ["MLB1", "MLB9"], canal: "full" }), ...PRODUTOS.slice(1)] };
    expect(promocao({ MLB1: full(30), MLB9: full(22, 30), MLB2: casa, MLB3: casa }, dois)).toEqual({ preco: 22, cheio: 30, anuncios: 1 });
  });
  it("sem o preço lido, ou com o anúncio fora do ar, não afirma", () => {
    expect(promocao({ MLB1: an(4, "fulfillment"), MLB2: casa, MLB3: casa })).toBeUndefined();
    expect(promocao({ MLB1: { ...full(20, 30), status: "paused" }, MLB2: casa, MLB3: casa })).toBeUndefined();
  });
  it("o que o dono está queimando vem marcado", () => {
    const acai = [produto({ id: "acai", name: "Açaí Agências", mlbs: ["MLB3"], canal: "agencias" })];
    const x = dados({ hoje: "2026-11-20", produtos: acai, itens: [item({ itemId: "MLB3", campaignId: "10" })], anuncios: { MLB3: em(an(2, "xd_drop_off"), 10, 20) }, vendas: { dias: 30, porProduto: { acai: 90 }, porMlb: { MLB3: 90 }, financeiro: {} } });
    expect(montarCampanhas(x)[0]).toMatchObject({ queima: expect.stringContaining("queima"), promocao: { preco: 10 } });
  });
  it("a loja inteira, com ou sem campanha, canal por canal", () => {
    const e = montarEstoques(dados({ anuncios: { MLB1: full(20, 30), MLB2: em(casa, 25), MLB3: { ...casa, status: "paused" } }, naoLidos: [] }));
    expect(e).toEqual([
      { produto: "Caneca", canal: "full", estoque: { unidades: 4, dias: 2, chegando: null, emCasa: 90 }, promocao: { preco: 20, cheio: 30, anuncios: 1 }, reposicao: { porDia: 2, aCaminho: 0, emCasa: 90, separado: 0, porDiaEmCasa: 3 } },
      { produto: "Caneca", canal: "agencias", estoque: { unidades: 90, dias: 30, chegando: null }, promocao: null },
    ]);
    // O que o ML não respondeu entra sem estoque, e não com zero.
    expect(montarEstoques(dados({ anuncios: { MLB1: full(20, 30) }, naoLidos: ["MLB2"] }))[0]).toMatchObject({ produto: "Caneca", estoque: null });
  });
  it("o que acabou sai do ar no ML, mas continua na lista: é dele que se pergunta", () => {
    const parado = (available: number, logistic: string): AnuncioDoRobo => ({ ...an(available, logistic), status: "paused" }), envios = [{ dia: "2026-03-25", itens: [{ mlb: "MLB1", unidades: 40 }] }];
    const ler = (x: Partial<DadosDoAds>) => montarEstoques(dados({ anuncios: { MLB1: parado(0, "fulfillment"), MLB2: an(9, "xd_drop_off"), MLB3: parado(0, "xd_drop_off") }, ...x })).map((e) => [e.produto, e.canal, e.estoque?.unidades, e.estoque?.chegando?.dia]);
    expect(ler({ envios })).toEqual([["Caneca", "full", 0, "2026-03-25"], ["Caneca", "agencias", 9, undefined], ["Prato", "agencias", 0, undefined]]);
    // Não vende há um mês e não tem nada chegando: é anúncio velho.
    const semVenda = { dias: 30, porProduto: { canecaAg: 90 }, porMlb: { MLB2: 90 }, financeiro: {} };
    expect(ler({ vendas: semVenda })).toEqual([["Caneca", "agencias", 9, undefined]]);
    expect(ler({ vendas: semVenda, envios }).map((x) => x[1])).toEqual(["full", "agencias"]);
    // Parado com estoque não é falta de estoque.
    expect(montarEstoques(dados({ anuncios: { MLB1: parado(5, "fulfillment"), MLB2: an(9, "xd_drop_off"), MLB3: an(3, "xd_drop_off") } })).map((e) => e.canal)).toEqual(["agencias", "agencias"]);
  });
  it("campanha que ficou vazia: o nome diz o produto, e o estoque dele diz por quê", () => {
    const vazia = (name: string, x: Partial<DadosDoAds> = {}) => montarCampanhas(dados({ itens: [], campanhas: [{ id: "10", name, status: "active", anunciosCadastrados: 0, real: null }], anuncios: { MLB1: { ...an(0, "fulfillment"), status: "paused" }, MLB2: an(9, "xd_drop_off"), MLB3: an(30, "xd_drop_off") }, envios: [{ dia: "2026-03-25", itens: [{ mlb: "MLB1", unidades: 40 }] }], ...x }))[0];
    const c = vazia("Caneca - Full");
    expect(c).toMatchObject({ produtos: ["Caneca"], canal: "full", estoque: { unidades: 0, chegando: { dia: "2026-03-25", unidades: 40 } } });
    expect(decidir(c, momentoDe(HOJE, 12))).toMatchObject({ acao: "esperar", titulo: "Espere o estoque chegar em 25/03" });
    // Nome que não diz um produto só, ou sem o canal: não chuta.
    for (const nome of ["Louças - Full", "Caneca Prato - Full", "Caneca"]) expect(vazia(nome), nome).toMatchObject({ produtos: [], estoque: null });
  });
  it("campanha de vários produtos conta os anúncios em promoção, sem dar o preço de um só", () => {
    const c = montarCampanhas(dados({
      itens: [item({ itemId: "MLB2", campaignId: "11" }), item({ itemId: "MLB3", campaignId: "11" })], campanhas: [{ id: "11", name: "Louças - Agências", status: "active", roasTarget: 15 }],
      anuncios: { MLB1: an(60, "fulfillment"), MLB2: em(an(9, "xd_drop_off"), 20, 30), MLB3: em(an(2, "xd_drop_off"), 40) },
    }))[0];
    expect(c.promocao).toEqual({ preco: 20, cheio: 30, anuncios: 1, varios: true });
    expect(decidir(c, momentoDe(HOJE, 12))).toMatchObject({ titulo: "Tire da promoção e deixe o Ads ligado", porque: expect.stringContaining("Tem 1 anúncio dela em promoção.") });
    // Com o outro folgado, só o curto sai da promoção.
    const solta = montarCampanhas(dados({
      itens: [item({ itemId: "MLB2", campaignId: "11" }), item({ itemId: "MLB3", campaignId: "11" })], campanhas: [{ id: "11", name: "Louças - Agências", status: "active", roasTarget: 15 }],
      anuncios: { MLB1: an(60, "fulfillment"), MLB2: em(an(9, "xd_drop_off"), 20, 30), MLB3: em(an(30, "xd_drop_off"), 40) },
    }))[0];
    expect(solta.estoque?.curto).toEqual({ nome: "Caneca", unidades: 9, dias: 3, tirar: { preco: 20, cheio: 30, anuncios: 1 } });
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
