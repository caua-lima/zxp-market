import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lerMudancas, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import type { Recusa } from "@/lib/anuncio-novo/banco";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** Um Mercado Livre de mentira com um anúncio só. Nada aqui sai da máquina. */
type Item = Record<string, unknown> & { pictures: { id: string; secure_url: string }[]; attributes: { id: string; name: string; value_name: string | null }[] };
let item: Item, texto: string, recusar: (metodo: string, caminho: string, corpo: Record<string, unknown>) => Response | Error | null;
const pedidos: { m: string; c: string; corpo: Record<string, unknown> }[] = [];
let subidas = 0;
vi.mock("./fetch-ml", () => ({
  fetchML: async (url: string, init: RequestInit) => {
    const u = new URL(url), m = init.method ?? "GET", c = u.pathname, corpo = init.body && !(init.body instanceof FormData) ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    pedidos.push({ m, c, corpo });
    const nao = recusar(m, c, corpo);
    if (nao instanceof Error) throw nao;
    if (nao) return nao;
    if (c === "/pictures/items/upload") return Response.json({ id: `NOVA${++subidas}` });
    if (c === "/categories/MLB1") return Response.json({ id: "MLB1", name: "Coadores", settings: { max_title_length: 60, max_pictures_per_item: 12 }, children_categories: [], path_from_root: [] });
    if (c === "/categories/MLB1/attributes") return Response.json([{ id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" }, { id: "MODEL", name: "Modelo", tags: { required: true }, value_type: "string" }, { id: "MATERIAL", name: "Material", tags: {}, value_type: "string" }, { id: "COLOR", name: "Cor", tags: { required: true }, value_type: "string" }]);
    if (c.endsWith("/description")) { if (m === "GET") return Response.json({ plain_text: texto }); texto = String(corpo.plain_text); return Response.json({}); }
    if (c === "/items/MLB9") {
      if (m === "PUT") {
        if (Array.isArray(corpo.pictures)) item.pictures = (corpo.pictures as { id: string }[]).map((p) => ({ id: p.id, secure_url: "" }));
        for (const a of (corpo.attributes ?? []) as { id: string; value_name: string | null }[]) { item.attributes = item.attributes.filter((x) => x.id !== a.id); if (a.value_name) item.attributes.push({ id: a.id, name: a.id, value_name: a.value_name }); }
        if (corpo.family_name) item.family_name = corpo.family_name;
      }
      return Response.json(item);
    }
    if (c.endsWith("/items/search")) return Response.json({ results: u.searchParams.get("status") === "active" ? ["MLB9", "MLB8"] : [] });
    if (c === "/items/bulk") return Response.json([{ body: { id: "MLB9", title: "Coador", status: "active" } }, { body: { id: "MLB8", title: "Do catálogo", status: "active", catalog_listing: true } }]);
    return Response.json({}, { status: 404 });
  },
}));
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: async () => "T" }));
vi.mock("./vendedor", () => ({ sellerIdAtual: async () => "77" }));
vi.mock("./chamar", async (original) => ({ ...(await original<typeof import("./chamar")>()), esperar: async () => {} }));

const { aplicarNoML, esquecerLista, lerDeNovo, listarPraRefazer, trazerDoML, voltarNoML } = await import("./refazer");
const { buscarImagem, buscarRascunho, gravarMudancas, guardarVersao, removerImagem } = await import("@/lib/anuncio-novo/banco");
const { esquecerCategorias } = await import("./categorias");

/** O menor cabeçalho de PNG que diz o tamanho. */
const png = (l: number, a: number) => { const b = new Uint8Array(40); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); new DataView(b.buffer).setUint32(16, l); new DataView(b.buffer).setUint32(20, a); return b; };
const DONO = "dono@x.com", imagem = { mime: "image/jpeg" as const, largura: 1200, altura: 1536 };
let banco = bancoDeMemoria({}), baixadas: string[] = [];
const escritas = () => pedidos.filter((p) => p.m !== "GET").map((p) => `${p.m} ${p.c}`);
const certo = <T extends object>(v: T): Exclude<T, Recusa> => { if ("recusa" in v) throw new Error(String(v.recusa)); return v as Exclude<T, Recusa>; };
const mudar = async (id: string, m: object) => certo(await gravarMudancas(banco.db, id, lerMudancas(m, { preco: false }), DONO, 2));
const reler = async (id: string) => (await buscarRascunho(banco.db, id)) as Rascunho;

beforeEach(() => {
  pedidos.length = 0; subidas = 0; baixadas = []; recusar = () => null; esquecerLista(); esquecerCategorias(); banco = bancoDeMemoria({});
  texto = "Coador bom.\nAltura: __ cm";
  item = {
    id: "MLB9", seller_id: 77, title: "Coador De Café Pano Preto", family_name: "Coador De Café Pano", status: "active", sold_quantity: 12, category_id: "MLB1", permalink: "http://produto/x", variations: [],
    pictures: [{ id: "F1", secure_url: "https://http2.mlstatic.com/D_F1-O.jpg" }, { id: "F2", secure_url: "https://http2.mlstatic.com/D_F2-O.jpg" }, { id: "FOTO3", secure_url: "https://http2.mlstatic.com/D_FOTO3-O.jpg" }].map((p) => ({ ...p, id: p.id.padEnd(5, "0") })),
    attributes: [{ id: "BRAND", name: "Marca", value_name: "Casa" }, { id: "MODEL", name: "Modelo", value_name: "coador pano" }, { id: "MATERIAL", name: "Material", value_name: "Algodão" }, { id: "GTIN", name: "GTIN", value_name: "123" }],
  };
  vi.stubGlobal("fetch", async (url: string) => { baixadas.push(url); return new Response(png(1000, 1200)); });
});
afterEach(() => { vi.unstubAllGlobals(); });

const trazer = () => trazerDoML(banco.db, "MLB9", DONO, 1);
/** Capa boa, segunda foto ruim, e uma imagem nova no lugar dela. */
async function preparado(): Promise<Rascunho> {
  const r = await trazer(), [a, b, c] = r.refaz!.fotos;
  await mudar(r.id, { avaliacao: [{ foto: a.id, n: 1, boa: true }, { foto: b.id, n: 2, boa: false }, { foto: c.id, n: 0 }], descricaoLivre: "Coador de pano que não deixa pó.\n\nBENEFÍCIOS:\n- Lava fácil", modeloLivre: "filtro reutilizável cozinha", dados: r.dados.map((d) => ({ ...d, situacao: "confirmado", valor: "Algodão cru" })) });
  certo(await guardarVersao(banco.db, await reler(r.id), 2, { bytes: png(1200, 1536), imagem, origem: "gerada", por: DONO, agora: 3 }));
  return reler(r.id);
}

describe("trazer", () => {
  it("lista só o que dá pra refazer, e guarda a lista", async () => {
    expect((await listarPraRefazer(1)).map((a) => a.mlb)).toEqual(["MLB9"]);
    const antes = pedidos.length;
    await listarPraRefazer(2);
    expect(pedidos).toHaveLength(antes);
  });
  it("copia o anúncio pro rascunho sem escrever nada no ML", async () => {
    const r = await trazer();
    expect(r).toMatchObject({ produto: { nome: "Coador De Café Pano Preto", marca: "Casa" }, titulo: "Coador De Café Pano", categoria: { id: "MLB1" }, dados: [{ atributo: "MATERIAL", valor: "Algodão", situacao: "a_confirmar", origem: "anuncio" }], refaz: { mlb: "MLB9", vendeu: true, link: "https://produto/x" } });
    expect(r.refaz!.original.fotos).toEqual(["F1000", "F2000", "FOTO3"]);
    expect(r.fotoPrincipal).toBe(r.refaz!.fotos[0].id);
    expect(Object.values(r.imagens).some((s) => s.escolhida)).toBe(false); // sem avaliar, nenhuma vai sozinha
    expect(baixadas[0]).toBe("https://http2.mlstatic.com/D_F1000-F.jpg");
    expect(escritas()).toEqual([]);
  });
  it("não traz anúncio de outra loja, de catálogo, com variações ou encerrado", async () => {
    for (const [m, diz] of [[{ seller_id: 1 }, "não é da sua loja"], [{ catalog_listing: true }, "catálogo"], [{ variations: [{}] }, "variações"], [{ status: "closed" }, "encerrado"]] as const) {
      const antes = { ...item }; Object.assign(item, m);
      await expect(trazer()).rejects.toThrow(diz);
      item = { ...antes, catalog_listing: false } as Item;
    }
    expect((await banco.db.collection("anuncios_novos").get()).docs).toHaveLength(0);
  });
  it("foto que não baixa: para tudo, sem rascunho pela metade", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 500 }));
    await expect(trazer()).rejects.toThrow("foto 1");
    expect((await banco.db.collection("anuncios_novos").get()).docs).toHaveLength(0);
  });
});

describe("aplicar", () => {
  it("a foto boa fica com o código dela, a nova sobe, e o título de quem já vendeu não muda", async () => {
    const r = await preparado(), nova = r.imagens[2].escolhida;
    const s = certo(await aplicarNoML(banco.db, r.id, ["fotos", "descricao", "ficha", "titulo"], DONO, 10));
    expect(s.partes).toEqual([{ parte: "fotos", ok: true }, { parte: "descricao", ok: true }, { parte: "ficha", ok: true }, { parte: "titulo", ok: false, texto: expect.stringContaining("já vendeu") }]);
    expect(item.pictures.map((p) => p.id)).toEqual(["F1000", "NOVA1"]);
    expect(texto).toContain("não deixa pó");
    expect(item.attributes).toEqual(expect.arrayContaining([expect.objectContaining({ id: "MATERIAL", value_name: "Algodão cru" }), expect.objectContaining({ id: "MODEL", value_name: "filtro reutilizável cozinha" }), expect.objectContaining({ id: "GTIN", value_name: "123" })]));
    // Marca, código de barras, preço e estoque nunca vão no pedido.
    const corpo = JSON.stringify(pedidos.filter((p) => p.m === "PUT").map((p) => p.corpo));
    for (const nao of ["BRAND", "GTIN", "price", "quantity", "status"]) expect(corpo).not.toContain(nao);
    expect(s.anuncio.refaz).toMatchObject({ aplicado: { partes: ["fotos", "descricao", "ficha"] }, enviadas: { [nova]: "NOVA1" }, aplicando: null, original: { fotos: ["F1000", "F2000", "FOTO3"] } });
    expect((await banco.db.collection("auditLog").get()).docs[0].data().detalhe).toBe("refeito pelo Criar anúncio: fotos, descrição, ficha (com o campo modelo)");
  });
  it("só a parte escolhida muda", async () => {
    const r = await preparado();
    await aplicarNoML(banco.db, r.id, ["descricao"], DONO, 10);
    expect(escritas()).toEqual(["PUT /items/MLB9/description"]);
  });
  it("mudou no ML depois de abrir: não passa por cima, e ler de novo libera", async () => {
    const r = await preparado();
    texto = "Alguém escreveu outra"; item.pictures = item.pictures.slice(0, 2);
    const s = certo(await aplicarNoML(banco.db, r.id, ["fotos", "descricao"], DONO, 10));
    expect(s.partes.every((p) => !p.ok && p.texto!.includes("Ler o anúncio de novo"))).toBe(true);
    expect(escritas()).toEqual([]);
    const novo = certo(await lerDeNovo(banco.db, r.id, DONO, 11));
    expect(novo.refaz!.original.descricao).toBe("Alguém escreveu outra");
    expect(novo.descricaoLivre).toBe(r.descricaoLivre);
    expect(certo(await aplicarNoML(banco.db, r.id, ["fotos", "descricao"], DONO, 12)).partes.every((p) => p.ok)).toBe(true);
  });
  it("uma imagem que não sobe não troca foto nenhuma, e o resto segue", async () => {
    const r = await preparado();
    recusar = (_, c) => (c === "/pictures/items/upload" ? Response.json({}, { status: 400 }) : null);
    const s = certo(await aplicarNoML(banco.db, r.id, ["fotos", "descricao"], DONO, 10));
    expect(s.partes.map((p) => p.ok)).toEqual([false, true]);
    expect(item.pictures).toHaveLength(3);
    expect(s.anuncio.refaz!.aplicado!.partes).toEqual(["descricao"]);
  });
  it("sem resposta: olha se entrou antes de dizer que falhou", async () => {
    const r = await preparado();
    recusar = (m, c, corpo) => { if (m !== "PUT" || !corpo.pictures) return null; item.pictures = (corpo.pictures as { id: string }[]).map((p) => ({ id: p.id, secure_url: "" })); return new Error("caiu"); };
    expect(certo(await aplicarNoML(banco.db, r.id, ["fotos"], DONO, 10)).partes).toEqual([{ parte: "fotos", ok: true }]);
    item.pictures = ["F1000", "F2000", "FOTO3"].map((id) => ({ id, secure_url: "" }));
    const outro = await preparado();
    recusar = (m, _, corpo) => (m === "PUT" && corpo.attributes ? new Error("caiu") : null);
    expect(certo(await aplicarNoML(banco.db, outro.id, ["ficha"], DONO, 10)).partes[0]).toMatchObject({ ok: false });
  });
  it("sem capa não troca as fotos; rascunho mexido depois de comparar é recusado; e só um clique por vez", async () => {
    const r = await trazer();
    expect(certo(await aplicarNoML(banco.db, r.id, ["fotos"], DONO, 10)).partes[0]).toMatchObject({ ok: false, texto: expect.stringContaining("capa") });
    expect(await aplicarNoML(banco.db, r.id, ["fotos"], DONO, 10, 1)).toEqual({ recusa: "mudou" });
    await banco.db.collection("anuncios_novos").doc(r.id).update({ "refaz.aplicando": { desde: 20, por: DONO } });
    expect(await aplicarNoML(banco.db, r.id, ["fotos"], DONO, 21)).toEqual({ recusa: "aplicando" });
  });
  it("sem venda nenhuma, o título também troca", async () => {
    item.sold_quantity = 0;
    const r = await trazer();
    await mudar(r.id, { titulo: "Coador De Pano Reutilizável" });
    expect(certo(await aplicarNoML(banco.db, r.id, ["titulo"], DONO, 10)).partes).toEqual([{ parte: "titulo", ok: true }]);
    expect(item.family_name).toBe("Coador De Pano Reutilizável");
  });
});

describe("voltar ao que era", () => {
  it("devolve as fotos, o texto e a ficha de antes", async () => {
    const r = await preparado(), antes = structuredClone(item), textoAntes = texto;
    await aplicarNoML(banco.db, r.id, ["fotos", "descricao", "ficha"], DONO, 10);
    const s = certo(await voltarNoML(banco.db, r.id, DONO, 20));
    expect(s.partes.every((p) => p.ok)).toBe(true);
    expect(item.pictures.map((p) => p.id)).toEqual(antes.pictures.map((p) => p.id));
    expect(texto).toBe(textoAntes);
    expect(Object.fromEntries(item.attributes.map((a) => [a.id, a.value_name]))).toEqual(Object.fromEntries(antes.attributes.map((a) => [a.id, a.value_name])));
    expect(s.anuncio.refaz!.aplicado).toBeNull();
  });
  it("se o ML já apagou as antigas, sobem as que o Dash guardou", async () => {
    const r = await preparado();
    await aplicarNoML(banco.db, r.id, ["fotos"], DONO, 10);
    recusar = (m, _, corpo) => (m === "PUT" && (corpo.pictures as { id: string }[] | undefined)?.some((p) => p.id === "F2000") ? Response.json({ message: "picture not found" }, { status: 400 }) : null);
    expect(certo(await voltarNoML(banco.db, r.id, DONO, 20)).partes).toEqual([{ parte: "fotos", ok: true }]);
    expect(item.pictures.map((p) => p.id)).toEqual(["NOVA2", "NOVA3", "NOVA4"]);
  });
  it("tirar a foto do ar da lista de fotos reais não apaga a cópia de segurança", async () => {
    const r = await trazer();
    await removerImagem(banco.db, r, r.fotoPrincipal, DONO, 5);
    expect((await reler(r.id)).fotos).toEqual([]);
    expect(await buscarImagem(banco.db, r.fotoPrincipal)).not.toBeNull();
  });
});
