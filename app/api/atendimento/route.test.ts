import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * As rotas do Atendimento: quem pode, o que entra, e como o erro sai. O módulo
 * que fala com o ML é falso aqui (ver lib/ml/atendimento.test.ts pro envio em
 * si) — nenhuma chamada ao Mercado Livre.
 */

const requireAccess = vi.fn();
vi.mock("@/lib/api-auth", () => ({ requireAccess: (...a: unknown[]) => requireAccess(...a) }));
vi.mock("@/lib/ml/vendedor", () => ({ sellerIdAtual: vi.fn(async () => "2420261535") }));
vi.mock("@/lib/ml/fetch-ml", () => ({ EsperaExcedeOrcamento: class extends Error {} }));

class FalhaDoAtendimento extends Error {
  constructor(public readonly erro: { codigo: string; mensagem: string; http: number }) { super(erro.mensagem); }
}
const ml = {
  listarPerguntasAbertas: vi.fn(async () => []),
  lerPerguntaDaLoja: vi.fn(async () => null as unknown),
  responderPergunta: vi.fn(async () => ({ ok: true })),
  listarConversasAguardando: vi.fn(async () => ({ conversas: [], avisoParcial: null })),
  lerConversaDaLoja: vi.fn(async () => ({ packId: "1" })),
  responderConversa: vi.fn(async () => ({ ok: true, emRevisao: false, trecho: "" })),
};
vi.mock("@/lib/ml/atendimento", () => ({ ...ml, FalhaDoAtendimento }));

const quemAtende = { email: "dono@loja.com", uid: "u", role: "owner", papel: "owner", permissoesEdicao: [] };
const post = (url: string, corpo: unknown) => new Request(url, { method: "POST", body: JSON.stringify(corpo), headers: { "content-type": "application/json" } });

let perguntas: typeof import("./perguntas/route");
let conversas: typeof import("./conversas/route");
beforeEach(async () => {
  vi.clearAllMocks();
  requireAccess.mockResolvedValue(quemAtende);
  perguntas = await import("./perguntas/route");
  conversas = await import("./conversas/route");
});

describe("quem pode", () => {
  it("as quatro portas pedem a capacidade de atender — e sem ela nada chega ao ML", async () => {
    requireAccess.mockResolvedValue(NextResponse.json({ error: "forbidden" }, { status: 403 }));
    const respostas = await Promise.all([
      perguntas.GET(new Request("http://x/api/atendimento/perguntas")),
      perguntas.POST(post("http://x/api/atendimento/perguntas", { id: "1", texto: "oi" })),
      conversas.GET(new Request("http://x/api/atendimento/conversas")),
      conversas.POST(post("http://x/api/atendimento/conversas", { pack: "1", texto: "oi", idEnvio: "rascunho01" })),
    ]);
    expect(respostas.map((r) => r.status)).toEqual([403, 403, 403, 403]);
    for (const chamada of requireAccess.mock.calls) expect(chamada[1]).toEqual({ capacidade: "atender_clientes" });
    for (const f of Object.values(ml)) expect(f).not.toHaveBeenCalled();
  });
});

describe("o que entra", () => {
  it("id de pergunta e pack só numéricos; rascunho com id válido", async () => {
    expect((await perguntas.POST(post("http://x", { id: "../1", texto: "oi" }))).status).toBe(400);
    expect((await perguntas.GET(new Request("http://x/?id=abc"))).status).toBe(400);
    expect((await conversas.POST(post("http://x", { pack: "1/2", texto: "oi", idEnvio: "rascunho01" }))).status).toBe(400);
    expect((await conversas.POST(post("http://x", { pack: "123", texto: "oi", idEnvio: "x" }))).status).toBe(400);
    expect((await conversas.GET(new Request("http://x/?pack=1%2F2"))).status).toBe(400);
    expect(ml.responderPergunta).not.toHaveBeenCalled();
    expect(ml.responderConversa).not.toHaveBeenCalled();
  });

  it("resposta leva quem respondeu (do login, nunca do corpo)", async () => {
    await perguntas.POST(post("http://x", { id: "13456789012", texto: "Tem sim", por: "outro@x.com" }));
    expect(ml.responderPergunta).toHaveBeenCalledWith("13456789012", "Tem sim", "2420261535", "dono@loja.com");
    await conversas.POST(post("http://x", { pack: "2000009876543210", texto: "Já foi", idEnvio: "rascunho01" }));
    expect(ml.responderConversa).toHaveBeenCalledWith("2000009876543210", "Já foi", "rascunho01", "2420261535", "dono@loja.com");
  });
});

describe("como o erro sai", () => {
  it("a recusa traduzida vira o status e a mensagem dela, sem cache", async () => {
    ml.responderPergunta.mockRejectedValueOnce(new FalhaDoAtendimento({ codigo: "pergunta_indisponivel", mensagem: "Já respondida", http: 409 }));
    const r = await perguntas.POST(post("http://x", { id: "1", texto: "oi" }));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ error: "pergunta_indisponivel", mensagem: "Já respondida" });
    expect(r.headers.get("cache-control")).toContain("no-store");
  });

  it("pergunta que não é da loja: 404", async () => {
    const r = await perguntas.GET(new Request("http://x/?id=13456789012"));
    expect(r.status).toBe(404);
  });

  it("token ausente vira pedido pra reconectar, não 500", async () => {
    ml.listarPerguntasAbertas.mockRejectedValueOnce(new Error("Token ML não encontrado"));
    const r = await perguntas.GET(new Request("http://x/"));
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ error: "token" });
  });
});
