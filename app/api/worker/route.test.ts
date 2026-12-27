import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { varrerInbox } from "@/lib/ml/webhook-inbox";
import { varrerEntregasPendentes } from "@/lib/notification-dispatch";
import { registrarExecucaoDoCron } from "@/lib/cron-heartbeat";
import { verificarEntradaNoFull } from "@/lib/ml/entrada-full";
import { avaliarMarcosSeDevido } from "@/lib/marcos-gatilho";

/**
 * O worker frequente (S09): varre inbox do webhook e outbox de push, carimba a
 * execução. Dependências mockadas — o que as varreduras fazem tem teste próprio
 * contra o emulador; aqui é a orquestração da rota.
 */

vi.mock("@/lib/ml/webhook-inbox", () => ({ varrerInbox: vi.fn() }));
vi.mock("@/lib/notification-dispatch", () => ({ varrerEntregasPendentes: vi.fn() }));
vi.mock("@/lib/cron-heartbeat", () => ({ registrarExecucaoDoCron: vi.fn(async () => undefined) }));
vi.mock("@/lib/financeiro/lembretes-run", () => ({ avisarContasSeDevido: vi.fn(async () => ({ rodou: false, motivo: "ja_feita" })) }));
vi.mock("@/lib/ml/entrada-full", () => ({ verificarEntradaNoFull: vi.fn() }));
vi.mock("@/lib/marcos-gatilho", () => ({ avaliarMarcosSeDevido: vi.fn() }));
vi.mock("@/lib/notification-rajada", () => ({ reconciliarResumosDeRajada: vi.fn(async () => ({ janelas: 0, recriados: 0 })) }));
vi.mock("@/lib/notification-outbox", () => ({ dependenciasReais: vi.fn(() => ({})) }));
vi.mock("@/lib/ml/notificar-venda", () => ({ montarPayloadDoResumo: vi.fn() }));

const chamada = (auth?: string) => new Request("https://exemplo.com/api/worker", {
  headers: auth ? { authorization: auth } : {},
});

describe("/api/worker (S09)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "segredo-de-teste";
    vi.mocked(varrerInbox).mockResolvedValue({ elegiveis: 1, feitos: 1, descartados: 0, falhas: 0, parouPorTempo: false });
    vi.mocked(varrerEntregasPendentes).mockResolvedValue({ reivindicadas: 2 } as never);
    vi.mocked(verificarEntradaNoFull).mockResolvedValue({ acompanhados: [], avisos: [], pulou: true } as never);
    vi.mocked(avaliarMarcosSeDevido).mockResolvedValue({ avaliou: false, motivo: "em_dia" });
  });

  it("sem o segredo, 401 e nada é varrido", async () => {
    const r = await GET(chamada());
    expect(r.status).toBe(401);
    expect(await GET(chamada("Bearer errado")).then((x) => x.status)).toBe(401);
    expect(varrerInbox).not.toHaveBeenCalled();
    expect(varrerEntregasPendentes).not.toHaveBeenCalled();
  });

  it("varre o inbox ANTES do outbox — o push que sair do inbox é entregue na mesma chamada", async () => {
    const ordem: string[] = [];
    vi.mocked(varrerInbox).mockImplementation(async () => { ordem.push("inbox"); return { elegiveis: 0, feitos: 0, descartados: 0, falhas: 0, parouPorTempo: false }; });
    vi.mocked(varrerEntregasPendentes).mockImplementation(async () => { ordem.push("outbox"); return {} as never; });
    const r = await POST(chamada("Bearer segredo-de-teste"));
    expect(r.status).toBe(200);
    expect(ordem).toEqual(["inbox", "outbox"]);
  });

  it("carimba a execução no documento PRÓPRIO do worker, separado do cron diário", async () => {
    await GET(chamada("Bearer segredo-de-teste"));
    expect(registrarExecucaoDoCron).toHaveBeenCalledWith(expect.objectContaining({ inbox: expect.any(Object) }), "worker", expect.any(Object));
  });

  it("uma varredura falhando não impede a outra nem o carimbo; ok=false conta o que houve", async () => {
    vi.mocked(varrerInbox).mockRejectedValue(new Error("firestore fora"));
    const r = await GET(chamada("Bearer segredo-de-teste"));
    expect(r.status).toBe(200);
    expect(varrerEntregasPendentes).toHaveBeenCalled();
    expect(registrarExecucaoDoCron).toHaveBeenCalled();
    expect(await r.json()).toMatchObject({ ok: false, inbox: null, estado: "falha" });
    expect(r.headers.get("x-worker-estado")).toBe("falha");
    // falha não move o carimbo de sucesso
    expect(registrarExecucaoDoCron).toHaveBeenCalledWith(expect.anything(), "worker", { sucesso: false, estado: "falha" });
  });

  it("N06: tudo completo responde estado ok no corpo e no cabeçalho, e carimba sucesso", async () => {
    const r = await GET(chamada("Bearer segredo-de-teste"));
    expect(r.headers.get("x-worker-estado")).toBe("ok");
    expect(await r.json()).toMatchObject({ ok: true, estado: "ok" });
    expect(registrarExecucaoDoCron).toHaveBeenCalledWith(expect.anything(), "worker", { sucesso: true, estado: "ok" });
  });

  it("N06: Full quebrado conta — estado parcial, não ok", async () => {
    vi.mocked(verificarEntradaNoFull).mockRejectedValue(new Error("ml fora"));
    const r = await GET(chamada("Bearer segredo-de-teste"));
    expect(r.headers.get("x-worker-estado")).toBe("parcial");
    expect(await r.json()).toMatchObject({ ok: false, etapas: { full: "falha" } });
  });

  it("N02: o worker avalia os marcos repassando a própria autorização, e não expõe valores no resumo", async () => {
    vi.mocked(avaliarMarcosSeDevido).mockResolvedValue({ avaliou: true, motivo: "gatilho", resultado: { pendentes: [], marcos: [{ valor: 15000 }] } as never });
    const r = await GET(chamada("Bearer segredo-de-teste"));
    expect(avaliarMarcosSeDevido).toHaveBeenCalledWith("https://exemplo.com", "Bearer segredo-de-teste");
    const corpo = await r.json();
    expect(corpo.marcos).toEqual({ avaliou: true, motivo: "gatilho" });
    expect(JSON.stringify(corpo)).not.toContain("15000");
  });

  it("N02: marcos falhando não derrubam a varredura do outbox", async () => {
    vi.mocked(avaliarMarcosSeDevido).mockRejectedValue(new Error("metricas fora"));
    const r = await GET(chamada("Bearer segredo-de-teste"));
    expect(varrerEntregasPendentes).toHaveBeenCalled();
    expect(await r.json()).toMatchObject({ estado: "parcial", etapas: { marcos: "falha", entregas: "ok" } });
  });
});
