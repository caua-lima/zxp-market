import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { podeCapacidade, type Capacidade } from "@/lib/domain/capacidades";
import { validarDeepLink } from "@/lib/domain/deep-link";
import type { Papel } from "@/lib/domain/types";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** O "não sei" de ponta a ponta, com banco em memória: pergunta → aviso → resposta → aprendizado. */
vi.mock("server-only", () => ({}));
const TIME = {
  "dono@x.com": { email: "dono@x.com", role: "owner", displayName: "Cauã Exemplo" },
  "ana@x.com": { email: "ana@x.com", role: "owner", displayName: "Ana Exemplo" },
  "bia@x.com": { email: "bia@x.com", role: "equipe", displayName: "Bia" },
};
let banco = bancoDeMemoria({ controleAcesso: TIME });
const quem = { email: "ana@x.com", papel: "owner" as Papel };
vi.mock("@/lib/api-auth", () => ({
  requireAccess: async (_r: Request, o: { capacidade: Capacidade }) => podeCapacidade(quem.papel, undefined, o.capacidade) ? { email: quem.email, papel: quem.papel, tenantId: "t" } : NextResponse.json({ error: "forbidden" }, { status: 403 }),
}));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => banco.db }));
vi.mock("@/lib/empresas", () => ({ caminhoDoTime: () => "controleAcesso" }));
type Evento = { type: string; title: string; body: string; deepLink: string; dedupeKey: string };
const publicar = vi.fn(async (..._a: unknown[]) => ({ created: true }));
vi.mock("@/lib/notification-dispatch", () => ({ criarEventoEPublicar: (...a: unknown[]) => publicar(...a), especDoPush: (...a: unknown[]) => a }));

const saber = await import("./saber/route"), duvidas = await import("./duvidas/route");
const como = (email: keyof typeof TIME) => { quem.email = email; quem.papel = TIME[email].role as Papel; };
const post = async (f: (r: Request) => Promise<Response>, corpo: unknown) => { const r = await f(new Request("http://x/api/robo", { method: "POST", body: JSON.stringify(corpo) })); return { status: r.status, j: await r.json() }; };
const ler = async () => (await saber.GET(new Request("http://x/api/robo/saber"))).json();
const avisos = () => publicar.mock.calls.map((c) => ({ ...(c[0] as Evento), para: (c[2] as { audiencia: string[] }).audiencia }));

beforeEach(() => { banco = bancoDeMemoria({ controleAcesso: TIME }); publicar.mockClear(); como("ana@x.com"); vi.useFakeTimers({ now: Date.parse("2026-03-20T14:00:00-03:00"), toFake: ["Date"] }); });

describe("o que o robô não sabe", () => {
  it("a pergunta vai só para o dono, e a mesma pergunta não avisa duas vezes", async () => {
    const p = { acao: "perguntar", pergunta: "  Posso trocar a   foto do anúncio?", aba: "ads" };
    const r = await post(duvidas.POST, p);
    expect(r.j).toMatchObject({ nova: true, avisado: true, ensino: false });
    expect(r.j.duvidas).toMatchObject([{ pergunta: "Posso trocar a foto do anúncio?", de: "Ana", minha: true, situacao: "aberta" }]);
    expect((await post(duvidas.POST, { ...p, pergunta: "posso trocar a foto do anuncio" })).j).toMatchObject({ nova: false });
    expect(avisos()).toMatchObject([{ type: "robot_question", para: ["dono@x.com"], title: "Ana perguntou ao robô", body: "Posso trocar a foto do anúncio?" }]);
    expect(validarDeepLink(avisos()[0].deepLink, "https://app.exemplo.com")).toBe("/?tab=dashboard&tipo=robo");
    // Nenhum e-mail sai para a tela.
    expect(JSON.stringify(r.j)).not.toContain("@");
  });

  it("a resposta volta para quem perguntou e o robô aprende", async () => {
    await post(duvidas.POST, { acao: "perguntar", pergunta: "Posso trocar a foto?", aba: "ads" });
    como("dono@x.com");
    const { duvidas: [d], ensino } = await ler();
    expect(ensino).toBe(true);
    const r = await post(duvidas.POST, { acao: "responder", id: d.id, resposta: "Pode, menos a principal.", quanto: "sempre" });
    expect(r.j).toMatchObject({ aprendi: true, saber: [{ pergunta: "Posso trocar a foto?", resposta: "Pode, menos a principal.", por: "Cauã" }], duvidas: [{ situacao: "respondida" }] });
    expect(avisos()[1]).toMatchObject({ type: "robot_answer", para: ["ana@x.com"], title: "Cauã respondeu sua dúvida", body: "Pode, menos a principal." });
    expect((await post(duvidas.POST, { acao: "responder", id: d.id, resposta: "De novo", quanto: "sempre" })).status).toBe(409);
  });

  it("só daquela vez não ensina; de campanha ensina com o dia", async () => {
    const campanha = { id: "77", nome: "Caneca - Full" };
    await post(duvidas.POST, { acao: "perguntar", pergunta: "Mexo hoje?", aba: "ads" });
    await post(duvidas.POST, { acao: "perguntar", pergunta: "Mexo nela?", aba: "ads", campanha, oQueEuDisse: "Suba o ROAS." });
    como("dono@x.com");
    const [a, b] = (await ler()).duvidas;
    expect((await post(duvidas.POST, { acao: "responder", id: a.id, resposta: "Hoje não.", quanto: "so_esta" })).j).toMatchObject({ aprendi: false, saber: [] });
    expect((await post(duvidas.POST, { acao: "responder", id: b.id, resposta: "Espera a foto nova.", quanto: "campanha", ate: "2026-03-25", segurar: true })).j.saber).toMatchObject([{ campanha, ate: "2026-03-25", segurar: true }]);
    expect(b.oQueEuDisse).toBe("Suba o ROAS.");
  });

  it("descartar fecha sem avisar ninguém", async () => {
    await post(duvidas.POST, { acao: "perguntar", pergunta: "Teste de pergunta", aba: "ads" });
    como("dono@x.com");
    const [d] = (await ler()).duvidas;
    expect((await post(duvidas.POST, { acao: "descartar", id: d.id })).j.duvidas).toMatchObject([{ situacao: "descartada" }]);
    expect(avisos()).toHaveLength(1);
  });
});

describe("quem ensina", () => {
  it("só o dono ensina, corrige, tira e responde; a equipe nem lê", async () => {
    como("dono@x.com");
    const { j } = await post(saber.POST, { acao: "ensinar", pergunta: "Faço kit?", resposta: "Não." });
    const id = j.saber[0].id;
    como("ana@x.com");
    expect((await ler()).saber).toHaveLength(1);
    for (const c of [{ acao: "ensinar", pergunta: "Faço kit?", resposta: "Sim." }, { acao: "apagar", id }]) expect((await post(saber.POST, c)).status).toBe(403);
    expect((await post(duvidas.POST, { acao: "responder", id, resposta: "x y", quanto: "sempre" })).status).toBe(403);
    como("bia@x.com");
    expect((await saber.GET(new Request("http://x"))).status).toBe(403);
    expect((await post(duvidas.POST, { acao: "perguntar", pergunta: "Oi, tudo bem?" })).status).toBe(403);
    como("dono@x.com");
    expect((await post(saber.POST, { acao: "ensinar", id, pergunta: "Faço kit?", resposta: "Só no Natal.", ate: "2026-12-26" })).j.saber).toMatchObject([{ id, resposta: "Só no Natal.", ate: "2026-12-26" }]);
    expect((await post(saber.POST, { acao: "apagar", id })).j.saber).toEqual([]);
    expect((await post(saber.POST, { acao: "apagar", id })).status).toBe(404);
  });
  it("recado de campanha não precisa de pergunta; dia que passou e texto vazio são recusados", async () => {
    como("dono@x.com");
    const campanha = { id: "77", nome: "Caneca - Full" };
    expect((await post(saber.POST, { acao: "ensinar", resposta: "Não mexe.", campanha, segurar: true, ate: "2026-03-25" })).j.saber).toMatchObject([{ pergunta: "Recado sobre Caneca - Full", segurar: true }]);
    for (const c of [{ resposta: "a", campanha }, { pergunta: "Oi?", resposta: "" }, { resposta: "Sem pergunta" }, { resposta: "Ok, sim", campanha: { id: "a b" } }, { pergunta: "Faço kit?", resposta: "Sim", ate: "2026-03-19" }]) {
      expect((await post(saber.POST, { acao: "ensinar", ...c })).status, JSON.stringify(c)).toBe(400);
    }
  });
  it("acha o dono uma vez só e depois lê dois documentos", async () => {
    como("dono@x.com");
    await ler();
    const antes = banco.leituras();
    await ler();
    // Dois do robô e dois da chave da IA.
    expect(banco.leituras() - antes).toBe(4);
  });
  it("sem ninguém com o nome dele, todo Master ensina", async () => {
    banco = bancoDeMemoria({ controleAcesso: { "ana@x.com": TIME["ana@x.com"], "leo@x.com": { email: "leo@x.com", role: "owner", displayName: "Leo" } } });
    expect((await ler()).ensino).toBe(true);
    await post(duvidas.POST, { acao: "perguntar", pergunta: "Posso trocar a foto?", aba: "ads" });
    expect(avisos()[0].para).toEqual(["leo@x.com"]);
  });
});
