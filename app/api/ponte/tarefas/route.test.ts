import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-auth", () => ({ acessoPorEmail: vi.fn(async (_r: Request, email: string) => ({ email, nome: "Dono" })) }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: vi.fn(() => ({})) }));
vi.mock("@/lib/ponte-tasks-run", () => ({ sincronizarPonteTasks: vi.fn(async () => ({ tarefas: [], ausentes: [] })) }));

const SEGREDO = "s".repeat(40);
const chamar = async (auth?: string, corpo: unknown = {}) => {
  const { POST } = await import("./route");
  return POST(new Request("https://x.com/api/ponte/tarefas", {
    method: "POST", headers: auth ? { authorization: auth } : {}, body: JSON.stringify(corpo),
  }));
};

describe("POST /api/ponte/tarefas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ZXP_PONTE_SEGREDO", SEGREDO);
    vi.stubEnv("ZXP_PONTE_EMAIL", " Dono@ZXP.com ");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("sem configuração (ou com segredo curto) fica desligada", async () => {
    vi.stubEnv("ZXP_PONTE_SEGREDO", "curto");
    expect((await chamar("Bearer curto")).status).toBe(501);
    vi.stubEnv("ZXP_PONTE_SEGREDO", SEGREDO);
    vi.stubEnv("ZXP_PONTE_EMAIL", "");
    expect((await chamar(`Bearer ${SEGREDO}`)).status).toBe(501);
  });

  it("sem o segredo certo não chega nem perto do banco", async () => {
    const { acessoPorEmail } = await import("@/lib/api-auth");
    expect((await chamar()).status).toBe(401);
    expect((await chamar("Bearer errado")).status).toBe(401);
    expect(acessoPorEmail).not.toHaveBeenCalled();
  });

  it("a pessoa vem da configuração, nunca do pedido", async () => {
    const { sincronizarPonteTasks } = await import("@/lib/ponte-tasks-run");
    const r = await chamar(`Bearer ${SEGREDO}`, { email: "gabriela@zxp.com" });
    expect(r.status).toBe(200);
    expect(vi.mocked(sincronizarPonteTasks).mock.calls[0][1]).toEqual({ email: "dono@zxp.com", nome: "Dono" });
  });

  it("quem perdeu o acesso ao time perde a ponte; corpo torto é recusado", async () => {
    const { acessoPorEmail } = await import("@/lib/api-auth");
    vi.mocked(acessoPorEmail).mockResolvedValueOnce(null);
    expect((await chamar(`Bearer ${SEGREDO}`)).status).toBe(403);
    expect((await chamar(`Bearer ${SEGREDO}`, { excluir: "tudo" })).status).toBe(400);
  });
});
