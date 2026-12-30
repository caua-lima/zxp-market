import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";
import { corrigir, lerProva, notaDe, type ProvaNova } from "./prova";

vi.mock("server-only", () => ({}));
let banco = bancoDeMemoria({}), master = true;
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => banco.db }));
vi.mock("@/lib/api-auth", () => ({ requireAccess: async () => (master ? { email: "dono@x.com", tenantId: null } : NextResponse.json({ error: "forbidden" }, { status: 403 })) }));
const admin = await import("@/app/api/provas/route"), publica = await import("@/app/api/provas/[id]/route");

const q = (certa: number) => ({ tema: "Margem", pergunta: `Quanto sobra? ${certa}`, opcoes: ["A", "B", "C"], certa, porque: "Porque sim.", pagina: 3 });
const NOVA = { titulo: "Prova 1", aluno: "Ana", questoes: [q(0), q(2)] };
const req = (corpo?: unknown) => new Request("http://x/", corpo ? { method: "POST", body: JSON.stringify(corpo) } : undefined);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const criar = async () => ((await (await admin.POST(req({ acao: "criar", prova: NOVA }))).json()) as { id: string }).id;
beforeEach(() => { banco = bancoDeMemoria({}); master = true; });

describe("a prova", () => {
  it("recusa prova mal montada, dizendo onde", () => {
    expect(lerProva({ ...NOVA, questoes: [q(0), q(3)] })).toContain("Questão 2");
    expect(lerProva({ ...NOVA, questoes: [{ ...q(0), opcoes: ["A", "A"] }] })).toContain("repetida");
    expect(lerProva(null)).toContain("título");
    expect(lerProva({ ...NOVA, questoes: [null] })).toContain("Questão 1");
  });
  it("corrige, e não aceita prova incompleta nem resposta que não existe", () => {
    const { questoes } = lerProva(NOVA) as ProvaNova;
    expect(corrigir(questoes, { q1: 0, q2: 1 }, 5)).toEqual({ respostas: { q1: 0, q2: 1 }, acertos: 1, em: 5 });
    for (const r of [{ q1: 0 }, { q1: 0, q2: 9 }, { q1: 0, q2: "2" }, null]) expect(corrigir(questoes, r, 5)).toBeNull();
    expect(notaDe(17, 20)).toBe("8,5");
  });
  it("não entrega o gabarito antes da hora, e só vale a primeira entrega", async () => {
    const id = await criar();
    const antes = await (await publica.GET(req(), ctx(id))).text();
    expect(antes).not.toMatch(/certa|porque|pagina|Porque sim/);
    expect((await publica.POST(req({ respostas: { q1: 0 } }), ctx(id))).status).toBe(400);
    expect((await (await publica.POST(req({ respostas: { q1: 1, q2: 2 } }), ctx(id))).json()).prova).toMatchObject({ feita: true, acertos: 1, questoes: [{ marcada: 1, certa: 0, porque: "Porque sim." }, { marcada: 2 }] });
    expect((await (await publica.POST(req({ respostas: { q1: 0, q2: 2 } }), ctx(id))).json()).prova.acertos).toBe(1);
    expect((await (await admin.GET(req())).json()).provas).toMatchObject([{ id, aluno: "Ana", entrega: { acertos: 1 } }]);
  });
  it("acompanha ao vivo: guarda o que já marcou, só do que existe, e para na entrega", async () => {
    const id = await criar(), ver = async () => (await admin.POST(req({ acao: "acompanhar", id }))).json();
    const marcar = (respostas: unknown) => publica.PUT(new Request("http://x/", { method: "PUT", body: JSON.stringify({ respostas }) }), ctx(id));
    expect(await ver()).toEqual({ andamento: null, entrega: null });
    const r = await marcar({ q1: 1, q2: 9, q7: 0, __proto__: 1 });
    expect(await r.json()).toEqual({});
    expect(await ver()).toMatchObject({ andamento: { respostas: { q1: 1 } }, entrega: null });
    await publica.POST(req({ respostas: { q1: 0, q2: 2 } }), ctx(id));
    await marcar({ q1: 1 });
    expect(await ver()).toMatchObject({ andamento: null, entrega: { acertos: 2 } });
    master = false;
    expect((await admin.POST(req({ acao: "acompanhar", id }))).status).toBe(403);
  });
  it("explica cada opção errada, e nada disso sai antes da entrega", async () => {
    const boa = { ...q(0), erros: ["", "Erro B", "Erro C"], guarde: "Guarde isto" };
    expect(lerProva({ ...NOVA, questoes: [{ ...boa, erros: ["", "Erro B"] }] })).toContain("Questão 1");
    expect(lerProva({ ...NOVA, questoes: [{ ...boa, erros: ["", "Erro B", ""] }] })).toContain("errada");
    const { id } = (await (await admin.POST(req({ acao: "criar", prova: { ...NOVA, questoes: [boa] } }))).json()) as { id: string };
    expect(await (await publica.GET(req(), ctx(id))).text()).not.toMatch(/Erro B|Guarde isto/);
    expect((await (await publica.POST(req({ respostas: { q1: 1 } }), ctx(id))).json()).prova.questoes[0]).toMatchObject({ erros: ["", "Erro B", "Erro C"], guarde: "Guarde isto" });
  });
  it("corrige as questões sem mudar o link, só antes da entrega", async () => {
    const id = await criar(), nova = { ...NOVA, questoes: [{ ...q(0), pergunta: "Mudou?" }, q(2)] };
    expect((await admin.POST(req({ acao: "corrigir", id, prova: { ...nova, questoes: [] } }))).status).toBe(400);
    expect((await admin.POST(req({ acao: "corrigir", id, prova: nova }))).status).toBe(200);
    expect((await (await publica.GET(req(), ctx(id))).json()).prova.questoes[0].pergunta).toBe("Mudou?");
    await publica.POST(req({ respostas: { q1: 0, q2: 2 } }), ctx(id));
    expect((await admin.POST(req({ acao: "corrigir", id, prova: NOVA }))).status).toBe(409);
    expect((await (await publica.GET(req(), ctx(id))).json()).prova).toMatchObject({ acertos: 2, questoes: [{ pergunta: "Mudou?" }, {}] });
  });
  it("reabrir e apagar são só do Master; código errado não abre nada", async () => {
    const id = await criar();
    await publica.POST(req({ respostas: { q1: 0, q2: 2 } }), ctx(id));
    master = false;
    expect((await admin.POST(req({ acao: "apagar", id }))).status).toBe(403);
    expect((await admin.GET(req())).status).toBe(403);
    master = true;
    await admin.POST(req({ acao: "reabrir", id }));
    expect((await (await publica.GET(req(), ctx(id))).json()).prova.feita).toBe(false);
    await admin.POST(req({ acao: "apagar", id }));
    for (const x of [id, "abc", "../x"]) expect((await publica.GET(req(), ctx(x))).status).toBe(404);
  });
});
