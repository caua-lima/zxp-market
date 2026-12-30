import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Um Mercado Ads de mentira com o defeito medido: em ONTEM, pedindo venda junto do gasto, as
 * campanhas voltam com a venda certa e o gasto zerado. Números inventados.
 */
let trafegoTambemZera = false, chamadas: string[] = [];
const ONTEM = "2026-03-09", ANTES = "2026-03-08";
const campanhas = [{ id: 1, cost: 40, clicks: 80, direct_amount: 200 }, { id: 2, cost: 10, clicks: 20, direct_amount: 0 }];
const anuncios = [{ item_id: "MLB1", campaign_id: 1, cost: 42, clicks: 84, direct_amount: 200 }, { item_id: "MLB2", campaign_id: 2, cost: 10, clicks: 20, direct_amount: 0 }];
vi.mock("server-only", () => ({}));
vi.mock("./getToken", () => ({ getValidMlAccessToken: async () => "T" }));
vi.mock("./fetch-ml", () => ({
  fetchML: async (url: string) => {
    const u = new URL(url), p = u.searchParams;
    if (u.pathname.endsWith("/advertising/advertisers")) return Response.json({ advertisers: [{ advertiser_id: 7, site_id: "MLB" }] });
    const dia = p.get("date_from"), pedidas = (p.get("metrics") ?? "").split(","), tipo = u.pathname.includes("campaigns") ? "campanhas" : "anuncios";
    chamadas.push(`${tipo} ${pedidas.join(",")}`);
    const zera = tipo === "campanhas" && dia === ONTEM && (pedidas.includes("direct_amount") || (trafegoTambemZera && pedidas.includes("clicks")));
    const lista = tipo === "campanhas" ? campanhas : dia === ONTEM ? anuncios : anuncios.map((a) => ({ ...a, cost: a.campaign_id === 1 ? 40 : 10 }));
    const results = lista.map(({ cost, clicks, direct_amount, ...ids }) => ({ ...ids, name: "Campanha", metrics: Object.fromEntries(Object.entries({ cost: zera ? 0 : cost, clicks: zera ? 0 : clicks, prints: zera ? 0 : 1000, direct_amount }).filter(([k]) => pedidas.includes(k))) }));
    return Response.json({ results, paging: { total: results.length } });
  },
}));

beforeEach(() => { vi.resetModules(); vi.useFakeTimers({ now: Date.parse("2026-03-10T12:00:00Z"), toFake: ["Date"] }); trafegoTambemZera = false; chamadas = []; });

describe("o gasto de ontem", () => {
  it("volta para a campanha, já com o que os anúncios dela gastaram, e a venda que estava certa", async () => {
    const { leitorDoAdsPorDia } = await import("./ads"), d = await (await leitorDoAdsPorDia())(ONTEM);
    expect(d.campanhas.map((c) => [c.id, c.cost, c.clicks])).toEqual([["1", 42, 84], ["2", 10, 20]]);
    expect(d.campanhas[0]).toMatchObject({ receitaDireta: 200 });
    expect(d.anuncios.map((a) => Math.round(a.cost * 100) / 100)).toEqual([42, 10]);
  });
  it("se o tráfego também zerar, pergunta o gasto sozinho e tira os cliques dos anúncios", async () => {
    trafegoTambemZera = true;
    const { leitorDoAdsPorDia } = await import("./ads"), d = await (await leitorDoAdsPorDia())(ONTEM);
    expect(d.campanhas.map((c) => [c.cost, c.clicks])).toEqual([[42, 84], [10, 20]]);
  });
  it("Dashboard e Pedidos somam o mesmo gasto, e as leituras seguidas de ontem são uma só", async () => {
    const { getAdsSpendByItem, verificarConsolidacao } = await import("./ads");
    const g = await getAdsSpendByItem(ONTEM, ONTEM);
    expect(Object.values(g).reduce<number>((s, v) => s + (typeof v === "number" ? v : 0), 0)).toBeCloseTo(52);
    await verificarConsolidacao(ONTEM, ONTEM);
    expect(await verificarConsolidacao(ONTEM, ONTEM)).toMatchObject({ pendente: false, custoCampanhas: 50 });
    expect(chamadas.filter((c) => c === "campanhas clicks,prints,cost")).toHaveLength(1);
  });
  it("em outro dia não pergunta nada a mais", async () => {
    const { leitorDoAdsPorDia } = await import("./ads"), d = await (await leitorDoAdsPorDia())(ANTES);
    expect(d.campanhas.map((c) => c.cost)).toEqual([40, 10]);
    expect(chamadas).toHaveLength(2);
  });
});
