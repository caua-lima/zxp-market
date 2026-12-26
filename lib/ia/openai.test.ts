import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODELO_IMAGEM, MODELO_TEXTO } from "@/lib/domain/anuncio/custo-ia";
import { ESQUEMA_DA_CONFERENCIA } from "@/lib/domain/anuncio/ia";
import { lerRespostaDaAPI } from "@/lib/domain/anuncio/resposta-ia";
import { criarImagem, responderNoFormato, testarChave } from "./openai";

const foto = { mime: "image/jpeg", bytes: Buffer.from([1, 2, 3]) };
const chave = "sk-teste";
const pedidos: { url: string; init: RequestInit }[] = [];
const responder = (...respostas: [number, unknown, Record<string, string>?][]) => {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    const [status, corpo, headers] = respostas[Math.min(pedidos.length, respostas.length) - 1];
    if (status === 0) throw new TypeError("rede");
    return new Response(JSON.stringify(corpo), { status, headers });
  }));
};
const mensagem = (text: string, extra = {}) => ({ status: "completed", output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 10, output_tokens: 5 }, ...extra });

/** Anda o relógio de mentira enquanto a chamada espera pra repetir. */
async function semEsperar<T>(p: Promise<T>): Promise<T> { await vi.advanceTimersByTimeAsync(30_000); return p; }

beforeEach(() => { pedidos.length = 0; vi.useFakeTimers(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("responderNoFormato", () => {
  it("manda foto, formato estrito e pede pra não guardar", async () => {
    responder([200, mensagem('{"produtoIgual": true}')]);
    const r = await responderNoFormato({ chave, pedido: "Compare", fotos: [foto], esquema: ESQUEMA_DA_CONFERENCIA, nome: "conferencia" });
    expect(r).toMatchObject({ ok: true, json: { produtoIgual: true }, usage: { output_tokens: 5 } });
    const corpo = JSON.parse(String(pedidos[0].init.body));
    expect(pedidos[0].url).toBe("https://api.openai.com/v1/responses");
    expect(corpo).toMatchObject({ model: MODELO_TEXTO, store: false, text: { format: { type: "json_schema", strict: true } } });
    expect(corpo.input[0].content[1]).toEqual({ type: "input_image", image_url: "data:image/jpeg;base64,AQID", detail: "high" });
  });
  it("resposta cortada ou recusada devolve o uso, que foi cobrado", async () => {
    responder([200, mensagem("{", { status: "incomplete" })]);
    expect(await responderNoFormato({ chave, pedido: "x", esquema: ESQUEMA_DA_CONFERENCIA, nome: "c" })).toMatchObject({ ok: false, erro: { repetir: true }, usage: { input_tokens: 10 } });
    expect(lerRespostaDaAPI({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] })).toMatchObject({ ok: false, erro: { codigo: "bloqueada" } });
  });
});

describe("pesquisar na internet", () => {
  const busca = (action: Record<string, unknown>) => ({ type: "web_search_call", status: "completed", action });
  it("só liga a pesquisa quando pedem, e devolve as buscas e as páginas abertas", async () => {
    responder([200, { ...mensagem('{"dados": []}'), output: [
      busca({ type: "search", query: "varal 5 varetas", sources: [{ type: "url", url: "https://loja.com.br/varal" }, { type: "url", url: "https://outra.com.br/v" }] }),
      busca({ type: "open_page", url: "https://loja.com.br/varal" }), busca({ type: "search", query: "peso" }),
      { type: "message", content: [{ type: "output_text", text: '{"dados": []}', annotations: [{ type: "url_citation", url: "https://marca.com.br/ficha" }] }] },
    ] }]);
    const r = await responderNoFormato({ chave, pedido: "Pesquise", esquema: ESQUEMA_DA_CONFERENCIA, nome: "pesquisa", pesquisar: true });
    expect(r).toMatchObject({ ok: true, json: { dados: [] }, buscas: 2, paginas: ["https://loja.com.br/varal", "https://outra.com.br/v", "https://marca.com.br/ficha"] });
    const corpo = JSON.parse(String(pedidos[0].init.body));
    expect(corpo).toMatchObject({ store: false, tools: [{ type: "web_search", user_location: { country: "BR" } }], include: ["web_search_call.action.sources"] });
    expect(corpo.max_tool_calls).toBeGreaterThan(0);

    responder([200, mensagem("{}")]);
    pedidos.length = 0;
    expect(await responderNoFormato({ chave, pedido: "x", esquema: ESQUEMA_DA_CONFERENCIA, nome: "c" })).toMatchObject({ buscas: 0, paginas: [] });
    expect(JSON.parse(String(pedidos[0].init.body))).not.toHaveProperty("tools");
  });
});

describe("repetição", () => {
  it("repete uma vez quando está ocupada", async () => {
    responder([429, { error: { code: "rate_limit_exceeded" } }, { "retry-after": "1" }], [200, mensagem("{}")]);
    expect((await semEsperar(responderNoFormato({ chave, pedido: "x", esquema: {}, nome: "c" }))).ok).toBe(true);
    expect(pedidos).toHaveLength(2);
  });
  it("sem crédito não insiste, e desiste na segunda falha", async () => {
    responder([429, { error: { code: "credit_balance_exhausted" } }]);
    expect(await criarImagem({ chave, prompt: "x", fotos: [foto] })).toMatchObject({ ok: false, erro: { codigo: "credito" } });
    expect(pedidos).toHaveLength(1);
    pedidos.length = 0;
    responder([0, null], [0, null], [0, null]);
    expect(await semEsperar(criarImagem({ chave, prompt: "x", fotos: [foto] }))).toMatchObject({ ok: false, erro: { codigo: "indisponivel" } });
    expect(pedidos).toHaveLength(2);
  });
});

describe("criarImagem", () => {
  it("pede no tamanho do anúncio e devolve os bytes", async () => {
    responder([200, { data: [{ b64_json: Buffer.from("img").toString("base64") }], usage: { output_tokens: 1372 } }]);
    const r = await criarImagem({ chave, prompt: "Crie", fotos: [foto, foto] });
    expect(r.ok && r.bytes.toString()).toBe("img");
    const corpo = JSON.parse(String(pedidos[0].init.body));
    expect(corpo).toMatchObject({ model: MODELO_IMAGEM, size: "1200x1536", quality: "high", output_format: "jpeg", n: 1, store: false });
    expect(corpo.images).toHaveLength(2);
  });
});

describe("testarChave", () => {
  it("aprova, recusa e aponta modelo sem acesso", async () => {
    responder([200, { data: [{ id: MODELO_TEXTO }, { id: MODELO_IMAGEM }] }]);
    expect(await testarChave(chave)).toEqual({ ok: true });
    pedidos.length = 0; responder([401, { error: { code: "invalid_api_key" } }]);
    expect(await testarChave(chave)).toMatchObject({ ok: false, erro: { codigo: "chave" } });
    pedidos.length = 0; responder([200, { data: [{ id: MODELO_TEXTO }] }]);
    expect(await testarChave(chave)).toMatchObject({ ok: false, erro: { texto: expect.stringContaining(MODELO_IMAGEM) } });
  });
});
