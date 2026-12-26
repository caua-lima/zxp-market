import { mkdtempSync, rmSync } from "node:fs";
import { request, type Server } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirCofre } from "./cofre.mjs";
import { criarLogin } from "./login.mjs";
import { abrirOpenAIDeMentira, emEventos } from "./openai-de-mentira.mjs";
import { criarPlano } from "./plano.mjs";
import type {} from "./programa.mjs"; // só pra o tsc conferir o arquivo: importar de verdade abriria o programa
import { criarServidor, lerPedido } from "./servidor.mjs";

const DASH = "https://briefing-master.vercel.app";
const PEDIDO = { pedido: "Escreva o anúncio.", esquema: { type: "object" }, nome: "anuncio", modelo: "gpt-6.2-sol" };
let falsa: Awaited<ReturnType<typeof abrirOpenAIDeMentira>>, servidor: Server, porta: number, casa: string, pasta: string, registro: string[];
let responder: NonNullable<NonNullable<Parameters<typeof abrirOpenAIDeMentira>[0]>["responder"]>;
let ligado: boolean, falharAoLigar: boolean;
const aoPassar = vi.fn(), aoParar = vi.fn();

const portaLivre = () => new Promise<number>((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); }); });

type Volta = { status: number; headers: Record<string, string | string[] | undefined>; corpo: string };
/** `fetch` não deixa trocar o Host nem o Origin, que é justo o que um site de fora faria. */
function pedir(metodo: string, rota: string, headers: Record<string, string> = {}, corpo?: string): Promise<Volta> {
  return new Promise((ok, erro) => {
    const r = request({ host: "127.0.0.1", port: porta, method: metodo, path: rota, headers }, (res) => { let t = ""; res.on("data", (d) => { t += d; }); res.on("end", () => ok({ status: res.statusCode!, headers: res.headers, corpo: t })); });
    r.on("error", erro); r.end(corpo);
  });
}
const apertar = (rota: string, campos: Record<string, string> = {}, origin = casa) => pedir("POST", rota, { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" }, new URLSearchParams(campos).toString());
const doDash = (corpo: unknown, origin = DASH) => pedir("POST", "/responder", { Origin: origin, "Content-Type": "application/json" }, typeof corpo === "string" ? corpo : JSON.stringify(corpo));

async function entrar(cliente?: string) {
  const ida = await apertar("/entrar", cliente ? { cliente } : {}), openai = await fetch(String(ida.headers.location), { redirect: "manual" }), volta = new URL(openai.headers.get("location")!);
  return pedir("GET", volta.pathname + volta.search);
}

beforeEach(async () => {
  responder = () => ({ eventos: emEventos({ ok: true }) });
  falsa = await abrirOpenAIDeMentira({ responder: (c, n) => responder(c, n) });
  porta = await portaLivre(); casa = `http://127.0.0.1:${porta}`; pasta = mkdtempSync(path.join(tmpdir(), "programa-")); registro = []; ligado = false; falharAoLigar = false;
  aoPassar.mockReset(); aoParar.mockReset();
  const login = criarLogin({ cofre: abrirCofre(pasta), endereco: casa, openai: falsa.openai });
  servidor = criarServidor({
    login, plano: criarPlano({ login, api: falsa.openai.api, pausa: 1 }), porta, emissor: falsa.openai.emissor, registrar: (t) => registro.push(t), sinalDeVida: 10, aoPassar, aoParar,
    sozinho: { ligado: () => ligado, ligar: async () => { if (falharAoLigar) throw new Error("recusado"); ligado = true; }, desligar: () => { ligado = false; } },
  });
  await new Promise<void>((ok) => servidor.listen(porta, "127.0.0.1", ok));
});
afterEach(async () => { servidor.closeAllConnections(); await new Promise((ok) => servidor.close(ok)); await falsa.fechar(); rmSync(pasta, { recursive: true, force: true }); });

describe("o caminho inteiro", () => {
  it("entra, dá as boas-vindas uma vez e o Dash já escreve", async () => {
    expect((await pedir("GET", "/")).corpo).toContain("Continuar com o ChatGPT");
    expect(await entrar()).toMatchObject({ status: 303, headers: { location: "/" } });
    const primeira = (await pedir("GET", "/")).corpo;
    expect(primeira).toContain("Você está usando o seu plano do ChatGPT");
    expect(primeira).toContain("https://chatgpt.com/settings/usage");
    const depois = (await pedir("GET", "/")).corpo;
    expect(depois).toContain("Usando o plano do ChatGPT de dona@exemplo.com.br");
    expect(depois).not.toContain("Você está usando o seu plano");

    expect(JSON.parse((await pedir("GET", "/estado", { Origin: DASH })).corpo)).toEqual({ programa: "programa-do-dash", versao: 1, login: "ligado" });
    const r = await doDash(PEDIDO);
    expect(r.headers["access-control-allow-origin"]).toBe(DASH);
    expect(JSON.parse(r.corpo)).toMatchObject({ ok: true, modelo: "gpt-6.2-sol", resposta: { status: "completed", output: [{ type: "message" }] } });
    expect(registro.at(-1)).toMatch(/^Escrevi o que o Dash pediu, em \d+ s\.$/);
  });

  it("resposta demorada: o navegador vê sinal de vida e o JSON chega inteiro", async () => {
    await entrar();
    responder = async () => { await new Promise((ok) => setTimeout(ok, 80)); return { eventos: emEventos({ ok: true }) }; };
    const { corpo } = await doDash(PEDIDO);
    expect(corpo.match(/^ +/)![0].length).toBeGreaterThan(3);
    expect(JSON.parse(corpo)).toMatchObject({ ok: true });
  });

  it("sem login, o Dash recebe o motivo", async () => {
    expect(JSON.parse((await doDash(PEDIDO)).corpo)).toMatchObject({ ok: false, erro: { codigo: "sem_login" } });
  });

  it("fechou o Dash no meio: o pedido para", async () => {
    await entrar();
    responder = async () => { await new Promise((ok) => setTimeout(ok, 150)); return { eventos: emEventos({ ok: true }) }; };
    await new Promise<void>((ok) => { const r = request({ host: "127.0.0.1", port: porta, method: "POST", path: "/responder", headers: { Origin: DASH, "Content-Type": "application/json" } }, (res) => { res.once("data", () => { r.destroy(); ok(); }); }); r.on("error", () => {}); r.end(JSON.stringify(PEDIDO)); });
    await vi.waitFor(() => expect(registro.at(-1)).toContain("foi fechado no meio"));
  });

  it("nenhum token aparece na tela, no registro nem no que o Dash recebe", async () => {
    await entrar();
    const tudo = [(await pedir("GET", "/")).corpo, (await pedir("GET", "/estado", { Origin: DASH })).corpo, (await doDash(PEDIDO)).corpo, registro.join()].join();
    expect(tudo).not.toMatch(/acesso-\d|renovar-\d|eyJ/);
  });
});

describe("só o Dash usa o plano", () => {
  beforeEach(() => entrar());

  it.each(["https://site-qualquer.com", "https://briefing-master.vercel.app.golpe.com", "http://localhost:3000", "null"])("%s não passa", async (origem) => {
    expect((await doDash(PEDIDO, origem)).status).toBe(403);
    const estado = await pedir("GET", "/estado", { Origin: origem });
    expect(estado.status).toBe(403);
    expect(estado.headers["access-control-allow-origin"]).toBeUndefined();
    expect(falsa.visto.respostas).toHaveLength(0);
  });

  it("pedido que não diz de onde vem também não", async () => {
    expect((await pedir("POST", "/responder", { "Content-Type": "application/json" }, JSON.stringify(PEDIDO))).status).toBe(405);
  });

  it("um endereço de fora que aponta pra este computador não passa", async () => {
    expect((await pedir("GET", "/", { Host: `golpe.com:${porta}` })).status).toBe(403);
    expect((await pedir("GET", "/estado", { Host: `golpe.com:${porta}` })).status).toBe(403);
    expect((await pedir("GET", "/", { Host: `localhost:${porta}` })).headers.location).toBe(`${casa}/`);
  });

  it("o navegador pergunta antes de mandar, e a resposta libera só o Dash", async () => {
    expect(await pedir("OPTIONS", "/responder", { Origin: DASH })).toMatchObject({ status: 204, headers: { "access-control-allow-origin": DASH, "access-control-allow-headers": "Content-Type" } });
    expect((await pedir("OPTIONS", "/responder", { Origin: "https://site-qualquer.com" })).status).toBe(403);
  });

  it("nem o Dash aperta os botões da página: entrar, sair e abrir sozinho são só dela", async () => {
    for (const rota of ["/entrar", "/sair", "/sozinho"]) expect((await apertar(rota, {}, DASH)).status).toBe(403);
    expect((await pedir("GET", "/sair")).status).toBe(404);
    expect(JSON.parse((await pedir("GET", "/estado")).corpo).login).toBe("ligado");
  });

  it("a página não abre dentro de outro site nem roda script", async () => {
    const csp = String((await pedir("GET", "/")).headers["content-security-policy"]);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("script-src");
  });
});

describe("os botões da página", () => {
  it("sair apaga o login e oferece voltar com a mesma conta", async () => {
    await entrar();
    await apertar("/sair");
    const pagina = (await pedir("GET", "/")).corpo;
    expect(pagina).toContain("O login foi apagado deste computador");
    expect(pagina).toContain("Continuar com o ChatGPT como dona@exemplo.com.br");
    expect(pagina).toContain("Usar outra conta");
  });

  it("abrir sozinho passa o programa pro Mac, e a falha conta que nada mudou", async () => {
    await entrar();
    expect((await apertar("/sozinho", { acao: "ligar" })).corpo).toContain("Já pode fechar a janela do Terminal");
    await vi.waitFor(() => expect(aoPassar).toHaveBeenCalledOnce());
    expect((await apertar("/sozinho", { acao: "desligar" })).corpo).toContain("Não abre mais sozinho");
    await vi.waitFor(() => expect(aoParar).toHaveBeenCalledOnce());
    falharAoLigar = true;
    await apertar("/sozinho", { acao: "ligar" });
    expect((await pedir("GET", "/")).corpo).toContain("O Mac não deixou o programa abrir sozinho");
    expect(aoPassar).toHaveBeenCalledOnce();
  });

  it("não sai da conta com o Dash no meio de um pedido", async () => {
    await entrar();
    let soltar = () => {};
    responder = async () => { await new Promise<void>((ok) => { soltar = ok; }); return { eventos: emEventos({ ok: true }) }; };
    const indo = doDash(PEDIDO);
    await vi.waitFor(() => expect(falsa.visto.respostas).toHaveLength(1));
    await apertar("/sair");
    expect((await pedir("GET", "/")).corpo).toContain("O Dash está usando o programa agora");
    soltar();
    expect(JSON.parse((await indo).corpo)).toMatchObject({ ok: true });
  });

  it("não autorizou: a página diz e continua pronta pra tentar", async () => {
    falsa.ajuste.negar = true;
    await entrar();
    const { corpo } = await pedir("GET", "/");
    expect(corpo).toContain("Você não autorizou");
    expect(corpo).toContain("Continuar com o ChatGPT");
  });

  it("e-mail com sinal de HTML aparece como texto", async () => {
    falsa.ajuste.email = '<img src=x>"@exemplo.com';
    await entrar();
    await pedir("GET", "/");
    expect((await pedir("GET", "/")).corpo).not.toContain("<img");
  });
});

describe("lerPedido", () => {
  it("aceita o que o Dash manda e corta o resto", () => {
    expect(lerPedido({ ...PEDIDO, fotos: ["data:image/jpeg;base64,AAAA"], pesquisar: true, esforco: "low", store: true })).toEqual({ ...PEDIDO, fotos: ["data:image/jpeg;base64,AAAA"], pesquisar: true, esforco: "low" });
    expect(lerPedido({ ...PEDIDO, esforco: "xhigh", pesquisar: "sim" })).toEqual({ ...PEDIDO, fotos: [], pesquisar: false });
  });
  it.each([
    ["sem pedido", { pedido: " " }], ["pedido gigante", { pedido: "a".repeat(200_001) }], ["sem esquema", { esquema: null }], ["nome estranho", { nome: "../x" }], ["modelo estranho", { modelo: "a b" }],
    ["foto de um site", { fotos: ["https://site.com/a.jpg"] }], ["foto demais", { fotos: Array(5).fill("data:image/png;base64,AAAA") }], ["foto que não é lista", { fotos: "x" }],
  ])("recusa %s", (_, troca) => expect(lerPedido({ ...PEDIDO, ...troca })).toBeNull());
  it("recusa o que não é pedido", () => { for (const c of [null, undefined, "x", 3, []]) expect(lerPedido(c)).toBeFalsy(); });
});
