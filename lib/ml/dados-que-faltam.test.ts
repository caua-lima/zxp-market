import { beforeEach, describe, expect, it, vi } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** Um Mercado Livre de mentira: anúncios, produtos do catálogo e a busca. */
type Item = { titulo: string; atributos?: Record<string, string>; pacote?: string; texto?: string; catalogo?: string; codigo?: string };
let itens: Record<string, Item> = {}, produtos: Record<string, { nome: string; atributos?: Record<string, string>; texto?: string; codigo?: string }> = {}, fora = false;
const pedidos: string[] = [], buscas: string[] = [];
const comoML = (a: Record<string, string> = {}) => Object.entries(a).map(([name, value_name], i) => ({ id: `A${i}`, name, value_name }));
vi.mock("./fetch-ml", () => ({
  fetchML: async (url: string, init: RequestInit) => {
    const u = new URL(url);
    pedidos.push(`${init.method ?? "GET"} ${u.pathname}`);
    if (u.pathname === "/products/search") buscas.push(`${u.searchParams.get("q") ?? "código"}${u.searchParams.get("domain_id") ? " | na categoria" : ""}`);
    if (fora) return Response.json({}, { status: 500 });
    if (u.pathname === "/items/bulk") return Response.json(u.searchParams.get("ids")!.split(",").filter((id) => itens[id]).map((id) => ({ status_code: 200, body: { id, title: itens[id].titulo, permalink: `http://produto/${id}`, domain_id: "MLB-X", catalog_product_id: itens[id].catalogo ?? null, attributes: [...comoML(itens[id].atributos), ...(itens[id].pacote ? [{ id: "SELLER_PACKAGE_WEIGHT", name: "Peso da embalagem", value_name: itens[id].pacote }] : []), ...(itens[id].codigo ? [{ id: "GTIN", name: "Código universal de produto", value_name: itens[id].codigo }] : []), { id: "SELLER_SKU", name: "SKU", value_name: "COADOR-1" }] } })));
    if (u.pathname === "/products/search") return Response.json({ results: Object.entries(produtos).filter(([, p]) => !u.searchParams.get("product_identifier") || p.codigo === u.searchParams.get("product_identifier")).map(([id, p]) => ({ id, name: p.nome, attributes: comoML(p.atributos) })) });
    const p = produtos[u.pathname.split("/")[2]];
    if (u.pathname.startsWith("/products/") && p) return Response.json({ id: u.pathname.split("/")[2], name: p.nome, attributes: comoML(p.atributos), short_description: { content: p.texto ?? "" } });
    const mlb = u.pathname.match(/^\/items\/(MLB\d+)\/description$/)?.[1];
    return mlb ? Response.json({ plain_text: itens[mlb]?.texto ?? "" }) : Response.json({}, { status: 404 });
  },
}));
const token = vi.fn(async () => "T" as string | null);
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: () => token() }));
vi.mock("./vendedor", () => ({ sellerIdAtual: async () => "77" }));

const { dadosGuardados, fichasParaAnuncioNovo, procurarDados } = await import("./dados-que-faltam");

const TEXTO = "ESPECIFICAÇÕES\n\n- Material: [CONFIRMAR: material]\n- Altura: [CONFIRMAR: medida]\n- Peso: [CONFIRMAR: peso]";
const TITULO = "Filtro Coador De Café Inox 104";
let banco = bancoDeMemoria({});
const procurar = (irmaos: string[] = []) => procurarDados(banco.db, { mlbs: ["MLB1"], irmaos, texto: TEXTO, por: "dono@x.com", agora: 100 });
const valores = (d: { dados: ({ valor: string; origem: string } | null)[] }) => d.dados.map((x) => (x ? `${x.origem}: ${x.valor}` : null));

beforeEach(() => { pedidos.length = 0; buscas.length = 0; fora = false; banco = bancoDeMemoria({}); token.mockResolvedValue("T"); produtos = {}; itens = { MLB1: { titulo: TITULO, atributos: { Material: "Aço inoxidável" }, pacote: "350 g" } }; });

describe("procurar os dados que faltam", () => {
  it("a ficha e os outros anúncios do produto respondem primeiro, sem ir atrás de parecidos", async () => {
    itens.MLB2 = { titulo: "Coador irmão", texto: "- Altura: 9 cm\n- Peso: 90 g" };
    const d = await procurar(["MLB1", "MLB2"]);
    expect(valores(d)).toEqual(["ficha: Aço inoxidável", "loja: 9 cm", "loja: 90 g"]);
    expect(d.dados[1]).toMatchObject({ aproximado: false, fonte: "Coador irmão (MLB2)", link: "https://produto/MLB2" });
    expect(pedidos).toEqual(["GET /items/bulk", "GET /items/MLB2/description"]);
  });
  it("depois vêm o catálogo, os parecidos e, só pro peso, o pacote", async () => {
    itens.MLB1.catalogo = "MLB900";
    produtos = {
      MLB900: { nome: "Coador do catálogo" }, MLB901: { nome: "Coador Café Inox 104 Dourado", atributos: { Altura: "9.5 cm" } }, MLB902: { nome: "Coador Café Inox 104 Prata", texto: "Altura: 9,5 cm" },
      MLB903: { nome: "Coador Café Inox 103", atributos: { Altura: "8 cm" } }, MLB904: { nome: "Cafeteira Elétrica 104", atributos: { Altura: "30 cm" } },
    };
    const d = await procurar();
    expect(valores(d)).toEqual(["ficha: Aço inoxidável", "parecidos: 9,5 cm", "pacote: 350 g com a embalagem"]);
    expect(d.dados[1]).toMatchObject({ aproximado: true, fonte: "2 produtos parecidos", link: "https://www.mercadolivre.com.br/p/MLB901" });
    // O 103 vai marcado, porque a altura dele é outra. A cafeteira nem entra.
    expect(d.fontes.filter((f) => f.origem === "parecidos").map((f) => [f.nome, f.outroTamanho])).toEqual([["Coador Café Inox 104 Dourado", undefined], ["Coador Café Inox 104 Prata", undefined], ["Coador Café Inox 103", true]]);
    expect(buscas).toEqual([`${TITULO} | na categoria`, "Filtro Coador Café Inox 104 | na categoria", "Filtro Coador Café Inox 104"]);
    expect(pedidos.every((p) => p.startsWith("GET "))).toBe(true);
    expect(pedidos.length).toBeLessThanOrEqual(13);
  });
  it("o código de barras acha o mesmo produto; se o nome não bate, não é ele", async () => {
    itens.MLB1.codigo = "7890000000017";
    produtos = { MLB950: { nome: "Filtro de Café Permanente", atributos: { Altura: "9 cm", Peso: "85 g" }, codigo: "7890000000017" } };
    expect((await procurar()).dados.slice(1)).toEqual([{ valor: "9 cm", origem: "catalogo", aproximado: false, fonte: "Filtro de Café Permanente", link: "https://www.mercadolivre.com.br/p/MLB950" }, expect.objectContaining({ valor: "85 g", origem: "catalogo" })]);
    produtos.MLB950.nome = "Capa de Celular";
    const d = await procurar();
    expect(valores(d).slice(1)).toEqual([null, "pacote: 350 g com a embalagem"]);
    expect(d.vistos).toEqual(["Capa de Celular"]);
    expect(JSON.stringify(d.fontes)).not.toContain("COADOR-1");
  });
  it("guarda pelo texto: abrir de novo não procura outra vez, e texto mudado procura", async () => {
    await procurar();
    pedidos.length = 0;
    expect(valores((await dadosGuardados(banco.db, `${TEXTO}\r\n`, 200))!)[0]).toBe("ficha: Aço inoxidável");
    // Falta a altura: semanas depois vale olhar de novo.
    expect(await dadosGuardados(banco.db, TEXTO)).toBeNull();
    expect(await dadosGuardados(banco.db, `${TEXTO}\n- Cor: [CONFIRMAR: cor]`)).toBeNull();
    expect(await dadosGuardados(banco.db, "Texto sem nada faltando")).toBeNull();
    expect(pedidos).toEqual([]);
  });
  it("sem resposta do ML não guarda um vazio, e conta desconectada diz o que fazer", async () => {
    fora = true;
    expect(valores(await procurar())).toEqual([null, null, null]);
    expect(await dadosGuardados(banco.db, TEXTO)).toBeNull();
    token.mockResolvedValue(null);
    await expect(procurar()).rejects.toThrow("desconectada");
  });
});

describe("as fichas pra um anúncio novo", () => {
  const novo = (gtin = "") => fichasParaAnuncioNovo({ nome: TITULO, dominio: "MLB-X", gtin });
  it("vêm da busca, sem abrir produto por produto, e o de outro tamanho vai marcado", async () => {
    produtos = { MLB901: { nome: "Coador Café Inox 104 Dourado", atributos: { Altura: "9.5 cm" } }, MLB903: { nome: "Coador Café Inox 103", atributos: { Altura: "8 cm" } }, MLB904: { nome: "Cafeteira Elétrica 104" } };
    expect(await novo()).toEqual([
      { origem: "parecidos", nome: "Coador Café Inox 104 Dourado", link: "https://www.mercadolivre.com.br/p/MLB901", atributos: [{ nome: "Altura", valor: "9.5 cm" }] },
      { origem: "parecidos", nome: "Coador Café Inox 103", link: "https://www.mercadolivre.com.br/p/MLB903", outroTamanho: true, atributos: [{ nome: "Altura", valor: "8 cm" }] },
    ]);
    expect(new Set(pedidos)).toEqual(new Set(["GET /products/search"]));
    expect(pedidos.length).toBeLessThanOrEqual(4);
  });
  it("o do código de barras vem na frente e não se repete; se o nome não bate, não é ele", async () => {
    produtos = { MLB950: { nome: "Coador Café Inox 104 Família", codigo: "7890000000017" } };
    expect((await novo("7890000000017")).map((f) => [f.origem, f.nome])).toEqual([["catalogo", "Coador Café Inox 104 Família"]]);
    produtos.MLB950.nome = "Capa de Celular";
    expect(await novo("7890000000017")).toEqual([]);
  });
  it("conta desconectada diz o que fazer", async () => { token.mockResolvedValue(null); await expect(novo()).rejects.toThrow("desconectada"); });
});
