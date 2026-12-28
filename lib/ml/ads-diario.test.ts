import { beforeEach, describe, expect, it, vi } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";
import type { DiaDasCampanhas } from "@/lib/domain/robo/diario";

/** O diário com o Mercado Livre de mentira: números inventados. */
const lerDia = vi.fn<(dia: string) => Promise<DiaDasCampanhas>>(), pedidos = vi.fn();
vi.mock("./ads", () => ({ leitorDoAdsPorDia: async () => lerDia }));
vi.mock("./getToken", () => ({ getValidMlAccessToken: async () => "T" }));
vi.mock("./orders", async (importar) => ({ ...(await importar<object>()), fetchOrdersLive: (...a: unknown[]) => pedidos(...a), completarFretesFaltantes: async () => ({ buscados: 0, aindaSemFrete: 0 }) }));
vi.mock("./vendedor", () => ({ sellerIdAtual: async () => "77" }));
vi.mock("@/lib/log", () => ({ log: { error: () => {} } }));
const { completarDiario, lerDiario } = await import("./ads-diario");

const HOJE = "2026-03-20", AGORA = Date.parse("2026-03-20T15:00:00-03:00");
const pedido = (id: string, dia: string) => ({ order_id: id, status: "paid", date_created: `${dia}T10:00:00.000-03:00`, shipping_id: `E${id}`, items: [{ item_id: "MLB1", unit_price: 40, quantity: 1, sale_fee: 5 }] });
const dia = (custo: number): DiaDasCampanhas => ({
  campanhas: [{ id: "1", nome: " Caneca - Full", clicks: 10, prints: 500, cost: custo, receitaDireta: custo * 9, vendasDiretas: 1, receitaAtribuida: custo * 11, vendasAtribuidas: 2 }],
  anuncios: [{ itemId: "MLB1", campaignId: "1", cost: custo, directSales: custo * 9 }],
});
const loja = () => bancoDeMemoria({
  estoque: { caneca: { id: "caneca", name: "Caneca", mlbs: ["MLB1"], custoMedio: 12, imposto: 10 } },
  ml_orders: { a: { shipping_cost: 6 }, b: { shipping_cost: 7 } },
  snapshots_diarios: { "2026-03-18": { dia: "2026-03-18", anuncios: [{ mlb: "MLB1", preco: 40, emPromocao: false, status: "active", disponivel: 9 }] } },
});

beforeEach(() => {
  lerDia.mockReset(); pedidos.mockReset();
  lerDia.mockImplementation(async () => dia(5));
  pedidos.mockImplementation(async (_t: string, de: string, ate: string) => [pedido("a", "2026-03-18"), pedido("b", "2026-03-19")].filter((o) => o.date_created >= de && o.date_created <= ate));
});

describe("o diário do Ads", () => {
  it("lê o que falta, guarda por mês, e na segunda vez não pergunta nada ao Mercado Livre", async () => {
    const banco = loja();
    expect(await completarDiario(banco.db, { de: "2026-02-27", hoje: HOJE, agora: AGORA })).toEqual({ lidos: 21, faltam: 0, falhas: [] });
    const { dias, nomes } = await lerDiario(banco.db, "2026-02-27", HOJE);
    expect(Object.keys(dias)).toHaveLength(21);
    expect(nomes).toEqual({ 1: "Caneca - Full" });
    // 40 − 12 de custo − 4 de imposto − 5 de tarifa − o envio gravado do pedido.
    expect(dias["2026-03-18"]).toEqual({ em: AGORA, c: { 1: [5, 10, 500, 45, 1, 55, 2] }, a: { MLB1: ["1", 5, 45] }, v: { MLB1: [40, 13, 1, "caneca", 5] }, f: { MLB1: [40, 0, 9, 1] } });
    expect(dias["2026-03-19"].v.MLB1[1]).toBe(12);
    expect([...banco.col("ads_diario").keys()].sort()).toEqual(["2026-02", "2026-03"]);

    lerDia.mockClear(); pedidos.mockClear();
    expect(await completarDiario(banco.db, { de: "2026-02-27", hoje: HOJE, agora: AGORA })).toEqual({ lidos: 0, faltam: 0, falhas: [] });
    expect(lerDia).not.toHaveBeenCalled(); expect(pedidos).not.toHaveBeenCalled();
  });
  it("dia guardado sem a tarifa: lê só os pedidos, e o Ads fica como estava", async () => {
    const banco = loja(), velho = { em: AGORA, c: { 1: [5, 10, 500, 45, 1, 55, 2] }, a: { MLB1: ["1", 5, 45] }, v: { MLB1: [40, 13, 1, "caneca"] }, f: {} };
    await banco.db.collection("ads_diario").doc("2026-03").set({ dias: { "2026-03-18": JSON.stringify(velho), "2026-03-19": JSON.stringify({ ...velho, v: {} }) }, nomes: {} });
    expect(await completarDiario(banco.db, { de: "2026-03-18", hoje: HOJE, agora: AGORA })).toEqual({ lidos: 1, faltam: 0, falhas: [] });
    expect(lerDia).not.toHaveBeenCalled(); expect(pedidos).toHaveBeenCalledTimes(1);
    expect((await lerDiario(banco.db, "2026-03-18", HOJE)).dias["2026-03-18"]).toEqual({ ...velho, v: { MLB1: [40, 13, 1, "caneca", 5] } });
    // O Mercado Livre recusou: fica para a próxima, e nada muda.
    await banco.db.collection("ads_diario").doc("2026-03").set({ dias: { "2026-03-18": JSON.stringify(velho), "2026-03-19": JSON.stringify({ ...velho, v: {} }) }, nomes: {} });
    pedidos.mockResolvedValue(null);
    expect(await completarDiario(banco.db, { de: "2026-03-18", hoje: HOJE, agora: AGORA })).toMatchObject({ lidos: 0, faltam: 1 });
    expect((await lerDiario(banco.db, "2026-03-18", HOJE)).dias["2026-03-18"]).toEqual(velho);
  });
  it("no dia seguinte lê ontem e relê só os que ainda podiam mudar", async () => {
    const banco = loja();
    await completarDiario(banco.db, { de: "2026-03-01", hoje: HOJE, agora: AGORA });
    lerDia.mockClear();
    await completarDiario(banco.db, { de: "2026-03-01", hoje: "2026-03-21", agora: AGORA + 86_400_000 });
    expect(lerDia.mock.calls.map(([d]) => d).sort()).toEqual(["2026-03-06", "2026-03-17", "2026-03-19", "2026-03-20"]);
  });
  it("o que o Mercado Livre não guarda mais entra sem o Ads; o que falhou fica para depois", async () => {
    const banco = loja();
    lerDia.mockImplementation(async (d) => {
      if (d < "2025-12-21") throw new Error("ml_ads_http_400: date_from");
      if (d === "2026-03-19") throw new Error("ml_ads_http_500");
      return dia(5);
    });
    const r = await completarDiario(banco.db, { de: "2025-12-19", hoje: HOJE, agora: AGORA });
    expect(r).toMatchObject({ faltam: 1, falhas: [{ dia: "2026-03-19" }] });
    const { dias } = await lerDiario(banco.db, "2025-12-19", HOJE);
    expect(dias["2025-12-20"]).toMatchObject({ semAds: true, c: {} });
    expect(dias["2025-12-21"].semAds).toBeUndefined();
    expect(dias["2026-03-19"]).toBeUndefined();
  });
  it("dia velho que volta todo zerado também é falta de dado, e não gasto zero", async () => {
    const banco = loja(), zerado: DiaDasCampanhas = { campanhas: [{ ...dia(0).campanhas[0], clicks: 0, prints: 0 }], anuncios: [] };
    lerDia.mockImplementation(async (d) => (d < "2026-01-01" ? zerado : d === "2026-03-10" ? zerado : dia(5)));
    await completarDiario(banco.db, { de: "2025-12-15", hoje: HOJE, agora: AGORA });
    const { dias } = await lerDiario(banco.db, "2025-12-15", HOJE);
    expect(dias["2025-12-15"].semAds).toBe(true);
    // Dentro do prazo, zerado é zerado de verdade.
    expect(dias["2026-03-10"].semAds).toBeUndefined();
  });
  it("sem os pedidos não guarda dia pela metade", async () => {
    const banco = loja(); pedidos.mockResolvedValue(null);
    expect(await completarDiario(banco.db, { de: "2026-03-18", hoje: HOJE, agora: AGORA })).toMatchObject({ lidos: 0, faltam: 2 });
    expect(banco.col("ads_diario").size).toBe(0);
  });
});
