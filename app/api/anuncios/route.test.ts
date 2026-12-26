import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { podeCapacidade, type Capacidade } from "@/lib/domain/capacidades";
import { lerFicha } from "@/lib/domain/anuncio/ficha";
import type { Papel } from "@/lib/domain/types";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/**
 * As rotas do Criar anúncio, com o portão de verdade (a matriz de capacidades)
 * e o banco de mentira. Nada aqui fala com a OpenAI nem com o Mercado Livre.
 */

const quem = { papel: "equipe" as Papel, email: "equipe@x.com" };
let banco = bancoDeMemoria({});
vi.mock("@/lib/api-auth", () => ({
  requireAccess: async (_req: Request, o: { capacidade: Capacidade }) => {
    const pode = (c: Capacidade) => podeCapacidade(quem.papel, undefined, c);
    return pode(o.capacidade) ? { email: quem.email, papel: quem.papel, pode } : NextResponse.json({ error: "forbidden" }, { status: 403 });
  },
}));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => banco.db }));
const testarChave = vi.fn(async () => ({ ok: true }) as unknown);
const responderNoFormato = vi.fn(), criarImagem = vi.fn();
vi.mock("@/lib/ia/openai", () => ({ testarChave: (...a: []) => testarChave(...a), responderNoFormato: () => responderNoFormato(), criarImagem: () => criarImagem() }));
const lerCategoria = vi.fn();
vi.mock("@/lib/ml/categorias", () => ({ lerCategoria: (id: string) => lerCategoria(id), sugerirCategorias: vi.fn(async () => []), FalhaDaCategoria: class extends Error {} }));
const publicarNoML = vi.fn(), conferirNoML = vi.fn();
vi.mock("@/lib/ml/publicar-anuncio", () => ({ publicarNoML: (...a: unknown[]) => publicarNoML(...a), conferirNoML: (...a: unknown[]) => conferirNoML(...a) }));

const avisar = vi.fn(async (..._a: unknown[]) => true);
vi.mock("@/lib/anuncio-novo/avisar-pronto", () => ({ avisarAnuncioPronto: (...a: unknown[]) => avisar(...a) }));

const conferirNoAr = vi.fn(), descricaoDeAgora = vi.fn(), trocarDescricao = vi.fn(), voltarDescricao = vi.fn();
class FalhaNoAr extends Error {}
vi.mock("@/lib/ml/no-ar", () => ({
  FalhaNoAr, buscarConferencia: async () => ({ em: 5, conferidos: 40 }), conferirNoAr: (...a: unknown[]) => conferirNoAr(...a), descricaoDeAgora: (...a: unknown[]) => descricaoDeAgora(...a),
  trocarDescricao: (...a: unknown[]) => trocarDescricao(...a), voltarDescricao: (...a: unknown[]) => voltarDescricao(...a),
}));

const procurarDados = vi.fn(), fichasParaAnuncioNovo = vi.fn(), pesquisarDados = vi.fn(), colarDados = vi.fn();
vi.mock("@/lib/ml/dados-que-faltam", () => ({ dadosGuardados: async () => null, procurarDados: (...a: unknown[]) => procurarDados(...a), fichasParaAnuncioNovo: (...a: unknown[]) => fichasParaAnuncioNovo(...a) }));
vi.mock("@/lib/anuncio-novo/pesquisar-dados", () => ({ pesquisarDados: (...a: unknown[]) => pesquisarDados(...a), colarDados: (...a: unknown[]) => colarDados(...a) }));

const abrirCustos = vi.fn();
vi.mock("@/lib/ml/custos-anuncio", () => ({ abrirCustos: (...a: unknown[]) => abrirCustos(...a), FalhaDoPreco: class extends Error {} }));

const entrar = (papel: Papel, email = `${papel}@x.com`) => { quem.papel = papel; quem.email = email; };
const req = (caminho: string, method = "GET", corpo?: unknown) => new Request(`http://x/api/anuncios${caminho}`, { method, ...(corpo === undefined ? {} : { body: corpo instanceof Uint8Array ? new Uint8Array(corpo) : JSON.stringify(corpo) }) });
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 176, 0, 0, 6, 0, 8, 2, 0]);

const rota = await import("./route");
const imagem = await import("./imagem/route");
const config = await import("./config-ia/route");
const ia = await import("./ia/route");
const gerar = await import("./gerar-imagem/route");
const preco = await import("./preco/route");
const publicar = await import("./publicar/route");
const produtos = await import("./produtos/route");
const noAr = await import("./no-ar/route");
const dadosNoAr = await import("./no-ar/dados/route");
const parecidos = await import("./parecidos/route");
const criar = async (corpo: object = { produto: { nome: "Garrafa" } }) => ((await (await rota.POST(req("", "POST", corpo))).json()) as { anuncio: { id: string; preco: unknown; precoDefinido: boolean; titulo: string } }).anuncio;
const ler = async (id: string) => ((await (await rota.GET(req(`?id=${id}`))).json()) as { anuncio: Record<string, unknown> }).anuncio;

const antes = { ...process.env };
beforeEach(() => { banco = bancoDeMemoria({}); entrar("equipe"); process.env.SENHAS_COFRE_CHAVE = "teste"; delete process.env.OPENAI_API_KEY; testarChave.mockClear(); lerCategoria.mockReset(); lerCategoria.mockRejectedValue(new Error("sem rede no teste")); publicarNoML.mockReset(); conferirNoML.mockReset(); });
afterEach(() => { process.env = { ...antes }; });

describe("quem entra", () => {
  it("member não abre nenhuma das rotas", async () => {
    entrar("member");
    const r = await Promise.all([rota.GET(req("")), rota.POST(req("", "POST", {})), rota.PATCH(req("?id=x", "PATCH", {})), rota.DELETE(req("?id=x", "DELETE")), imagem.GET(req("/imagem?id=x")), imagem.POST(req("/imagem", "POST", PNG)), config.GET(req("/config-ia")), ia.POST(req("/ia", "POST", {})), gerar.POST(req("/gerar-imagem", "POST", {}))]);
    expect(r.map((x) => x.status)).toEqual(Array(9).fill(403));
  });
  it("a configuração da IA é só do dono; a equipe só sabe se está ligada", async () => {
    expect((await config.PUT(req("/config-ia", "PUT", { limiteUsd: 99 }))).status).toBe(403);
    expect(await (await rota.GET(req(""))).json()).toEqual({ anuncios: [], pode: { preco: false, publicar: false }, ia: { ligada: false } });
  });
});

describe("descrições no ar", () => {
  const trocar = (corpo: object) => noAr.PUT(req("/no-ar", "PUT", corpo));
  const boa = { ids: ["MLB1", "MLB2", "MLB1"], antes: "**Varal**", texto: "Varal dobrável" };

  it("é só do dono: a equipe não lê, não troca e nem recebe o resultado", async () => {
    const r = await Promise.all([noAr.POST(req("/no-ar", "POST")), noAr.GET(req("/no-ar?id=MLB1")), trocar(boa), noAr.DELETE(req("/no-ar?id=MLB1", "DELETE"))]);
    expect(r.map((x) => x.status)).toEqual([403, 403, 403, 403]);
    expect(await (await rota.GET(req(""))).json()).not.toHaveProperty("noAr");
    entrar("owner");
    expect(await (await rota.GET(req(""))).json()).toMatchObject({ noAr: { em: 5, conferidos: 40 } });
  });

  it("troca só texto que o Mercado Livre aceita e o comprador pode ver", async () => {
    entrar("owner"); trocarDescricao.mockReset(); trocarDescricao.mockResolvedValue({ trocas: [], conferencia: null });
    expect(await (await trocar({ ...boa, texto: "Peso: [CONFIRMAR: peso]" })).json()).toMatchObject({ error: "falta_algo", details: expect.stringContaining("CONFIRMAR") });
    expect([(await trocar({ ...boa, ids: ["../x"] })).status, (await trocar({ ...boa, ids: [] })).status, (await trocar({ ...boa, antes: undefined })).status, (await noAr.GET(req("/no-ar?id=abc"))).status]).toEqual([400, 400, 400, 400]);
    expect(trocarDescricao).not.toHaveBeenCalled();
    expect((await trocar(boa)).status).toBe(200);
    expect(trocarDescricao.mock.calls[0][1]).toMatchObject({ mlbs: ["MLB1", "MLB2"], antes: "**Varal**", texto: "Varal dobrável", por: "owner@x.com" });
  });

  it("lê a descrição e só manda pro catálogo um produto de verdade", async () => {
    entrar("owner"); descricaoDeAgora.mockReset(); descricaoDeAgora.mockResolvedValue({ texto: "", doCatalogo: "Texto do catálogo." });
    expect(await (await noAr.GET(req("/no-ar?id=MLB1&catalogo=MLB17"))).json()).toEqual({ texto: "", doCatalogo: "Texto do catálogo.", dados: null });
    await noAr.GET(req("/no-ar?id=MLB1&catalogo=../users/me")); await noAr.GET(req("/no-ar?id=MLB1"));
    expect(descricaoDeAgora.mock.calls).toEqual([["MLB1", "MLB17"], ["MLB1", null], ["MLB1", null]]);
  });

  it("falha do Mercado Livre chega como frase pra pessoa", async () => {
    entrar("owner"); conferirNoAr.mockRejectedValueOnce(new FalhaNoAr("O Mercado Livre não respondeu."));
    const r = await noAr.POST(req("/no-ar", "POST"));
    expect([r.status, await r.json()]).toEqual([502, { error: "ml_falhou", details: "O Mercado Livre não respondeu." }]);
  });
});

describe("os dados que faltam numa descrição no ar", () => {
  const pedir = (corpo: object) => dadosNoAr.POST(req("/no-ar/dados", "POST", corpo)), colar = (corpo: object) => dadosNoAr.PUT(req("/no-ar/dados", "PUT", corpo));
  const TEXTO = "- Peso: [CONFIRMAR: peso]";
  beforeEach(() => { for (const f of [procurarDados, pesquisarDados, colarDados]) f.mockReset(); });

  it("é só do dono", async () => {
    expect([(await pedir({ onde: "ml", ids: ["MLB1"], texto: TEXTO })).status, (await colar({ texto: TEXTO, resposta: {} })).status]).toEqual([403, 403]);
    expect(procurarDados).not.toHaveBeenCalled();
  });
  it("procura no Mercado Livre só com código de anúncio de verdade", async () => {
    entrar("owner"); procurarDados.mockResolvedValue({ dados: [null] });
    expect([(await pedir({ onde: "ml", ids: ["../x"], texto: TEXTO })).status, (await pedir({ onde: "ml", ids: ["MLB1"], texto: " " })).status, (await pedir({ onde: "internet", texto: TEXTO })).status]).toEqual([400, 400, 400]);
    expect(await (await pedir({ onde: "ml", ids: ["MLB1", "MLB1", "x"], irmaos: ["MLB2", "?"], texto: TEXTO })).json()).toEqual({ dados: { dados: [null] } });
    expect(procurarDados.mock.calls).toEqual([[banco.db, expect.objectContaining({ mlbs: ["MLB1"], irmaos: ["MLB2"], texto: TEXTO, por: "owner@x.com" })]]);
  });
  it("falha da pesquisa vira frase, e resposta colada sem nada útil também", async () => {
    entrar("owner"); pesquisarDados.mockResolvedValue({ codigo: "sem_credito", falha: "Acabou o crédito." }); colarDados.mockResolvedValue(null);
    const [a, b] = await Promise.all([pedir({ onde: "internet", titulo: "Varal", texto: TEXTO }), colar({ texto: TEXTO, resposta: {} })]);
    expect([a.status, (await a.json()).details, b.status, (await b.json()).error]).toEqual([422, "Acabou o crédito.", 422, "nada_achado"]);
  });
});

describe("a ficha de produtos parecidos", () => {
  const pedir = (p: Record<string, string>) => parecidos.GET(req(`/parecidos?${new URLSearchParams(p)}`));
  beforeEach(() => { fichasParaAnuncioNovo.mockReset(); fichasParaAnuncioNovo.mockResolvedValue([]); });

  it("a equipe usa, member não, e sem o nome não procura", async () => {
    expect([(await pedir({ nome: "Varal de janela" })).status, (await pedir({ nome: " a " })).status]).toEqual([200, 400]);
    entrar("member");
    expect((await pedir({ nome: "Varal de janela" })).status).toBe(403);
    expect(fichasParaAnuncioNovo).toHaveBeenCalledTimes(1);
  });
  it("tipo de produto e código de barras tortos não chegam no Mercado Livre", async () => {
    await pedir({ nome: "Varal  de janela", dominio: "MLB-DRYING_RACKS", gtin: "7891234567895" }); await pedir({ nome: "Varal", dominio: "../users/me", gtin: "123" });
    expect(fichasParaAnuncioNovo.mock.calls).toEqual([[{ nome: "Varal de janela", dominio: "MLB-DRYING_RACKS", gtin: "7891234567895" }], [{ nome: "Varal", dominio: "", gtin: "" }]]);
  });
  it("falha do Mercado Livre chega como frase", async () => {
    fichasParaAnuncioNovo.mockRejectedValueOnce(new FalhaNoAr("A conta do Mercado Livre está desconectada."));
    const r = await pedir({ nome: "Varal" });
    expect([r.status, (await r.json()).details]).toEqual([502, "A conta do Mercado Livre está desconectada."]);
  });
});

describe("preço", () => {
  it("a equipe não lê nem grava, mesmo mandando no pedido", async () => {
    entrar("owner");
    const a = await criar({ produto: { nome: "Garrafa" }, preco: { venda: 90, desconto: 10, tipo: "gold_special" } });
    expect(a.preco).toMatchObject({ venda: 90 });
    entrar("equipe");
    expect(await ler(a.id)).toMatchObject({ preco: null, precoDefinido: true });
    expect((await rota.PATCH(req(`?id=${a.id}`, "PATCH", { mudancas: { preco: { venda: 1 } } }))).status).toBe(400);
    const r = await rota.PATCH(req(`?id=${a.id}`, "PATCH", { mudancas: { titulo: "Garrafa Nova", preco: { venda: 1 } } }));
    expect((await r.json()).anuncio).toMatchObject({ titulo: "Garrafa Nova", preco: null });
    entrar("owner");
    expect(await ler(a.id)).toMatchObject({ preco: { venda: 90 } });
  });
});

describe("rascunho", () => {
  it("duplicar cria outro com o mesmo título", async () => {
    const a = await criar({ produto: { nome: "Garrafa" }, titulo: "Garrafa Térmica" });
    const b = await criar({ duplicar: a.id });
    expect(b.id).not.toBe(a.id);
    expect(b.titulo).toBe("Garrafa Térmica");
    expect((await rota.POST(req("", "POST", { duplicar: "naoexiste1234" }))).status).toBe(404);
  });
  it("só quem começou, ou o dono, apaga", async () => {
    entrar("partner"); const a = await criar();
    entrar("equipe");
    expect((await rota.DELETE(req(`?id=${a.id}`, "DELETE"))).status).toBe(403);
    entrar("owner");
    expect((await rota.DELETE(req(`?id=${a.id}`, "DELETE"))).status).toBe(200);
    expect((await rota.GET(req(`?id=${a.id}`))).status).toBe(404);
  });
});

describe("imagem", () => {
  it("sobe, serve com cache eterno e apaga", async () => {
    const a = await criar();
    const s = await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=foto`, "POST", PNG));
    const { imagem: foto } = (await s.json()) as { imagem: { id: string; largura: number } };
    expect(foto).toMatchObject({ largura: 1200, altura: 1536 });
    const g = await imagem.GET(req(`/imagem?id=${foto.id}`));
    expect([g.headers.get("content-type"), g.headers.get("x-content-type-options")]).toEqual(["image/png", "nosniff"]);
    expect(g.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await g.arrayBuffer())).toEqual(PNG);
    await imagem.DELETE(req(`/imagem?anuncio=${a.id}&id=${foto.id}`, "DELETE"));
    expect((await imagem.GET(req(`/imagem?id=${foto.id}`))).status).toBe(404);
  });
  it("recusa o que não é imagem, uso desconhecido e a sétima foto", async () => {
    const a = await criar();
    expect((await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=foto`, "POST", new TextEncoder().encode("<svg/>")))).status).toBe(415);
    expect((await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=9`, "POST", PNG))).status).toBe(400);
    for (let i = 0; i < 6; i++) expect((await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=foto`, "POST", PNG))).status).toBe(200);
    expect((await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=foto`, "POST", PNG))).status).toBe(400);
  });
  it("a imagem colada do ChatGPT entra já escolhida", async () => {
    const a = await criar();
    await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=3`, "POST", PNG));
    const r = (await ler(a.id)) as { imagens: Record<string, { escolhida: string; versoes: { origem: string }[] }> };
    expect(r.imagens[3].versoes[0].origem).toBe("colada");
    expect(r.imagens[3].escolhida).toBeTruthy();
  });
});

describe("ligar o ChatGPT", () => {
  const CHAVE = `sk-proj-${"x1".repeat(20)}ABCD`;
  it("testa antes de guardar e nunca devolve a chave", async () => {
    entrar("owner");
    const r = await config.PUT(req("/config-ia", "PUT", { chave: CHAVE, limiteUsd: 15 }));
    const texto = await r.text();
    expect(texto).not.toContain(CHAVE);
    expect(JSON.parse(texto).ia).toMatchObject({ ligada: true, final: "ABCD", limiteUsd: 15 });
    expect(await (await config.DELETE(req("/config-ia", "DELETE"))).json()).toMatchObject({ ia: { ligada: false } });
  });
  it("chave recusada pela OpenAI não é guardada; colagem errada nem é testada", async () => {
    entrar("owner");
    testarChave.mockResolvedValueOnce({ ok: false, erro: { texto: "A OpenAI recusou a chave." } });
    expect((await config.PUT(req("/config-ia", "PUT", { chave: CHAVE }))).status).toBe(400);
    expect(await (await config.GET(req("/config-ia"))).json()).toMatchObject({ ia: { ligada: false } });
    expect((await config.PUT(req("/config-ia", "PUT", { chave: "minha-senha" }))).status).toBe(400);
    expect(testarChave).toHaveBeenCalledTimes(1);
  });
});

describe("automático", () => {
  const comFoto = async () => { const a = await criar({ produto: { nome: "Garrafa" }, preco: { venda: 90 } }); await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=foto`, "POST", PNG)); return a.id; };
  beforeEach(() => { process.env.OPENAI_API_KEY = "sk-teste"; });

  it("escreve e devolve o anúncio; pra equipe, sem o preço", async () => {
    entrar("owner");
    const id = await comFoto();
    responderNoFormato.mockResolvedValue({ ok: true, json: { titulos: ["Garrafa Térmica Inox"] }, usage: null });
    const pedir = async () => ((await (await ia.POST(req("/ia", "POST", { id, tarefa: "escrever" }))).json()) as { anuncio: Record<string, unknown> }).anuncio;
    expect(await pedir()).toMatchObject({ titulo: "Garrafa Térmica Inox", preco: { venda: 90 } });
    entrar("equipe");
    expect(await pedir()).toMatchObject({ preco: null, precoDefinido: true });
  });
  it("falha da OpenAI vira frase, e a imagem que falhou volta com o motivo", async () => {
    const id = await comFoto();
    criarImagem.mockResolvedValue({ ok: false, erro: { codigo: "credito", texto: "Acabou o crédito." } });
    const r = await gerar.POST(req("/gerar-imagem", "POST", { id, n: 2 }));
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ error: "credito", details: "Acabou o crédito.", anuncio: { imagens: { 2: { trabalho: { erro: "Acabou o crédito." } } } } });
  });
  it("pedido torto nem chega na OpenAI", async () => {
    responderNoFormato.mockClear(); criarImagem.mockClear();
    expect((await ia.POST(req("/ia", "POST", { id: "x", tarefa: "apagar" }))).status).toBe(400);
    expect((await ia.POST(req("/ia", "POST", { id: "naoexiste1234", tarefa: "escrever" }))).status).toBe(404);
    expect((await gerar.POST(req("/gerar-imagem", "POST", { id: "naoexiste1234", n: 9 }))).status).toBe(400);
    expect((await gerar.POST(req("/gerar-imagem", "POST", { id: "naoexiste1234", n: 2 }))).status).toBe(404);
    expect(responderNoFormato).not.toHaveBeenCalled();
    expect(criarImagem).not.toHaveBeenCalled();
  });
});

describe("quanto sobra", () => {
  const custos = { comissao: 14, comissaoPct: 14, comissaoFixa: 0, frete: 6, custo: 40, impostoPct: 6, produto: "Garrafa" };
  const pedir = async (corpo: object) => preco.POST(req("/preco", "POST", corpo));

  it("só pra quem vê o financeiro", async () => {
    abrirCustos.mockClear();
    expect((await pedir({ id: "x", preco: { venda: 90 } })).status).toBe(403);
    expect(abrirCustos).not.toHaveBeenCalled();
  });
  it("sem canal marcado compara os dois, e acha o menor preço quando pedem", async () => {
    entrar("owner");
    abrirCustos.mockResolvedValue(async (canal: string) => ({ canal, ...custos }));
    const a = await criar();
    const r = (await (await pedir({ id: a.id, preco: { venda: 90, custo: 33 }, minimo: true })).json()) as { custos: { canal: string }[]; minimos: object };
    expect(r.custos.map((c) => c.canal)).toEqual(["full", "agencias"]);
    expect(r.minimos).toEqual({ full: 65.9, agencias: 65.9 });
    expect(abrirCustos.mock.calls[0][2]).toEqual({ canais: ["full", "agencias"], tipo: "gold_special", custo: 33 });
    expect((await pedir({ id: a.id, preco: {} })).status).toBe(400);
    expect((await pedir({ id: "naoexiste1234", preco: { venda: 90 } })).status).toBe(404);
  });
});

describe("pronto e publicar", () => {
  const ficha = lerFicha([{ id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" }]);
  const completo = async () => {
    lerCategoria.mockResolvedValue({ id: "MLB1", ficha, aceitaAnuncio: true, maxFotos: 12 });
    const a = await criar({
      produto: { nome: "Garrafa Térmica 500ml", marca: "Marca" }, categoria: { id: "MLB1", nome: "Garrafas" }, acompanha: ["1x Garrafa"], pacote: { altura: 8, largura: 8, comprimento: 26, peso: 350 },
      titulo: "Garrafa Térmica 500ml Marca", descricao: { abertura: "Água gelada", apresentacao: "Leve.", beneficios: ["a – b"] }, canais: ["agencias"], preco: { venda: 90 },
    });
    for (const uso of ["foto", "1"]) await imagem.POST(req(`/imagem?anuncio=${a.id}&uso=${uso}`, "POST", PNG));
    return a.id;
  };
  const marcar = (id: string, situacao: string) => rota.PATCH(req(`?id=${id}`, "PATCH", { situacao }));
  const ir = (corpo: object) => publicar.POST(req("/publicar", "POST", corpo));

  it("a equipe marca pronto quando a parte dela está completa, sem ver o preço", async () => {
    entrar("owner"); const id = await completo();
    entrar("equipe");
    avisar.mockClear();
    const r = await marcar(id, "pronto");
    expect(await r.json()).toMatchObject({ anuncio: { situacao: "pronto", preco: null, precoDefinido: true } });
    await marcar(id, "pronto"); // clicou de novo: não avisa outra vez
    expect(avisar.mock.calls.map(([a, por]) => [(a as { id: string }).id, por])).toEqual([[id, "equipe@x.com"]]);
    expect((await marcar((await criar()).id, "pronto")).status).toBe(422);
    expect(await (await marcar(id, "montando")).json()).toMatchObject({ anuncio: { situacao: "montando" } });
  });
  it("só o dono publica, e só depois de conferir as imagens", async () => {
    entrar("owner"); const id = await completo();
    entrar("equipe");
    expect((await ir({ id, modo: "publicar", conferi: true })).status).toBe(403);
    entrar("owner");
    expect((await ir({ id, modo: "publicar" })).status).toBe(422);
    expect(publicarNoML).not.toHaveBeenCalled();
    publicarNoML.mockResolvedValue({ resultados: [], geral: null, anuncio: null });
    expect((await ir({ id, modo: "publicar", conferi: true })).status).toBe(200);
    expect(publicarNoML.mock.calls[0].slice(1)).toEqual([id, expect.objectContaining({ id: "MLB1" }), "owner@x.com", false]);
    publicarNoML.mockResolvedValue({ recusa: "publicacao_em_duvida" });
    expect((await ir({ id, modo: "publicar", conferi: true })).status).toBe(409);
  });
  it("conferir não publica; anúncio incompleto nem chega no ML", async () => {
    entrar("owner"); const id = await completo();
    conferirNoML.mockResolvedValue([{ canal: "agencias", erros: [] }]);
    expect(await (await ir({ id, modo: "conferir" })).json()).toEqual({ canais: [{ canal: "agencias", erros: [] }] });
    await rota.PATCH(req(`?id=${id}`, "PATCH", { mudancas: { preco: null } }));
    expect((await ir({ id, modo: "conferir" })).status).toBe(422);
    expect(conferirNoML).toHaveBeenCalledTimes(1);
    expect(publicarNoML).not.toHaveBeenCalled();
  });
});

describe("produtos do Estoque", () => {
  it("a equipe escolhe o produto, mas o custo não sai", async () => {
    banco = bancoDeMemoria({ estoque: { a: { name: "Garrafa", sku: "GAR", canal: "full", custo: "9,90", custoMedio: 9.9, imposto: "8" }, b: { name: "Velho", ativo: false } } });
    entrar("equipe");
    const r = await produtos.GET(req("/produtos"));
    expect(await r.json()).toEqual({ produtos: [{ id: "a", nome: "Garrafa", sku: "GAR", canal: "full", grupo: "", mlbs: [] }] });
    entrar("member");
    expect((await produtos.GET(req("/produtos"))).status).toBe(403);
  });
});
