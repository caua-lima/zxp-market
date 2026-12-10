import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O lado servidor do "pedido caiu pra hoje", com ML e Firestore FALSOS:
 * nenhuma chamada real, nenhum push de verdade. Prova que:
 *   · só lê o ML (GET do envio e do SLA) e só depois do filtro barato;
 *   · o aviso vai pra quem usa Etiquetas (dono e Colaboradora, não o Partner);
 *   · a chave é do pedido e o push vale até o prazo de despacho.
 */

vi.mock("server-only", () => ({}));
const time = [
  { id: "dono@x.com", data: () => ({ email: "dono@x.com", role: "owner" }) },
  { id: "colab@x.com", data: () => ({ email: "colab@x.com", role: "equipe" }) },
  { id: "namorada@x.com", data: () => ({ email: "namorada@x.com", role: "member" }) },
];
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => ({ collection: () => ({ get: async () => ({ docs: time }) }) }) }));
vi.mock("@/lib/ml/getToken", () => ({ getValidMlAccessToken: vi.fn(async () => "tok") }));
vi.mock("@/lib/empresas", () => ({ caminhoDoTime: () => "controleAcesso" }));

const publicar = vi.fn(async (..._a: unknown[]) => ({ created: true, eventId: "x", enviados: 2 }));
vi.mock("@/lib/notification-dispatch", () => ({
  criarEventoEPublicar: (...a: unknown[]) => publicar(...a),
  especDoPush: (eventId: string, type: string, payload: unknown, _r: boolean, opcoes: unknown) => ({ eventId, type, payload, opcoes }),
}));

const respostas = new Map<string, { status: number; corpo: unknown }>();
const chamadas: { url: string; metodo: string }[] = [];
vi.mock("@/lib/ml/fetch-ml", () => ({
  fetchML: vi.fn(async (url: string, init?: { method?: string }) => {
    chamadas.push({ url, metodo: init?.method ?? "GET" });
    const caminho = url.replace("https://api.mercadolibre.com", "");
    const r = respostas.get(caminho) ?? { status: 404, corpo: {} };
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.corpo };
  }),
}));

const { avisarSeCaiuPraHoje } = await import("./pedido-pra-hoje");

const AGORA = Date.parse("2026-12-10T11:00:00-03:00");
const pedido = {
  orderId: "2000018192248924", status: "paid", pagoEm: "2026-12-10T10:42:00.000-03:00",
  shippingId: "47890970706", itens: [{ title: "Varal Portátil Cinza", quantity: 2 }],
};

beforeEach(() => {
  publicar.mockClear();
  chamadas.length = 0;
  respostas.clear();
  respostas.set("/shipments/47890970706", { status: 200, corpo: { logistic_type: "xd_drop_off", status: "ready_to_ship", substatus: "ready_to_print" } });
  respostas.set("/shipments/47890970706/sla", { status: 200, corpo: { status: "on_time", expected_date: "2026-12-10T15:00:00.000-03:00" } });
});

describe("avisarSeCaiuPraHoje", () => {
  it("avisa o dono e a Colaboradora, só lendo o ML", async () => {
    const r = await avisarSeCaiuPraHoje(pedido, AGORA);
    expect(r).toEqual({ estado: "avisado", eventId: "order_same_day:2000018192248924" });
    expect(chamadas.every((c) => c.metodo === "GET")).toBe(true);
    const [evento, push, opcoes] = publicar.mock.calls[0] as [Record<string, unknown>, { opcoes: Record<string, unknown> }, { audiencia: string[] }];
    expect(opcoes.audiencia).toEqual(["colab@x.com", "dono@x.com"]);
    expect(evento).toMatchObject({ type: "order_same_day", orderId: pedido.orderId, quantity: 2, prazoDeDespacho: Date.parse("2026-12-10T15:00:00-03:00") });
    expect(evento.title).toBe("Pedido caiu pra hoje · 10:42");
    expect(push.opcoes.validadeMs).toBe(4 * 3600_000);
  });

  it("pago antes das 8h: nem vai ao ML", async () => {
    const r = await avisarSeCaiuPraHoje({ ...pedido, pagoEm: "2026-12-10T07:30:00-03:00" }, AGORA);
    expect(r).toEqual({ estado: "ignorado", motivo: "antes_da_separacao" });
    expect(chamadas).toHaveLength(0);
  });

  it("Full: não consulta o SLA e não avisa", async () => {
    respostas.set("/shipments/47890970706", { status: 200, corpo: { logistic_type: "fulfillment", status: "ready_to_ship" } });
    const r = await avisarSeCaiuPraHoje(pedido, AGORA);
    expect(r).toEqual({ estado: "ignorado", motivo: "full" });
    expect(chamadas.some((c) => c.url.endsWith("/sla"))).toBe(false);
    expect(publicar).not.toHaveBeenCalled();
  });

  it("despacho amanhã ou SLA indisponível: não avisa", async () => {
    respostas.set("/shipments/47890970706/sla", { status: 200, corpo: { expected_date: "2026-12-11T15:00:00-03:00" } });
    expect(await avisarSeCaiuPraHoje(pedido, AGORA)).toEqual({ estado: "ignorado", motivo: "prazo_nao_e_hoje" });
    respostas.set("/shipments/47890970706/sla", { status: 500, corpo: {} });
    expect(await avisarSeCaiuPraHoje(pedido, AGORA)).toEqual({ estado: "ignorado", motivo: "sem_prazo" });
    expect(publicar).not.toHaveBeenCalled();
  });

  it("repetido (webhook e sync): o mesmo aviso, sem segundo push", async () => {
    publicar.mockResolvedValueOnce({ created: false, eventId: "x", enviados: 0 });
    expect(await avisarSeCaiuPraHoje(pedido, AGORA)).toEqual({ estado: "ja_avisado", eventId: "order_same_day:2000018192248924" });
  });
});
