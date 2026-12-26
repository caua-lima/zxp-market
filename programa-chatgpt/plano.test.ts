import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirOpenAIDeMentira, emEventos } from "./openai-de-mentira.mjs";
import { criarPlano, lerEventos } from "./plano.mjs";

type Falsa = Awaited<ReturnType<typeof abrirOpenAIDeMentira>>;
type Responder = NonNullable<NonNullable<Parameters<typeof abrirOpenAIDeMentira>[0]>["responder"]>;
let falsa: Falsa, responder: Responder;
const PEDIDO = { pedido: "Escreva o anúncio da garrafa.", esquema: { type: "object", properties: { ok: { type: "boolean" } } }, nome: "anuncio", modelo: "gpt-6.2-sol" };
const parar = () => new AbortController().signal;

/** Um login de verdade contra a OpenAI de mentira daria no mesmo; aqui basta a autorização. */
async function criar() {
  const tokens = async () => (await (await fetch(falsa.openai.tokens, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: atual, client_id: "oaiapp_x" }) })).json()) as { access_token: string; refresh_token: string };
  let atual = "", acesso = "";
  const r = await fetch(`${falsa.openai.autorizar}?${new URLSearchParams({ client_id: "oaiapp_x", redirect_uri: "http://127.0.0.1:1/auth/callback", state: "s", nonce: "n", code_challenge: "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0" })}`, { redirect: "manual" });
  const code = new URL(r.headers.get("location")!).searchParams.get("code")!;
  const j = await (await fetch(falsa.openai.tokens, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id: "oaiapp_x", code, code_verifier: "abc", redirect_uri: "http://127.0.0.1:1/auth/callback" }) })).json();
  acesso = j.access_token; atual = j.refresh_token;
  let renovacoes = 0;
  const login = { token: async (ja = false) => { if (ja) { renovacoes++; const n = await tokens(); acesso = n.access_token; atual = n.refresh_token; } return { ok: true as const, token: acesso }; } };
  return { plano: criarPlano({ login, api: falsa.openai.api, pausa: 1 }), quantasRenovacoes: () => renovacoes };
}

beforeEach(async () => { responder = () => ({ eventos: emEventos({ ok: true }) }); falsa = await abrirOpenAIDeMentira({ responder: (c, n) => responder(c, n) }); });
afterEach(() => falsa.fechar());

describe("o pedido", () => {
  it("vai no formato que a OpenAI aceita com o plano, e a resposta volta inteira", async () => {
    const { plano } = await criar(), r = await plano.responder({ ...PEDIDO, fotos: ["data:image/jpeg;base64,AAAA"], esforco: "low" }, parar());
    expect(r).toMatchObject({ ok: true, modelo: "gpt-6.2-sol", resposta: { status: "completed", output: [{ type: "message" }] } });
    expect(falsa.visto.respostas[0]).toEqual({
      model: "gpt-6.2-sol", store: false, stream: true, reasoning: { effort: "low" },
      input: [{ role: "user", content: [{ type: "input_text", text: PEDIDO.pedido }, { type: "input_image", image_url: "data:image/jpeg;base64,AAAA", detail: "high" }] }],
      text: { format: { type: "json_schema", name: "anuncio", strict: true, schema: PEDIDO.esquema } },
    });
  });

  it("pesquisando, pede a busca no Brasil e a lista das páginas abertas", async () => {
    responder = () => ({ eventos: emEventos({ dados: [] }, { paginas: ["https://loja.com.br/varal"] }) });
    const { plano } = await criar(), r = await plano.responder({ ...PEDIDO, pesquisar: true }, parar());
    expect(falsa.visto.respostas[0]).toMatchObject({ tools: [{ type: "web_search", user_location: { country: "BR" } }], include: ["web_search_call.action.sources"] });
    expect(r).toMatchObject({ ok: true, resposta: { output: [{ type: "web_search_call", action: { sources: [{ url: "https://loja.com.br/varal" }] } }, { type: "message" }] } });
  });

  it("se o fim vem sem o conteúdo, junta o que chegou no caminho", async () => {
    responder = () => ({ eventos: emEventos({ ok: true }, { vazio: true }) });
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: true, resposta: { output: [{ type: "message" }] } });
  });

  it("conta sem o modelo do Dash usa o primeiro da lista dela", async () => {
    falsa.ajuste.modelos = [{ slug: "interno", display_name: "", visibility: "hide" }, { slug: "gpt-novo", display_name: "Novo", visibility: "list" }];
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: true, modelo: "gpt-novo" });
  });
});

describe("o que a OpenAI recusa", () => {
  const recusar = (param: string) => ({ status: 400, corpo: { error: { code: "subscription_sharing_unsupported_capability", param } } });

  it("tira o que é só capricho e manda de novo", async () => {
    responder = (c) => (c.include ? recusar("include") : c.tools[0].user_location ? recusar("tools[0].user_location") : c.reasoning ? recusar("reasoning.effort") : { eventos: emEventos({ ok: true }) });
    expect(await (await criar()).plano.responder({ ...PEDIDO, pesquisar: true }, parar())).toMatchObject({ ok: true });
    expect(falsa.visto.respostas).toHaveLength(4);
    expect(falsa.visto.respostas[3].tools).toEqual([{ type: "web_search" }]);
  });

  it("sem o formato fixo, escreve o formato no fim do pedido", async () => {
    responder = (c) => (c.text ? recusar("text.format") : { eventos: emEventos({ ok: true }) });
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: true });
    const texto = falsa.visto.respostas[1].input[0].content[0].text as string;
    expect(texto.startsWith(PEDIDO.pedido)).toBe(true);
    expect(texto).toContain(JSON.stringify(PEDIDO.esquema));
  });

  it("recusou o pedido em si: para e conta o que ela disse", async () => {
    responder = () => ({ status: 400, corpo: { error: { code: "subscription_sharing_unsupported_capability", param: "model", message: "Model not available" } } });
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: false, erro: { codigo: "pedido", texto: expect.stringContaining("Model not available") } });
    expect(falsa.visto.respostas).toHaveLength(1);
  });
});

describe("quando não dá certo", () => {
  it("limite do plano, no começo ou no meio da resposta: não insiste", async () => {
    const { plano } = await criar();
    responder = () => ({ status: 429, corpo: { error: { code: "subscription_sharing_usage_limit_exceeded" } } });
    expect(await plano.responder(PEDIDO, parar())).toMatchObject({ ok: false, erro: { codigo: "limite_do_plano", repetir: false } });
    responder = () => ({ eventos: [{ type: "response.created" }, { type: "response.failed", response: { error: { code: "subscription_sharing_usage_limit_exceeded" } } }] });
    expect(await plano.responder(PEDIDO, parar())).toMatchObject({ ok: false, erro: { codigo: "limite_do_plano" } });
    expect(falsa.visto.respostas).toHaveLength(2);
  });

  it("autorização recusada: renova uma vez e tenta de novo", async () => {
    const { plano, quantasRenovacoes } = await criar();
    falsa.cortarAcessos();
    expect(await plano.responder(PEDIDO, parar())).toMatchObject({ ok: true });
    expect(quantasRenovacoes()).toBe(1);
  });

  it("falha passageira: insiste uma vez só", async () => {
    responder = (_, n) => (n === 1 ? { status: 503, corpo: { detail: "Direct routing is unavailable" } } : { eventos: emEventos({ ok: true }) });
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: true });
    responder = () => ({ status: 503, corpo: {} });
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: false, erro: { codigo: "indisponivel" } });
    expect(falsa.visto.respostas).toHaveLength(4);
  });

  it("conta que não pode, região que não pode e filtro da OpenAI viram frase", async () => {
    const { plano } = await criar();
    responder = () => ({ status: 403, corpo: { error: { code: "subscription_sharing_user_not_eligible" } } });
    expect(await plano.responder(PEDIDO, parar())).toMatchObject({ erro: { codigo: "sem_permissao" } });
    responder = () => ({ status: 403, corpo: { detail: "Region not permitted" } });
    expect(await plano.responder(PEDIDO, parar())).toMatchObject({ erro: { codigo: "sem_permissao", texto: expect.stringContaining("Region not permitted") } });
    responder = () => ({ eventos: [{ type: "error", code: "content_policy_violation", message: "no" }] });
    expect(await plano.responder(PEDIDO, parar())).toMatchObject({ erro: { codigo: "bloqueada" } });
  });

  it("a resposta que cai no meio não passa por inteira", async () => {
    responder = () => ({ eventos: emEventos({ ok: true }).slice(0, 2) });
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: false, erro: { codigo: "indisponivel" } });
  });

  it("resposta cortada chega marcada como cortada", async () => {
    responder = () => ({ eventos: [{ type: "response.incomplete", response: { status: "incomplete", output: [] } }] });
    expect(await (await criar()).plano.responder(PEDIDO, parar())).toMatchObject({ ok: true, resposta: { status: "incomplete" } });
  });

  it("fechou a página do Dash: para de gastar o plano", async () => {
    const c = new AbortController();
    responder = async () => { c.abort(); await new Promise((ok) => setTimeout(ok, 20)); return { eventos: emEventos({ ok: true }) }; };
    expect(await (await criar()).plano.responder(PEDIDO, c.signal)).toMatchObject({ ok: false });
    expect(falsa.visto.respostas).toHaveLength(1);
  });
});

it("evento partido no meio, com acento e linha do Windows, chega inteiro", async () => {
  const bytes = new TextEncoder().encode('event: a\r\ndata: {"t":"á"}\r\n\r\n: comentário\n\ndata: {"n":\ndata: 2}\n\ndata: [DONE]\n\n');
  const partes = new ReadableStream<Uint8Array>({ start(c) { for (const b of bytes) c.enqueue(new Uint8Array([b])); c.close(); } });
  const lidos: unknown[] = [];
  for await (const ev of lerEventos(partes as unknown as AsyncIterable<Uint8Array>)) lidos.push(ev);
  expect(lidos).toEqual([{ t: "á" }, { n: 2 }]);
});
