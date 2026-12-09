import { describe, expect, it } from "vitest";
import { rotuloDaRecusa, validarNotificacao } from "./webhook-ml";

const NOSSO = { sellerId: "2420261535", appId: "1234567890123456" };

function aviso(over: Record<string, unknown> = {}) {
  return {
    resource: "/orders/2000123456",
    topic: "orders_v2",
    user_id: 2420261535,
    application_id: 1234567890123456,
    attempts: 1,
    ...over,
  };
}

describe("validarNotificacao — o que passa", () => {
  it("notificação legítima de venda passa", () => {
    const v = validarNotificacao(aviso(), NOSSO);
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.orderId).toBe("2000123456");
      expect(v.tentativa).toBe(1);
    }
  });

  it("número e string do mesmo id são o mesmo vendedor", () => {
    // O ML manda user_id como número; ML_SELLER_ID é string no ambiente.
    expect(validarNotificacao(aviso({ user_id: "2420261535" }), NOSSO).ok).toBe(true);
  });

  it("retentativa do ML é aceita e o número é preservado", () => {
    const v = validarNotificacao(aviso({ attempts: 4 }), NOSSO);
    expect(v.ok && v.tentativa).toBe(4);
  });
});

describe("validarNotificacao — o que a rota aceitava e não devia", () => {
  it("notificação de OUTRO vendedor é recusada", () => {
    /**
     * A rota nem olhava `user_id`. Qualquer corpo com um resource parecido
     * disparava uma consulta à API do ML com o NOSSO token e escritas no
     * Firestore — trabalho pago por nós, sem limite e sem autenticação.
     */
    expect(validarNotificacao(aviso({ user_id: 999999 }), NOSSO))
      .toMatchObject({ ok: false, motivo: "vendedor_diferente" });
  });

  it("notificação de outra APLICAÇÃO é recusada", () => {
    expect(validarNotificacao(aviso({ application_id: 42 }), NOSSO))
      .toMatchObject({ ok: false, motivo: "aplicacao_diferente" });
  });

  it("outro tópico com resource de pedido não vira venda", () => {
    // Antes só o formato do `resource` era olhado: um aviso de envio com um
    // resource parecido entrava como se fosse venda.
    expect(validarNotificacao(aviso({ topic: "shipments" }), NOSSO))
      .toMatchObject({ ok: false, motivo: "topico_nao_tratado" });
  });

  it("resource com sufixo não passa", () => {
    // "/orders/123/../../users/me" batia no match antigo, que não era ancorado.
    expect(validarNotificacao(aviso({ resource: "/orders/123/feedback" }), NOSSO))
      .toMatchObject({ ok: false, motivo: "recurso_invalido" });
    expect(validarNotificacao(aviso({ resource: "/orders/123/../../users/me" }), NOSSO))
      .toMatchObject({ ok: false, motivo: "recurso_invalido" });
  });

  it("corpo vazio, nulo ou torto não passa", () => {
    expect(validarNotificacao(null, NOSSO)).toMatchObject({ ok: false, motivo: "corpo_invalido" });
    expect(validarNotificacao(undefined, NOSSO)).toMatchObject({ ok: false, motivo: "corpo_invalido" });
    // Os campos obrigatórios são conferidos antes do formato do resource.
    expect(validarNotificacao({}, NOSSO)).toMatchObject({ ok: false, motivo: "campo_ausente" });
  });

  it("resource sem id numérico não passa", () => {
    expect(validarNotificacao(aviso({ resource: "/orders/abc" }), NOSSO).ok).toBe(false);
    expect(validarNotificacao(aviso({ resource: "" }), NOSSO).ok).toBe(false);
  });
});

describe("validarNotificacao — campo ausente não é campo certo (S07)", () => {
  it("a reprodução da auditoria: só { resource } com vendedor e aplicação configurados é RECUSADO", () => {
    // Antes passava: cada conferência só valia quando o campo vinha.
    expect(validarNotificacao({ resource: "/orders/123" }, NOSSO)).toEqual({ ok: false, motivo: "campo_ausente", topic: "" });
  });

  it("sem topic, recusa — não assume mais orders_v2", () => {
    expect(validarNotificacao(aviso({ topic: undefined }), NOSSO)).toMatchObject({ ok: false, motivo: "campo_ausente" });
  });

  it("sem user_id, recusa — é ele que diz de qual conexão é o pedido", () => {
    expect(validarNotificacao(aviso({ user_id: undefined }), NOSSO)).toMatchObject({ ok: false, motivo: "campo_ausente" });
    // Mesmo sem vendedor configurado pra comparar: sem user_id não há roteamento.
    expect(validarNotificacao(aviso({ user_id: "" }), { appId: NOSSO.appId })).toMatchObject({ ok: false, motivo: "campo_ausente" });
  });

  it("aplicação configurada: sem application_id, recusa", () => {
    expect(validarNotificacao(aviso({ application_id: undefined }), NOSSO)).toMatchObject({ ok: false, motivo: "campo_ausente" });
  });

  it("aplicação NÃO configurada: application_id não é exigido nem comparado", () => {
    expect(validarNotificacao(aviso({ application_id: undefined }), { sellerId: NOSSO.sellerId }).ok).toBe(true);
    expect(validarNotificacao(aviso({ application_id: 1 }), { sellerId: NOSSO.sellerId }).ok).toBe(true);
  });

  it("sem vendedor configurado, o user_id é exigido mas não comparado", () => {
    expect(validarNotificacao(aviso({ user_id: 999 }), { appId: NOSSO.appId })).toMatchObject({ ok: true, sellerId: "999" });
  });

  it("o vendedor da notificação segue junto, pra rotear o processamento", () => {
    expect(validarNotificacao(aviso(), NOSSO)).toMatchObject({ ok: true, sellerId: "2420261535", orderId: "2000123456" });
  });

  it("array não é corpo", () => {
    expect(validarNotificacao([aviso()] as never, NOSSO)).toMatchObject({ ok: false, motivo: "corpo_invalido" });
  });

  it("a recusa por campo ausente aparece como tal na contagem", () => {
    expect(rotuloDaRecusa(validarNotificacao({ resource: "/orders/1" }, NOSSO))).toBe("campo_ausente");
  });
});

describe("rotuloDaRecusa", () => {
  it("tópico conhecido vira o próprio nome", () => {
    expect(rotuloDaRecusa(validarNotificacao(aviso({ topic: "shipments" }), NOSSO))).toBe("shipments");
  });

  it("tópico desconhecido vira 'outro' — não entra id nenhum na contagem", () => {
    const r = rotuloDaRecusa(validarNotificacao(aviso({ topic: "coisa-nova" }), NOSSO));
    expect(r).toBe("outro");
  });

  it("recusa por vendedor aparece como tal", () => {
    expect(rotuloDaRecusa(validarNotificacao(aviso({ user_id: 9 }), NOSSO))).toBe("vendedor_diferente");
  });

  it("aceito é aceito", () => {
    expect(rotuloDaRecusa(validarNotificacao(aviso(), NOSSO))).toBe("aceito");
  });
});

describe("perguntas e mensagens (Atendimento)", () => {
  it("pergunta nova: aceita, com o id da pergunta", () => {
    const v = validarNotificacao(aviso({ topic: "questions", resource: "/questions/13456789012" }), NOSSO);
    expect(v).toMatchObject({ ok: true, topic: "questions", orderId: "13456789012", sellerId: "2420261535" });
  });

  it("pergunta com resource de outro formato é recusada", () => {
    expect(validarNotificacao(aviso({ topic: "questions", resource: "/questions/13456789012/answers" }), NOSSO).ok).toBe(false);
    expect(validarNotificacao(aviso({ topic: "questions", resource: "/orders/1" }), NOSSO).ok).toBe(false);
  });

  it("mensagem nova: o resource é o id hex da mensagem, sem barra", () => {
    const v = validarNotificacao(aviso({ topic: "messages", resource: "0a1b2c3d4e5f60718293a4b5c6d7e8f9", actions: ["created"] }), NOSSO);
    expect(v).toMatchObject({ ok: true, topic: "messages", orderId: "0a1b2c3d4e5f60718293a4b5c6d7e8f9" });
  });

  it("mensagem 'lida' não vira aviso — e a contagem diz por quê", () => {
    const v = validarNotificacao(aviso({ topic: "messages", resource: "0a1b2c3d4e5f60718293a4b5c6d7e8f9", actions: ["read"] }), NOSSO);
    expect(v).toMatchObject({ ok: false, motivo: "acao_nao_tratada" });
    expect(rotuloDaRecusa(v)).toBe("messages_acao_ignorada");
  });

  it("mensagem com resource que não é id é recusada (nada de caminho arbitrário)", () => {
    expect(validarNotificacao(aviso({ topic: "messages", resource: "../users/me" }), NOSSO).ok).toBe(false);
    expect(validarNotificacao(aviso({ topic: "messages", resource: "/messages/xyz" }), NOSSO).ok).toBe(false);
  });

  it("vendedor de outra loja continua recusado", () => {
    expect(validarNotificacao(aviso({ topic: "questions", resource: "/questions/1", user_id: 999 }), NOSSO))
      .toMatchObject({ ok: false, motivo: "vendedor_diferente" });
  });
});
