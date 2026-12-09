import { describe, expect, it, vi } from "vitest";

/**
 * O inbox despacha cada notificação pelo TÓPICO. Pergunta e mensagem vão pro
 * atendimento; tópico que ninguém trata é descartado (não retentado pra sempre).
 * O processamento de pedido tem o seu teste no emulador.
 */

const pergunta = vi.fn(async () => ({ tipo: "feito" as const, resultado: "pergunta_avisada" }));
const mensagem = vi.fn(async () => ({ tipo: "feito" as const, resultado: "mensagem_avisada" }));
vi.mock("@/lib/ml/atendimento", () => ({ processarNotificacaoDePergunta: pergunta, processarNotificacaoDeMensagem: mensagem }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: {} }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: vi.fn() }));
vi.mock("@/lib/ml/fetch-ml", () => ({ fetchML: vi.fn() }));
vi.mock("@/lib/ml/getToken", () => ({ getValidMlAccessToken: vi.fn() }));
vi.mock("@/lib/ml/gravar-pedido", () => ({ gravarPedidos: vi.fn() }));
vi.mock("@/lib/marcos-gatilho", () => ({ pedirReavaliacaoDeMarcos: vi.fn() }));
vi.mock("@/lib/ml/notificar-venda", () => ({ buildPayload: vi.fn(), notificarVendaConfirmada: vi.fn() }));
vi.mock("@/lib/ml/ao-vivo-tempo-real", () => ({ publicarSinalAoVivo: vi.fn() }));
vi.mock("@/lib/notification-dispatch", () => ({ criarEventoEPublicar: vi.fn(), especDoPush: vi.fn() }));
vi.mock("@/lib/ml/separacao-datas", () => ({ herdarDatasDaSeparacao: vi.fn() }));
vi.mock("@/lib/ml/custos-do-pedido", () => ({ completarCustosDoPedido: vi.fn() }));
vi.mock("@/lib/ml/trava-devolucao", () => ({ rodarTravaDeDevolucao: vi.fn() }));

describe("processarPorTopico", () => {
  it("questions → pergunta; messages → mensagem; com o id e o vendedor", async () => {
    const { processarPorTopico } = await import("./webhook-inbox");
    expect(await processarPorTopico("13456789012", "2420261535", "questions")).toMatchObject({ resultado: "pergunta_avisada" });
    expect(pergunta).toHaveBeenCalledWith("13456789012", "2420261535");
    expect(await processarPorTopico("0a1b2c3d4e5f6071", "2420261535", "messages")).toMatchObject({ resultado: "mensagem_avisada" });
    expect(mensagem).toHaveBeenCalledWith("0a1b2c3d4e5f6071", "2420261535");
  });

  it("tópico desconhecido: descarta, sem chamar ninguém", async () => {
    const { processarPorTopico } = await import("./webhook-inbox");
    pergunta.mockClear(); mensagem.mockClear();
    expect(await processarPorTopico("1", "2420261535", "shipments")).toMatchObject({ tipo: "descartado" });
    expect(pergunta).not.toHaveBeenCalled();
    expect(mensagem).not.toHaveBeenCalled();
  });
});
