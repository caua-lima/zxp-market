import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchML = vi.fn();
vi.mock("./fetch-ml", () => ({ fetchML: (...a: unknown[]) => fetchML(...a) }));
const token = vi.fn(async () => "T" as string | null);
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: () => token() }));
const { esquecerCategorias, lerCategoria, sugerirCategorias } = await import("./categorias");

const respostas: Record<string, unknown> = {
  "/sites/MLB/domain_discovery/search?limit=8&q=varal%20de%20janela": [{ category_id: "MLB10", category_name: "Varais", domain_name: "Varais de roupa" }, { category_id: "MLB10", category_name: "Varais" }, { category_id: "x" }],
  "/categories/MLB10": { id: "MLB10", name: "Varais", path_from_root: [{ name: "Casa" }, { name: "Varais" }], children_categories: [], settings: { max_title_length: 60, max_pictures_per_item: 12, listing_allowed: true, catalog_domain: "MLB-DRYING_RACKS" } },
  "/categories/MLB10/attributes": [{ id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" }],
  "/categories/MLB11": { name: "Casa", children_categories: [{ id: "MLB10" }], settings: {} }, "/categories/MLB11/attributes": [],
};
beforeEach(() => {
  esquecerCategorias(); fetchML.mockReset(); token.mockResolvedValue("T");
  fetchML.mockImplementation(async (url: string) => { const c = url.replace("https://api.mercadolibre.com", ""); return c in respostas ? Response.json(respostas[c]) : new Response("{}", { status: 404 }); });
});

describe("categorias do ML", () => {
  it("sugere sem repetir e guarda pra não perguntar duas vezes", async () => {
    expect(await sugerirCategorias(" varal  de janela ")).toEqual([{ id: "MLB10", nome: "Varais", dominio: "Varais de roupa" }]);
    await sugerirCategorias("Varal de janela");
    expect(fetchML).toHaveBeenCalledTimes(1);
    expect(await sugerirCategorias("a")).toEqual([]);
  });
  it("lê a ficha e o limite do título; categoria com filhas não recebe anúncio", async () => {
    expect(await lerCategoria("MLB10")).toMatchObject({ caminho: "Casa › Varais", limiteTitulo: 60, aceitaAnuncio: true, dominio: "MLB-DRYING_RACKS", ficha: { campos: [{ id: "BRAND", obrigatorio: true }] } });
    expect((await lerCategoria("MLB11")).aceitaAnuncio).toBe(false);
  });
  it("explica quando falha, e não guarda a falha", async () => {
    await expect(lerCategoria("MLB99")).rejects.toThrow("não achou esta categoria");
    await expect(lerCategoria("../users")).rejects.toThrow("não existe");
    token.mockResolvedValueOnce(null);
    await expect(sugerirCategorias("varal de janela")).rejects.toThrow("desconectada");
    expect(await sugerirCategorias("varal de janela")).toHaveLength(1);
  });
});
