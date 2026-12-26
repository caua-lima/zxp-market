import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";
import { abrirIA, apagarChave, estadoDaIA, guardarChave, mudarLimite, pareceChave, somarGasto } from "./chave";

const CHAVE = `sk-proj-${"a1B2".repeat(12)}WXYZ`;
const AGORA = Date.parse("2026-12-26T12:00:00Z");
const antes = { ...process.env };

beforeEach(() => { process.env.SENHAS_COFRE_CHAVE = "segredo-de-teste"; delete process.env.OPENAI_API_KEY; });
afterEach(() => { process.env = { ...antes }; });

describe("chave da OpenAI", () => {
  it("fica cifrada no banco e só o final aparece", async () => {
    const { db, col } = bancoDeMemoria({});
    await guardarChave(db, ` ${CHAVE}\n`, "dono@x.com", AGORA);
    expect(JSON.stringify(col("ia_config").get("openai"))).not.toContain(CHAVE.slice(8, 30));
    const e = await estadoDaIA(db, AGORA);
    expect(e).toMatchObject({ ligada: true, origem: "dash", final: "WXYZ", por: "dono@x.com", limiteUsd: 10, gastoUsd: 0 });
    expect(JSON.stringify(e)).not.toContain("sk-");
    expect(await abrirIA(db, "imagem", AGORA)).toEqual({ ok: true, chave: CHAVE });
  });

  it("sem chave guardada usa a da Vercel; sem nenhuma, explica o outro caminho", async () => {
    const { db } = bancoDeMemoria({});
    expect(await abrirIA(db, "imagem", AGORA)).toMatchObject({ ok: false, codigo: "sem_chave" });
    process.env.OPENAI_API_KEY = CHAVE;
    expect(await estadoDaIA(db, AGORA)).toMatchObject({ ligada: true, origem: "vercel" });
    expect(await abrirIA(db, "imagem", AGORA)).toEqual({ ok: true, chave: CHAVE });
  });

  it("se o segredo do servidor mudou, avisa que precisa colar de novo", async () => {
    const { db } = bancoDeMemoria({});
    await guardarChave(db, CHAVE, "dono@x.com", AGORA);
    process.env.SENHAS_COFRE_CHAVE = "outro";
    expect(await estadoDaIA(db, AGORA)).toMatchObject({ ligada: false, ilegivel: true, final: "" });
  });

  it("apagar a chave não apaga o limite escolhido", async () => {
    const { db } = bancoDeMemoria({});
    await guardarChave(db, CHAVE, "dono@x.com", AGORA);
    await mudarLimite(db, 25);
    await apagarChave(db);
    expect(await estadoDaIA(db, AGORA)).toMatchObject({ ligada: false, ilegivel: false, limiteUsd: 25 });
  });

  it("reconhece colagem errada", () => {
    expect([pareceChave(CHAVE), pareceChave(` ${CHAVE} `), pareceChave("minha senha"), pareceChave("sk-curta"), pareceChave(null)]).toEqual([true, true, false, false, false]);
  });
});

describe("gasto do mês", () => {
  it("soma, trava no limite e zera sozinho na virada do mês", async () => {
    const { db } = bancoDeMemoria({});
    await guardarChave(db, CHAVE, "dono@x.com", AGORA);
    await mudarLimite(db, 0.2);
    await Promise.all([somarGasto(db, "imagem", 0.05, AGORA), somarGasto(db, "imagem", 0.05, AGORA), somarGasto(db, "escrever", 0.06, AGORA)]);
    expect(await estadoDaIA(db, AGORA)).toMatchObject({ gastoUsd: 0.16, imagens: 2 });
    const r = await abrirIA(db, "imagem", AGORA);
    expect(r).toMatchObject({ ok: false, codigo: "limite_do_mes" });
    expect(!r.ok && r.texto).toContain("US$ 0,16 de US$ 0,20");
    expect((await abrirIA(db, "imagem", Date.parse("2027-01-02T12:00:00Z"))).ok).toBe(true);
  });
});
