import { describe, expect, it } from "vitest";
import { categoriaVisual, rotuloDaAcaoDoAviso, rotuloDoDia, textoDoTempo } from "./categoria-notificacao";
import { NOTIFICATION_TYPE_META, type NotificationEventType } from "./notifications";

describe("categoria visual (N13)", () => {
  it("conquista tem categoria própria; prejuízo e cancelamento nunca são celebração", () => {
    expect(categoriaVisual("milestone")).toBe("conquista");
    expect(categoriaVisual("sale_negative_margin")).toBe("perda");
    expect(categoriaVisual("sale_cancelled")).toBe("perda");
    expect(categoriaVisual("sale_paid")).toBe("venda");
  });
  it("todo tipo conhecido tem categoria", () => {
    for (const t of Object.keys(NOTIFICATION_TYPE_META) as NotificationEventType[]) expect(categoriaVisual(t)).toBeTruthy();
  });
  it("conquista fica no filtro próprio da central", () => {
    expect(NOTIFICATION_TYPE_META.milestone.group).toBe("conquistas");
  });
});

describe("rótulo da ação (N10)", () => {
  it("conquista é 'Ver resultado', não 'Ver desempenho' (aba que não existe)", () => {
    expect(rotuloDaAcaoDoAviso("milestone", { deepLink: "/?tab=dashboard" })).toBe("Ver resultado");
  });
  it("pedido: ver; perda: revisar", () => {
    expect(rotuloDaAcaoDoAviso("sale_paid", { orderId: "1" })).toBe("Ver pedido");
    expect(rotuloDaAcaoDoAviso("sale_negative_margin", { orderId: "1" })).toBe("Revisar pedido");
  });
  it("teste não tem ação; resumo de rajada abre a lista", () => {
    expect(rotuloDaAcaoDoAviso("test", { deepLink: "/x" })).toBeNull();
    expect(rotuloDaAcaoDoAviso("sale_paid", { deepLink: "/?tab=pedidos" })).toBe("Ver vendas");
  });
});

describe("agrupamento temporal no fuso da operação", () => {
  // 2026-12-06 12:00 em São Paulo (UTC-3)
  const AGORA = Date.UTC(2026, 11, 6, 15, 0);
  it("hoje, ontem e data", () => {
    expect(rotuloDoDia(Date.UTC(2026, 11, 6, 3, 30), AGORA)).toBe("Hoje"); // 00:30 BRT
    expect(rotuloDoDia(Date.UTC(2026, 11, 6, 2, 30), AGORA)).toBe("Ontem"); // 23:30 BRT do dia 5
    expect(rotuloDoDia(Date.UTC(2026, 11, 1, 15, 0), AGORA)).toBe("1 de dezembro");
  });
});

describe("hora do fato × hora da detecção", () => {
  const T = Date.UTC(2026, 11, 6, 17, 10);
  it("janela: diz o intervalo, nunca uma hora exata inventada", () => {
    expect(textoDoTempo({ certeza: "janela", ocorreuDepoisDe: T, detectadoEm: T + 22 * 60_000 })).toBe("Ocorreu entre 14:10 e 14:32");
  });
  it("detecção imediata ou sem dado: nada a dizer", () => {
    expect(textoDoTempo({ certeza: "exata", ocorreuEm: T, detectadoEm: T + 60_000 })).toBeNull();
    expect(textoDoTempo(undefined)).toBeNull();
  });
});

describe("atendimento", () => {
  it("pergunta e mensagem têm categoria e filtro próprios, e a ação é responder", () => {
    expect(categoriaVisual("question_new")).toBe("atendimento");
    expect(categoriaVisual("message_new")).toBe("atendimento");
    expect(NOTIFICATION_TYPE_META.question_new.group).toBe("atendimento");
    expect(NOTIFICATION_TYPE_META.message_new.group).toBe("atendimento");
    expect(rotuloDaAcaoDoAviso("question_new", { deepLink: "/?tab=atendimento&item=1&tipo=pergunta" })).toBe("Responder");
    expect(rotuloDaAcaoDoAviso("message_new", { orderId: "1" })).toBe("Responder");
  });
});
