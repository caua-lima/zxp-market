import { beforeEach, describe, expect, it, vi } from "vitest";
import { decidirPromocoes } from "@/lib/domain/robo/promocoes";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** Números e produtos inventados. */
const pedido = (mlb: string, preco: number, frete: number, i: number) => [`${mlb}-${i}`, { status: "paid", pack_id: `p-${mlb}-${i}`, shipping_id: `${mlb}-${i}`, shipping_cost: frete, date_created: "2026-03-10T10:00:00.000-03:00", items: [{ item_id: mlb, quantity: 1, unit_price: preco }] }] as const;
const banco = bancoDeMemoria({
  estoque: {
    a: { name: "Caneca Azul", canal: "full", mlbs: ["MLB1", "MLB2"], custoMedio: 10, imposto: "4", ativo: true },
    b: { name: "Caneca Azul Agências", canal: "agencias", mlb: "3", custoMedio: 10, imposto: "4", ativo: true },
    c: { name: "Prato Fundo", mlbs: ["MLB4"], custo: "", imposto: "4", ativo: true },
    e: { name: "Jarra Agências", canal: "agencias", mlbs: ["MLB5", "MLB6"], custoMedio: 45, imposto: "4", ativo: true },
    d: { name: "Caneca Azul antiga", mlbs: ["MLB9"], custoMedio: 1, ativo: false },
  },
  ml_orders: Object.fromEntries([1, 2, 3].flatMap((i) => [pedido("MLB1", 20, 2.5, i), pedido("MLB3", 20, 6, i), pedido("MLB5", 90, 16, i), pedido("MLB6", 76, 9, i)])),
});
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => banco.db }));
const token = vi.fn(async () => "T" as string | null);
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: () => token() }));
vi.mock("@/lib/ml/vendedor", () => ({ sellerIdAtual: async () => "77" }));

const ITENS: Record<string, object> = {
  MLB1: { price: 22, status: "active", category_id: "C", listing_type_id: "gold_special", shipping: { logistic_type: "fulfillment" } },
  MLB2: { price: 22, status: "paused", category_id: "C", listing_type_id: "gold_special", shipping: { logistic_type: "fulfillment" } },
  MLB3: { price: 22, status: "active", category_id: "C", listing_type_id: "gold_special", shipping: { logistic_type: "xd_drop_off" } },
  MLB4: { price: 30, status: "active", category_id: "C", listing_type_id: "gold_special", shipping: { logistic_type: "fulfillment" } },
  MLB5: { price: 90, status: "active", category_id: "C", listing_type_id: "gold_special", shipping: { logistic_type: "xd_drop_off" } },
  MLB6: { price: 76, status: "active", category_id: "C", listing_type_id: "gold_special", shipping: { logistic_type: "xd_drop_off" } },
};
const PROMOCOES: Record<string, unknown> = {
  MLB1: [{ id: "P-1", type: "SMART", name: "Ofertas de março", status: "candidate", price: 19.9, original_price: 22, meli_percentage: 5 }, { type: "PRICE_DISCOUNT", status: "started", price: 21, original_price: 22 }],
  MLB3: [{ id: "P-2", type: "DEAL", name: "Semana da casa", status: "candidate", price: 18, original_price: 22 }], MLB4: [], MLB5: [], MLB6: [],
};
const urls: string[] = [], fetchML = vi.fn();
vi.mock("@/lib/ml/fetch-ml", () => ({ fetchML: (...a: unknown[]) => fetchML(...a) }));
const { esquecerPromocoes, lerPromocoesDoRobo } = await import("./promocoes");
const { esquecerPrecos } = await import("@/lib/ml/custos-anuncio");
const { esquecerFretes } = await import("@/lib/ml/fretes-por-preco");

const AGORA = Date.parse("2026-03-20T15:00:00Z");
beforeEach(() => {
  esquecerPromocoes(); esquecerPrecos(); esquecerFretes(); urls.length = 0; token.mockResolvedValue("T"); fetchML.mockReset();
  fetchML.mockImplementation(async (u: string) => {
    const url = new URL(u); urls.push(url.pathname);
    if (url.pathname.startsWith("/items/bulk")) return Response.json(url.searchParams.get("ids")!.split(",").map((id) => ({ status_code: 200, body: { id, ...ITENS[id] } })));
    if (url.pathname.startsWith("/seller-promotions")) { const p = PROMOCOES[url.pathname.split("/").pop()!]; return p ? Response.json(p) : new Response("{}", { status: 500 }); }
    if (url.pathname.includes("listing_prices")) { const p = Number(url.searchParams.get("price")); return Response.json({ sale_fee_amount: Math.round(p * 14) / 100, sale_fee_details: { percentage_fee: 14, fixed_fee: 0 } }); }
    return Response.json({ coverage: { all_country: { list_cost: 7 } } });
  });
});
const ler = async (q: string, x: { preco?: number; canal?: "full" | "agencias" } = {}) => { const r = await lerPromocoesDoRobo("t", { q, canal: x.canal ?? null, preco: x.preco ?? null }, AGORA); if (!r.ok) throw new Error(r.texto); return r.anuncios; };

describe("as promoções de um produto", () => {
  it("só os anúncios no ar, com a tarifa do preço e o frete dos pedidos", async () => {
    const [full, ag, ...resto] = await ler("caneca azul");
    expect(resto).toEqual([]);
    expect(full).toMatchObject({ mlb: "MLB1", nome: "Caneca Azul - Full", canal: "full", precoAtual: 21 });
    // 19,90 − tarifa 2,79 + ajuda de 5% de 22 − frete 2,50 − custo 10 − imposto 0,80.
    expect(full.promocoes[0]).toMatchObject({ nome: "Ofertas de março", conta: { recebe: 15.71, lucro: 4.91, certa: true } });
    expect(ag).toMatchObject({ mlb: "MLB3", nome: "Caneca Azul Agências" });
    // Fora da faixa dos pedidos (R$ 20) o frete vem da tabela do ML e é estimativa.
    expect(ag.promocoes[0].conta).toMatchObject({ preco: 18, certa: false });
    expect(ag.valem).toEqual([{ de: 22.3, ate: null }]);
    // A de R$ 19 para cima vale; abaixo de R$ 19 o envio da tabela (R$ 7) come a margem.
    expect(full.valem).toEqual([{ de: 19, ate: null }]);
  });
  it("um canal só", async () => { expect((await ler("caneca azul", { canal: "agencias" })).map((a) => a.mlb)).toEqual(["MLB3"]); });
  it("preço igual ao de uma oferta leva a ajuda do ML junto", async () => {
    const [full] = await ler("caneca azul", { preco: 19.9, canal: "full" });
    expect(full).toMatchObject({ promocaoPerguntada: "Ofertas de março", perguntado: { recebe: 15.71 } });
    const [outro] = await ler("caneca azul", { preco: 19.5, canal: "full" });
    expect(outro.promocaoPerguntada).toBeUndefined();
    expect(outro.perguntado!.recebe).toBe(14.27);
  });
  it("na faixa em que ele nunca vendeu, vale a venda do anúncio irmão, que vai na mesma caixa", async () => {
    const irmaos = await ler("jarra", { preco: 90 });
    expect(irmaos.map((a) => [a.mlb, a.perguntado!.partes.envio, a.perguntado!.certa])).toEqual([["MLB5", 16, true], ["MLB6", 16, true]]);
    // Abaixo de R$ 79 o envio cai de R$ 16 para R$ 9: os dois lados da virada valem.
    expect(irmaos[0].valem).toEqual([{ de: 84.7, ate: null }, { de: 75, ate: 78.9 }]);
  });
  it("sem custo cadastrado não inventa margem", async () => {
    const f = decidirPromocoes(await ler("prato fundo"));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ grupo: "conferir", titulo: "Falta o custo do produto" });
  });
  it("todos os anúncios, e de novo sem perguntar o que não muda", async () => {
    expect((await ler("")).map((a) => a.mlb)).toEqual(["MLB1", "MLB3", "MLB4", "MLB5", "MLB6"]);
    const antes = urls.length;
    await ler("");
    expect(urls.slice(antes)).toEqual(["/items/bulk"]);
  });
  it("o ML não respondeu as promoções: diz isso, e não que não tem", async () => {
    PROMOCOES.MLB3 = undefined;
    const [ag] = await ler("caneca azul", { canal: "agencias" });
    expect(ag.semLeitura).toBe(true);
  });
  it("conta desconectada", async () => {
    token.mockResolvedValue(null);
    expect(await lerPromocoesDoRobo("t", { q: "", canal: null, preco: null }, AGORA)).toMatchObject({ ok: false });
  });
});
