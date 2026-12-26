import { beforeEach, describe, expect, it, vi } from "vitest";
import { acharPrecoMinimo } from "@/lib/domain/anuncio/preco";
import { lerRascunho } from "@/lib/domain/anuncio/rascunho";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

const fetchML = vi.fn();
vi.mock("./fetch-ml", () => ({ fetchML: (...a: unknown[]) => fetchML(...a) }));
const token = vi.fn(async () => "T" as string | null);
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: () => token() }));
vi.mock("./vendedor", () => ({ sellerIdAtual: async () => "77" }));
const { abrirCustos, esquecerPrecos } = await import("./custos-anuncio");

const AGORA = Date.parse("2026-12-25T15:00:00Z");
const banco = bancoDeMemoria({ estoque: {
  a: { name: "Garrafa", sku: "GAR", canal: "full", custoMedio: 20, imposto: "6", ativo: true },
  b: { name: "Garrafa Agências", sku: "GAR-AG", canal: "agencias", custo: "21", imposto: "6", ativo: true },
  c: { name: "Sem custo", sku: "SC", custo: "", imposto: "6", ativo: true },
} });
const r = (extra: object = {}) => lerRascunho("r", { categoria: { id: "MLB1", nome: "x" }, pacote: { altura: 8, largura: 9, comprimento: 26, peso: 350 }, skus: { full: "GAR", agencias: "GAR-AG" }, ...extra });
const urls: URL[] = [];
beforeEach(() => {
  esquecerPrecos(); urls.length = 0; token.mockResolvedValue("T"); fetchML.mockReset();
  fetchML.mockImplementation(async (u: string) => {
    const url = new URL(u); urls.push(url);
    if (url.pathname.includes("listing_prices")) { const p = Number(url.searchParams.get("price")); return Response.json({ listing_type_id: "gold_special", sale_fee_amount: Math.round(p * 14) / 100, sale_fee_details: { percentage_fee: 14, fixed_fee: 0 } }); }
    return Response.json({ coverage: { all_country: { list_cost: url.searchParams.get("free_shipping") === "true" ? 20 : 6 } } });
  });
});

describe("abrirCustos", () => {
  it("cada canal com a logística, o custo e o SKU dele", async () => {
    const custos = await abrirCustos(banco.db, r(), { canais: ["full", "agencias"], tipo: "gold_special" }, AGORA);
    expect(await custos("full", 100)).toEqual({ canal: "full", comissao: 14, comissaoPct: 14, comissaoFixa: 0, frete: 20, custo: 20, impostoPct: 6, produto: "Garrafa" });
    expect(await custos("agencias", 50)).toMatchObject({ comissao: 7, frete: 6, custo: 21, produto: "Garrafa Agências" });
    const frete = urls.find((u) => u.pathname.includes("shipping_options"))!;
    expect(frete.pathname).toBe("/users/77/shipping_options/free");
    expect(Object.fromEntries(frete.searchParams)).toMatchObject({ dimensions: "8x9x26,350", logistic_type: "fulfillment", item_price: "100", free_shipping: "true" });
  });
  it("o mesmo preço não pergunta duas vezes; achar o mínimo faz poucas perguntas", async () => {
    const custos = await abrirCustos(banco.db, r(), { canais: ["full"], tipo: "gold_special" }, AGORA);
    await custos("full", 100); await custos("full", 100);
    expect(fetchML).toHaveBeenCalledTimes(2);
    expect(await acharPrecoMinimo(10, (p) => custos("full", p))).toBe(37.9); // (20 + 6) / 0,7 = 37,15
    expect(fetchML.mock.calls.length).toBeLessThanOrEqual(6);
  });
  it("custo digitado vale mais; produto fora do Estoque usa o imposto dos outros", async () => {
    const digitado = await abrirCustos(banco.db, r(), { canais: ["full"], tipo: "gold_special", custo: 33 }, AGORA);
    expect(await digitado("full", 100)).toMatchObject({ custo: 33, produto: "" });
    const novo = await abrirCustos(banco.db, r({ skus: { full: "NAO-EXISTE" } }), { canais: ["full"], tipo: "gold_special" }, AGORA);
    expect(await novo("full", 100)).toMatchObject({ custo: null, impostoPct: 6 });
    const sem = await abrirCustos(banco.db, r({ skus: { full: "SC" } }), { canais: ["full"], tipo: "gold_special" }, AGORA);
    expect(await sem("full", 100)).toMatchObject({ custo: null, produto: "Sem custo" });
  });
  it("sem o pacote ou sem resposta do frete, diz que não sabe em vez de zero", async () => {
    const custos = await abrirCustos(banco.db, r({ pacote: null }), { canais: ["full"], tipo: "gold_special" }, AGORA);
    expect((await custos("full", 100)).frete).toBeNull();
    await expect(abrirCustos(banco.db, r({ categoria: null }), { canais: ["full"], tipo: "gold_special" }, AGORA)).rejects.toThrow("Escolha a categoria");
    token.mockResolvedValue(null);
    await expect(abrirCustos(banco.db, r(), { canais: ["full"], tipo: "gold_special" }, AGORA)).rejects.toThrow("desconectada");
  });
  it("comissão sem resposta é erro, não comissão zero", async () => {
    fetchML.mockResolvedValue(new Response("{}", { status: 500 }));
    const custos = await abrirCustos(banco.db, r(), { canais: ["full"], tipo: "gold_special" }, AGORA);
    await expect(custos("full", 100)).rejects.toThrow("não informou a comissão");
  });
});
