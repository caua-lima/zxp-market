import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirCofre } from "./cofre.mjs";
import { criarLogin } from "./login.mjs";
import { abrirOpenAIDeMentira } from "./openai-de-mentira.mjs";

const ENDERECO = "http://127.0.0.1:47823";
let pasta: string, falsa: Awaited<ReturnType<typeof abrirOpenAIDeMentira>>, relogio: number;
const criar = () => criarLogin({ cofre: abrirCofre(pasta), endereco: ENDERECO, openai: falsa.openai, agora: () => relogio });

/** A pessoa clica, entra na OpenAI e o navegador volta pro programa. */
async function entrar(login: ReturnType<typeof criar>, cliente?: string) {
  const r = await fetch(login.comecar(cliente), { redirect: "manual" });
  return login.terminar(new URL(r.headers.get("location")!).searchParams);
}

beforeEach(async () => { pasta = mkdtempSync(path.join(tmpdir(), "programa-")); falsa = await abrirOpenAIDeMentira(); relogio = Date.now(); });
afterEach(async () => { await falsa.fechar(); rmSync(pasta, { recursive: true, force: true }); });

describe("entrar com o ChatGPT", () => {
  it("a primeira vez registra o programa e guarda o número que a OpenAI deu", async () => {
    const login = criar();
    expect(login.situacao()).toMatchObject({ login: "sem_login", contas: [] });
    expect(await entrar(login)).toEqual({ ok: true, primeira: true });

    const [a] = falsa.visto.autorizacoes;
    expect(Object.fromEntries(a)).toMatchObject({
      client_id: "dynamic_agent_client", agent_name_hint: "Programa do Dash", redirect_uri: `${ENDERECO}/auth/callback`, response_type: "code", code_challenge_method: "S256",
      scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct", resource: falsa.openai.api,
    });
    expect(a.get("ext_agent_host_id")).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(a.has("prompt")).toBe(false);
    expect(login.situacao()).toMatchObject({ login: "ligado", email: "dona@exemplo.com.br" });
    expect(login.situacao().ativa).toMatch(/^oaiapp_/);
    expect(await login.token()).toEqual({ ok: true, token: "acesso-1" });
  });

  it("o arquivo do login só abre pro dono do computador", async () => {
    await entrar(criar());
    expect(statSync(path.join(pasta, "contas.json")).mode & 0o777).toBe(0o600);
  });

  it("fechar e abrir o programa não pede o login de novo", async () => {
    await entrar(criar());
    expect(await criar().token()).toEqual({ ok: true, token: "acesso-1" });
  });

  it("entrar de novo usa o mesmo registro e o mesmo número do Mac, sem se apresentar outra vez", async () => {
    const login = criar();
    await entrar(login);
    const { ativa } = login.situacao();
    expect(await entrar(login, ativa!)).toEqual({ ok: true, primeira: false });
    const [a, b] = falsa.visto.autorizacoes;
    expect(b.get("client_id")).toBe(ativa);
    expect(b.get("ext_agent_host_id")).toBe(a.get("ext_agent_host_id"));
    expect(b.has("agent_name_hint")).toBe(false);
    expect(b.get("login_hint")).toBe("dona@exemplo.com.br");
    expect(b.get("id_token_hint")).toBeTruthy();
    expect(login.situacao().contas).toHaveLength(1);
  });

  it("duas contas ficam separadas, e a última que entrou é a que vale", async () => {
    const login = criar();
    await entrar(login);
    Object.assign(falsa.ajuste, { pessoa: "pessoa-2", email: "outra@exemplo.com.br" });
    await entrar(login);
    expect(login.situacao().contas.map((c) => c.email)).toEqual(["dona@exemplo.com.br", "outra@exemplo.com.br"]);
    expect(login.situacao().email).toBe("outra@exemplo.com.br");
  });

  it("escolheu uma conta e entrou com outra: não troca nada", async () => {
    const login = criar();
    await entrar(login);
    falsa.ajuste.pessoa = "pessoa-2";
    expect(await entrar(login, login.situacao().ativa!)).toMatchObject({ ok: false, texto: expect.stringContaining("conta diferente") });
    expect(await login.token()).toEqual({ ok: true, token: "acesso-1" });
  });

  it("não autorizou: diz isso e não guarda nada", async () => {
    falsa.ajuste.negar = true;
    const login = criar();
    expect(await entrar(login)).toMatchObject({ ok: false, texto: expect.stringContaining("não autorizou") });
    expect(login.situacao().contas).toEqual([]);
  });

  it("entrou sem liberar o plano: avisa, e da próxima vez a pergunta aparece", async () => {
    falsa.ajuste.escopos = "openid profile email offline_access";
    const login = criar();
    await entrar(login);
    expect(login.situacao().login).toBe("sem_plano");
    expect(await login.token()).toMatchObject({ ok: false, erro: { codigo: "sem_plano" } });
    falsa.ajuste.escopos += " resource.invoke chatgpt.tokens.use.direct";
    await entrar(login, login.situacao().ativa!);
    expect(falsa.visto.autorizacoes[1].get("prompt")).toBe("consent");
    expect(login.situacao().login).toBe("ligado");
  });
});

describe("um login que não é da OpenAI não entra", () => {
  const recusado = async () => { const login = criar(); const r = await entrar(login); expect(login.situacao().contas).toEqual([]); return r; };

  it("assinatura de outra chave", async () => { falsa.ajuste.assinarErrado = true; expect(await recusado()).toMatchObject({ ok: false }); });
  it.each([
    ["feito pra outro programa", { aud: ["oaiapp_outro"] }], ["pra dois programas, sem dizer qual pediu", { aud: ["oaiapp_outro", "x"] }], ["de outro emissor", { iss: "https://auth.exemplo.com" }],
    ["de outra tentativa", { nonce: "velho" }], ["vencido", { exp: 1 }], ["sem dizer de quem é", { sub: "" }],
  ])("%s", async (_, troca) => { falsa.ajuste.mexerNoLogin = (d: object) => ({ ...d, ...troca }); expect(await recusado()).toMatchObject({ ok: false }); });

  it("resposta que ninguém pediu, repetida ou atrasada", async () => {
    const login = criar(), volta = async () => new URL((await fetch(login.comecar(), { redirect: "manual" })).headers.get("location")!).searchParams;
    expect(await login.terminar(new URLSearchParams({ state: "inventado", code: "x", client_id: "oaiapp_x" }))).toMatchObject({ ok: false });
    const q = await volta();
    expect(await login.terminar(q)).toMatchObject({ ok: true });
    expect(await login.terminar(q)).toMatchObject({ ok: false });
    const atrasada = await volta();
    relogio += 16 * 60_000;
    expect(await login.terminar(atrasada)).toMatchObject({ ok: false });
  });

  it("resposta sem o número do programa, ou com outro", async () => {
    const login = criar(), q = new URL((await fetch(login.comecar(), { redirect: "manual" })).headers.get("location")!).searchParams;
    q.delete("client_id");
    expect(await login.terminar(q)).toMatchObject({ ok: false });
    await entrar(login);
    const deNovo = new URL((await fetch(login.comecar(login.situacao().ativa!), { redirect: "manual" })).headers.get("location")!).searchParams;
    deNovo.set("client_id", "oaiapp_outro");
    expect(await login.terminar(deNovo)).toMatchObject({ ok: false });
    expect(login.situacao().contas).toHaveLength(1);
  });
});

describe("renovar a autorização", () => {
  it("renova sozinho perto de vencer, e guarda a chave nova", async () => {
    const login = criar();
    await entrar(login);
    relogio += 56 * 60_000;
    expect(await login.token()).toEqual({ ok: true, token: "acesso-2" });
    const p = falsa.visto.tokens[1];
    expect(Object.fromEntries(p)).toEqual({ grant_type: "refresh_token", client_id: login.situacao().ativa, refresh_token: "renovar-1", resource: falsa.openai.api });
    expect(readFileSync(path.join(pasta, "contas.json"), "utf8")).toContain("renovar-2");
    relogio += 56 * 60_000;
    expect(await login.token()).toEqual({ ok: true, token: "acesso-3" });
  });

  it("dois pedidos juntos renovam uma vez só", async () => {
    const login = criar();
    await entrar(login);
    relogio += 60 * 60_000;
    expect(await Promise.all([login.token(), login.token()])).toEqual([{ ok: true, token: "acesso-2" }, { ok: true, token: "acesso-2" }]);
    expect(falsa.visto.tokens).toHaveLength(2);
  });

  it("OpenAI fora do ar não apaga o login", async () => {
    const login = criar();
    await entrar(login);
    relogio += 60 * 60_000;
    falsa.ajuste.renovarFalha = "fora_do_ar";
    expect(await login.token()).toMatchObject({ ok: false, erro: { codigo: "indisponivel", repetir: true } });
    falsa.ajuste.renovarFalha = "";
    expect(await login.token()).toEqual({ ok: true, token: "acesso-2" });
  });

  it("cortou o acesso nas configurações do ChatGPT: pede pra entrar, com o mesmo registro", async () => {
    const login = criar();
    await entrar(login);
    const { ativa } = login.situacao();
    relogio += 60 * 60_000;
    falsa.ajuste.renovarFalha = "invalid_grant";
    expect(await login.token()).toMatchObject({ ok: false, erro: { codigo: "sem_login", repetir: false } });
    expect(login.situacao()).toMatchObject({ login: "sem_login", ativa, contas: [{ cliente: ativa }] });
  });
});

describe("sair", () => {
  it("encerra na OpenAI e apaga os tokens daqui", async () => {
    const login = criar();
    await entrar(login);
    expect(await login.sair()).toEqual({ confirmado: true });
    expect(Object.fromEntries(falsa.visto.saidas[0])).toMatchObject({ token: "renovar-1", token_type_hint: "refresh_token" });
    const guardado = readFileSync(path.join(pasta, "contas.json"), "utf8");
    expect(guardado).not.toMatch(/acesso-|renovar-|eyJ/);
    expect(login.situacao()).toMatchObject({ login: "sem_login", email: "", contas: [{ email: "dona@exemplo.com.br" }] });
  });

  it("sem internet, sai daqui e conta que a OpenAI não confirmou", async () => {
    const login = criar();
    await entrar(login);
    await falsa.fechar();
    expect(await login.sair()).toEqual({ confirmado: false });
    expect(login.situacao().login).toBe("sem_login");
    falsa = await abrirOpenAIDeMentira();
  });
});

it("arquivo estragado não trava o programa: começa sem login", () => {
  writeFileSync(path.join(pasta, "contas.json"), "{ pela metade");
  expect(criar().situacao()).toEqual({ login: "sem_login", email: "", ativa: null, contas: [] });
});
