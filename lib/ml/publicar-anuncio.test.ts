import { beforeEach, describe, expect, it, vi } from "vitest";
import { lerFicha } from "@/lib/domain/anuncio/ficha";
import { lerMudancas, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** Um Mercado Livre de mentira: guarda tudo que receberia e responde o que o teste mandar. */
type Pedido = { method: string; caminho: string; corpo: unknown };
const pedidos: Pedido[] = [];
let respostas: Record<string, (p: Pedido) => Response | Error> = {};
vi.mock("./fetch-ml", () => ({
  fetchML: async (url: string, init: RequestInit) => {
    const p = { method: init.method ?? "GET", caminho: url.replace("https://api.mercadolibre.com", "").split("?")[0], corpo: init.body instanceof FormData ? init.body : init.body ? JSON.parse(String(init.body)) : null };
    pedidos.push(p);
    const r = respostas[`${p.method} ${p.caminho}`]?.(p) ?? Response.json({}, { status: 200 });
    if (r instanceof Error) throw r;
    return r;
  },
}));
const token = vi.fn(async () => "T" as string | null);
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: () => token() }));
vi.mock("./vendedor", () => ({ sellerIdAtual: async () => "77" }));

const { conferirNoML, publicarNoML } = await import("./publicar-anuncio");
const { buscarRascunho, criarRascunho, gravarMudancas, guardarVersao } = await import("@/lib/anuncio-novo/banco");

const ficha = lerFicha([{ id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" }, { id: "MODEL", name: "Modelo", tags: { required: true }, value_type: "string" }]);
const categoria = { id: "MLB1", nome: "Garrafas", caminho: "", limiteTitulo: 60, maxFotos: 12, aceitaAnuncio: true, dominio: "", ficha };
const DONO = "dono@x.com";
let banco = bancoDeMemoria({});

async function pronto(canais: string[] = ["full", "agencias"]): Promise<Rascunho> {
  const r = await criarRascunho(banco.db, {
    produto: { nome: "Garrafa", marca: "Marca" }, categoria: { id: "MLB1", nome: "Garrafas" }, pacote: { altura: 8, largura: 8, comprimento: 26, peso: 350 }, titulo: "Garrafa Térmica Inox", titulo2: "Squeeze Térmico Inox",
    palavras: ["cantil", "academia"], descricao: { abertura: "Água gelada", apresentacao: "Leve." }, preco: { venda: 90, desconto: 0, tipo: "gold_special" }, canais, skus: { full: "GAR", agencias: "GAR-AG" },
  }, DONO, 1);
  for (const n of [2, 1] as const) await guardarVersao(banco.db, r, n, { bytes: new Uint8Array([n]), imagem: { mime: "image/jpeg", largura: 1200, altura: 1536 }, origem: "gerada", por: DONO, agora: n });
  return (await buscarRascunho(banco.db, r.id)) as Rascunho;
}
const feitos = (m: string) => pedidos.filter((p) => `${p.method} ${p.caminho}` === m);
const estoque = async (id: string) => (await banco.db.collection("estoque").doc(id).get()).data()!;

beforeEach(() => {
  pedidos.length = 0; token.mockResolvedValue("T");
  banco = bancoDeMemoria({ estoque: { a: { name: "Garrafa", sku: "GAR", canal: "full", mlb: "MLB900" }, b: { name: "Garrafa Agências", sku: "GAR-AG", canal: "agencias", mlbs: ["MLB901"] } } });
  let foto = 0, anuncio = 0;
  respostas = {
    "GET /users/77": () => Response.json({ tags: ["normal", "user_product_seller"] }),
    "POST /pictures/items/upload": () => Response.json({ id: `FOTO${++foto}` }),
    "POST /items/validate": () => new Response(null, { status: 204 }),
    "POST /items": (p) => { const c = p.corpo as { family_name: string; attributes: object[] }; anuncio++; return Response.json({ id: `MLB10${anuncio}`, title: c.family_name, permalink: `http://produto.mercadolivre.com.br/MLB-10${anuncio}`, user_product_id: `MLBU${anuncio}`, status: "paused", attributes: c.attributes }, { status: 201 }); },
  };
});

describe("publicar pausado", () => {
  it("cria um anúncio por canal, com estoque zero, e liga cada um ao Estoque", async () => {
    const r = await pronto();
    const saida = await publicarNoML(banco.db, r.id, categoria, DONO);
    if ("recusa" in saida) throw new Error("recusou");
    const criados = feitos("POST /items").map((p) => p.corpo as Record<string, unknown>);
    expect(criados.map((c) => [c.family_name, c.available_quantity, (c.pictures as unknown[]).length])).toEqual([["Garrafa Térmica Inox", 0, 2], ["Squeeze Térmico Inox", 0, 2]]);
    expect(feitos("POST /pictures/items/upload")).toHaveLength(2); // as mesmas imagens servem aos dois
    expect(saida.anuncio).toMatchObject({ situacao: "publicado", publicando: null, publicacoes: [{ canal: "full", mlb: "MLB101", link: "https://produto.mercadolivre.com.br/MLB-101", avisos: [] }, { canal: "agencias", mlb: "MLB102" }] });
    expect(feitos("POST /items/MLB101/description")[0].corpo).toMatchObject({ plain_text: expect.stringContaining("Água gelada") });
    // O cadastro antigo só tinha `mlb`: o anúncio velho continua ligado.
    expect((await estoque("a")).mlbs).toEqual(["MLB900", "MLB101"]);
    expect((await estoque("b")).mlbs).toEqual(["MLB901", "MLB102"]);
    expect((await banco.db.collection("auditLog").get()).docs).toHaveLength(2);
    expect(feitos("PUT /items/MLB101")).toHaveLength(0);
  });

  it("sem resposta ao criar: para, fica em dúvida e não cria de novo sozinho", async () => {
    const r = await pronto();
    respostas["POST /items"] = () => new Error("caiu");
    const saida = await publicarNoML(banco.db, r.id, categoria, DONO);
    expect(saida).toMatchObject({ geral: { codigo: "em_duvida" }, anuncio: { situacao: "montando" } });
    expect(feitos("POST /items")).toHaveLength(1);
    expect(await publicarNoML(banco.db, r.id, categoria, DONO)).toEqual({ recusa: "publicacao_em_duvida" });
    expect(feitos("POST /items")).toHaveLength(1);
  });

  it("um canal recusado não segura o outro, e a nova tentativa só faz o que faltou", async () => {
    const r = await pronto();
    respostas["POST /items/validate"] = (p) => ((p.corpo as { family_name: string }).family_name.startsWith("Squeeze") ? Response.json({ cause: [{ type: "error", code: "item.title.invalid", message: "bad title" }] }, { status: 400 }) : new Response(null, { status: 204 }));
    const saida = await publicarNoML(banco.db, r.id, categoria, DONO);
    expect(saida).toMatchObject({ resultados: [{ canal: "full", publicado: { mlb: "MLB101" } }, { canal: "agencias", publicado: null, erros: [{ passo: "textos" }] }], anuncio: { situacao: "montando" } });
    respostas["POST /items/validate"] = () => new Response(null, { status: 204 });
    await gravarMudancas(banco.db, r.id, lerMudancas({ titulo2: "Cantil Térmico Inox" }, { preco: true }), DONO, 9);
    expect(await publicarNoML(banco.db, r.id, categoria, DONO)).toMatchObject({ anuncio: { situacao: "publicado" } });
    expect(feitos("POST /items").map((p) => (p.corpo as { family_name: string }).family_name)).toEqual(["Garrafa Térmica Inox", "Cantil Térmico Inox"]);
  });

  it("imagem recusada: nada é criado", async () => {
    const r = await pronto();
    respostas["POST /pictures/items/upload"] = () => Response.json({ message: "too small" }, { status: 400 });
    expect(await publicarNoML(banco.db, r.id, categoria, DONO)).toMatchObject({ geral: { passo: "imagens", texto: expect.stringContaining("too small") }, resultados: [] });
    expect(feitos("POST /items")).toHaveLength(0);
    expect((await buscarRascunho(banco.db, r.id))?.publicando).toBeNull(); // dá pra tentar de novo
  });
});

describe("depois de criar, o que falha vira aviso", () => {
  const avisos = async (canais = ["full"]) => { const s = await publicarNoML(banco.db, (await pronto(canais)).id, categoria, DONO); return "recusa" in s ? ["recusou"] : s.resultados.flatMap((x) => x.publicado?.avisos ?? []); };

  it("descrição recusada, tentada das duas formas", async () => {
    vi.stubGlobal("setTimeout", (f: () => void) => { queueMicrotask(f); return 0; }); // sem esperar o segundo e meio
    respostas["POST /items/MLB101/description"] = respostas["PUT /items/MLB101/description"] = () => Response.json({}, { status: 400 });
    expect(await avisos()).toEqual([expect.stringContaining("A descrição não entrou")]);
    vi.unstubAllGlobals();
  });
  it("Modelo cortado no meio da palavra é consertado", async () => {
    respostas["POST /items"] = () => Response.json({ id: "MLB101", title: "x", status: "paused", attributes: [{ id: "MODEL", value_name: "cantil acad" }] }, { status: 201 });
    expect(await avisos()).toEqual([]);
    expect(feitos("PUT /items/MLB101")[0].corpo).toEqual({ attributes: [{ id: "MODEL", value_name: "cantil" }] });
  });
  it("nasceu ativo: pausa na hora", async () => {
    respostas["POST /items"] = () => Response.json({ id: "MLB101", title: "x", status: "active", attributes: [] }, { status: 201 });
    await avisos();
    expect(feitos("PUT /items/MLB101")[0].corpo).toEqual({ status: "paused" });
  });
  it("o ML juntou os dois num produto só: avisa antes de pôr estoque", async () => {
    let n = 0;
    respostas["POST /items"] = () => Response.json({ id: `MLB10${++n}`, title: "x", user_product_id: "MLBU1", status: "paused", attributes: [] }, { status: 201 });
    expect(await avisos(["full", "agencias"])).toEqual([expect.stringContaining("juntou este anúncio")]);
  });
  it("produto fora do Estoque: diz o que cadastrar", async () => {
    banco = bancoDeMemoria({});
    expect(await avisos()).toEqual([expect.stringContaining("Cadastre lá com o anúncio MLB101")]);
  });
});

describe("conferir sem publicar", () => {
  it("pergunta ao validador e à moderação da capa, sem criar nem subir nada", async () => {
    const r = await pronto();
    respostas["POST /items/validate"] = () => Response.json({ cause: [{ type: "error", code: "item.pictures.mandatory", message: "x" }, { type: "error", code: "item.price.invalid", message: "Price too low" }] }, { status: 400 });
    respostas["POST /moderations/pictures/diagnostic"] = () => Response.json({ diagnostics: [{ picture_type: "thumbnail", action: "diagnostic", detections: [{ name: "white_background" }] }] });
    expect(await conferirNoML(banco.db, r, categoria)).toEqual([
      { canal: "full", erros: [expect.objectContaining({ passo: "preco" }), expect.objectContaining({ aviso: true, passo: "imagens", texto: expect.stringContaining("fundo não está totalmente branco") })] },
      { canal: "agencias", erros: [expect.objectContaining({ passo: "preco" })] },
    ]);
    expect([...feitos("POST /items"), ...feitos("POST /pictures/items/upload")]).toHaveLength(0);
    // Vai com uma foto de exemplo: sem nenhuma, o validador recusaria tudo e não diria se o resto passa.
    for (const p of feitos("POST /items/validate")) expect((p.corpo as { pictures: unknown[] }).pictures).toEqual([{ source: expect.stringMatching(/^https:\/\/http2\.mlstatic\.com\//) }]);
  });
  it("conta desconectada vira frase", async () => {
    token.mockResolvedValue(null);
    expect((await conferirNoML(banco.db, await pronto(["full"]), categoria))[0].erros[0].texto).toContain("desconectada");
  });
});
