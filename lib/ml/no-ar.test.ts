import { beforeEach, describe, expect, it, vi } from "vitest";
import { gruposPraCorrigir } from "@/lib/domain/anuncio/no-ar";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** Um Mercado Livre de mentira: guarda as descrições e anota tudo que foi pedido. */
type Anuncio = { status: "active" | "paused"; texto: string | null; full?: boolean; catalogo?: boolean; produto?: string };
let noML: Record<string, Anuncio> = {};
const pedidos: string[] = [];
let aoTrocar: (mlb: string, texto: string) => Response | Error = () => Response.json({});
vi.mock("./fetch-ml", () => ({
  fetchML: async (url: string, init: RequestInit) => {
    const u = new URL(url), metodo = init.method ?? "GET", mlb = u.pathname.match(/^\/items\/(MLB\d+)\/description$/)?.[1];
    pedidos.push(`${metodo} ${u.pathname}`);
    if (u.pathname.endsWith("/items/search")) return Response.json({ results: Object.keys(noML).filter((id) => noML[id].status === u.searchParams.get("status")) });
    if (u.pathname === "/items/bulk") return Response.json(u.searchParams.get("ids")!.split(",").map((id) => ({ status_code: 200, body: { id, title: `Anúncio ${id}`, status: noML[id].status, permalink: "http://produto/x", thumbnail: "http://foto/x.jpg", catalog_listing: noML[id].catalogo ?? false, catalog_product_id: noML[id].produto ?? null, shipping: { logistic_type: noML[id].full ? "fulfillment" : "xd_drop_off" } } })));
    if (u.pathname === "/products/MLB17") return Response.json({ id: "MLB17", short_description: { type: "plaintext", content: "Texto do catálogo.\r\n" } });
    if (!mlb) return Response.json({}, { status: 404 });
    if (metodo === "GET") return noML[mlb].texto === null ? Response.json({}, { status: 500 }) : Response.json({ plain_text: noML[mlb].texto });
    const texto = (JSON.parse(String(init.body)) as { plain_text: string }).plain_text, r = aoTrocar(mlb, texto);
    if (r instanceof Error) throw r;
    if (r.ok) noML[mlb].texto = texto;
    return r;
  },
}));
const token = vi.fn(async () => "T" as string | null);
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: () => token() }));
vi.mock("./vendedor", () => ({ sellerIdAtual: async () => "77" }));

const { buscarConferencia, conferirNoAr, descricaoDeAgora, trocarDescricao, voltarDescricao } = await import("./no-ar");

const RUIM = "**Varal** dobrável", BOA = "Varal dobrável", DONO = "dono@x.com";
let banco = bancoDeMemoria({});
const trocas = () => pedidos.filter((p) => p.startsWith("PUT") || p.startsWith("POST"));

beforeEach(() => {
  pedidos.length = 0; banco = bancoDeMemoria({}); token.mockResolvedValue("T"); aoTrocar = () => Response.json({});
  noML = { MLB1: { status: "active", texto: RUIM, full: true }, MLB2: { status: "active", texto: `${RUIM}\r\n` }, MLB3: { status: "active", texto: BOA }, MLB4: { status: "paused", texto: "" }, MLB5: { status: "active", texto: "", catalogo: true } };
});

describe("conferir", () => {
  it("lê ativos e pausados, junta quem tem o mesmo texto e não escreve nada no ML", async () => {
    const c = await conferirNoAr(banco.db, DONO, 100);
    expect(c).toMatchObject({ em: 100, conferidos: 5, semLer: [] });
    // O catálogo sem descrição não é falta: a página é do Mercado Livre.
    expect(gruposPraCorrigir(c).map((g) => [g.anuncios.map((a) => [a.mlb, a.full]), g.achados[0].codigo])).toEqual([[[["MLB1", true], ["MLB2", false]], "descricao_marcacao"], [[["MLB4", false]], "descricao_vazia"]]);
    expect(trocas()).toEqual([]);
    expect(await buscarConferencia(banco.db)).toEqual(c);
    expect(c.anuncios[0]).toMatchObject({ miniatura: "https://foto/x.jpg", link: "https://produto/x" });
  });
  it("o que o ML não respondeu aparece como não lido, nunca como certo", async () => {
    noML.MLB1.texto = null;
    expect(await conferirNoAr(banco.db, DONO, 100)).toMatchObject({ conferidos: 4, semLer: ["MLB1"] });
    token.mockResolvedValue(null);
    await expect(conferirNoAr(banco.db, DONO, 101)).rejects.toThrow("desconectada");
  });
});

describe("trocar", () => {
  const trocar = (mlbs: string[], texto = BOA, antes = RUIM) => trocarDescricao(banco.db, { mlbs, antes, texto, por: DONO, agora: 200 });

  it("troca nos dois anúncios, tira da lista e guarda a volta", async () => {
    await conferirNoAr(banco.db, DONO, 100);
    const r = await trocar(["MLB1", "MLB2"]);
    expect(r.trocas).toEqual([{ mlb: "MLB1", ok: true }, { mlb: "MLB2", ok: true }]);
    expect([noML.MLB1.texto, noML.MLB2.texto]).toEqual([BOA, BOA]);
    expect(gruposPraCorrigir(r.conferencia!).map((g) => g.anuncios[0].mlb)).toEqual(["MLB4"]);
    expect(r.conferencia!.anuncios.find((a) => a.mlb === "MLB1")?.trocada).toEqual({ em: 200, por: DONO });
    expect((await banco.db.collection("auditLog").get()).docs.map((d) => d.data().entidadeLabel)).toEqual(["Anúncio MLB1", "Anúncio MLB2"]);

    const v = await voltarDescricao(banco.db, { mlb: "MLB1", por: DONO, agora: 300 });
    expect(noML.MLB1.texto).toBe(RUIM);
    expect(v.conferencia!.anuncios.find((a) => a.mlb === "MLB1")).toMatchObject({ trocada: null, achados: [{ codigo: "descricao_marcacao" }] });
    await expect(voltarDescricao(banco.db, { mlb: "MLB1", por: DONO, agora: 301 })).rejects.toThrow("texto de antes");
  });

  it("não passa por cima de quem mexeu no ML depois", async () => {
    noML.MLB1.texto = "Outro texto";
    const r = await trocar(["MLB1", "MLB2"]);
    expect(r.trocas).toEqual([{ mlb: "MLB1", ok: false, texto: expect.stringContaining("mudou depois") }, { mlb: "MLB2", ok: true }]);
    expect(noML.MLB1.texto).toBe("Outro texto");
    // E a volta também não passa por cima.
    noML.MLB2.texto = "Mexido de novo";
    await expect(voltarDescricao(banco.db, { mlb: "MLB2", por: DONO, agora: 300 })).rejects.toThrow("mudou de novo");
  });

  it("recusa mostra o pedaço do texto; o anúncio e a lista ficam como estavam", async () => {
    await conferirNoAr(banco.db, DONO, 100);
    aoTrocar = () => Response.json({ cause: [{ code: "item.description.type.invalid", references: ["plain_text[6]"] }] }, { status: 400 });
    const r = await trocar(["MLB1"]);
    expect(r.trocas[0]).toMatchObject({ ok: false, texto: expect.stringContaining('"Varal dobrável"') });
    expect(noML.MLB1.texto).toBe(RUIM);
    expect(gruposPraCorrigir(r.conferencia!)).toHaveLength(2);
  });

  it("segunda correção recusada: o texto original continua guardado pra voltar", async () => {
    await trocar(["MLB1"]);
    aoTrocar = () => Response.json({}, { status: 400 });
    expect((await trocar(["MLB1"], "Outra tentativa", BOA)).trocas[0].ok).toBe(false);
    aoTrocar = () => Response.json({});
    await voltarDescricao(banco.db, { mlb: "MLB1", por: DONO, agora: 300 });
    expect(noML.MLB1.texto).toBe(RUIM);
    // Primeira tentativa recusada não deixa volta nenhuma: nada foi trocado.
    aoTrocar = () => Response.json({}, { status: 400 });
    await trocar(["MLB2"]);
    await expect(voltarDescricao(banco.db, { mlb: "MLB2", por: DONO, agora: 301 })).rejects.toThrow("Não achei");
  });

  it("sem resposta: olha no anúncio antes de dizer que falhou", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 400 });
    aoTrocar = (mlb, texto) => { noML[mlb].texto = texto; return new Error("caiu"); };
    expect((await trocar(["MLB1"])).trocas).toEqual([{ mlb: "MLB1", ok: true }]);
    aoTrocar = () => new Error("caiu");
    expect((await trocar(["MLB2"])).trocas[0]).toMatchObject({ ok: false, texto: expect.stringContaining("continua a antiga") });
    // Nem a conferência respondeu: não dá pra afirmar nada, e o texto de antes fica guardado.
    aoTrocar = (mlb) => { noML[mlb].texto = null; return new Error("caiu"); };
    expect((await trocar(["MLB2"])).trocas[0]).toMatchObject({ ok: false, texto: expect.stringContaining("não deu pra ver") });
    expect((await banco.db.collection("anuncios_no_ar").doc("MLB2").get()).data()).toMatchObject({ depois: BOA });
    vi.useRealTimers();
  });

  it("anúncio que nunca teve descrição: cria", async () => {
    aoTrocar = (() => { let n = 0; return () => (n++ ? Response.json({}, { status: 201 }) : Response.json({}, { status: 404 })); })();
    expect((await trocar(["MLB4"], BOA, "")).trocas).toEqual([{ mlb: "MLB4", ok: true }]);
    expect(trocas()).toEqual(["PUT /items/MLB4/description", "POST /items/MLB4/description"]);
    expect(await descricaoDeAgora("MLB4")).toEqual({ texto: BOA, doCatalogo: "" });
  });

  it("sem descrição: parte do texto do catálogo, e depois não há pra onde voltar", async () => {
    noML.MLB4.produto = "MLB17";
    const c = await conferirNoAr(banco.db, DONO, 100);
    expect(c.anuncios.find((a) => a.mlb === "MLB4")).toMatchObject({ catalogo: "MLB17", achados: [{ nivel: "avisa", codigo: "descricao_vazia" }] });
    expect(await descricaoDeAgora("MLB4", "MLB17")).toEqual({ texto: "", doCatalogo: "Texto do catálogo." });
    // Produto que o catálogo não acha não derruba a janela.
    expect(await descricaoDeAgora("MLB4", "MLB18")).toEqual({ texto: "", doCatalogo: "" });
    // Quem já tem descrição não gasta a leitura do catálogo.
    pedidos.length = 0;
    await descricaoDeAgora("MLB3", "MLB17");
    expect(pedidos).toEqual(["GET /items/MLB3/description"]);
    const r = await trocar(["MLB4"], BOA, "");
    expect(r.conferencia!.anuncios.find((a) => a.mlb === "MLB4")?.trocada).toEqual({ em: 200, por: DONO, semAntes: true });
    await expect(voltarDescricao(banco.db, { mlb: "MLB4", por: DONO, agora: 300 })).rejects.toThrow("não tinha descrição");
    expect(noML.MLB4.texto).toBe(BOA);
  });
});
