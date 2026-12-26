import { describe, expect, it } from "vitest";
import { ABAS_LEGADAS, destinoDoAtendimento, destinoDoAviso, paginaDoAnuncio } from "./destino-notificacao";
import { lerContexto } from "./contexto-url";
import { NOTIFICATION_TYPE_META, type NotificationEventType } from "./notifications";

// As abas que o app aceita (app/page.tsx, VALID_TABS). Destino fora delas é descartado em silêncio.
const ABAS = ["dashboard", "pedidos", "atendimento", "pdv", "criar-anuncio", "ads", "metas", "custos", "estoque", "full", "dre", "devolucoes", "financeiro", "etiquetas", "tarefas", "acesso"] as const;

describe("destino de cada aviso (N10)", () => {
  it("todo tipo leva a uma aba que existe — nenhum link morto", () => {
    for (const t of Object.keys(NOTIFICATION_TYPE_META) as NotificationEventType[]) {
      const destino = destinoDoAviso(t);
      if (destino === "/") continue;
      const aba = new URL(destino, "https://x").searchParams.get("tab");
      expect(ABAS, `${t} → ${destino}`).toContain(aba);
    }
  });

  it("conquista abre o Dashboard, não a aba 'desempenho' que não existe", () => {
    expect(destinoDoAviso("milestone")).toBe("/?tab=dashboard");
  });

  it("pedido só com pedido: nunca `order=` vazio", () => {
    expect(destinoDoAviso("sale_paid", { orderId: "" })).toBe("/?tab=pedidos");
    expect(destinoDoAviso("sale_paid", { orderId: "  " })).toBe("/?tab=pedidos");
    expect(destinoDoAviso("sale_paid", { orderId: "2000123" })).toBe("/?tab=pedidos&order=2000123");
  });

  it("a equipe cai no mesmo anúncio; id estranho cai na lista", () => {
    expect(paginaDoAnuncio("abc123")).toBe("/anuncios?item=abc123&tipo=anuncio");
    expect(paginaDoAnuncio("../x")).toBe("/anuncios");
    expect(paginaDoAnuncio(null)).toBe("/anuncios");
  });

  it("link antigo já entregue (`?tab=desempenho`) ainda abre, no Dashboard", () => {
    expect(ABAS_LEGADAS.desempenho).toBe("dashboard");
    expect(lerContexto("?tab=desempenho", ABAS).aba).toBe("dashboard");
  });

  it("pergunta e mensagem abrem o Atendimento já no item — e o app lê de volta o mesmo item", () => {
    const pergunta = destinoDoAviso("question_new", { questionId: "13456789012" });
    expect(pergunta).toBe("/?tab=atendimento&item=13456789012&tipo=pergunta");
    expect(lerContexto(pergunta.slice(1), ABAS)).toMatchObject({ aba: "atendimento", item: "13456789012", tipoDoItem: "pergunta" });

    const conversa = destinoDoAviso("message_new", { packId: "2000009876543210" });
    expect(conversa).toBe("/?tab=atendimento&item=2000009876543210&tipo=conversa");
    expect(lerContexto(conversa.slice(1), ABAS)).toMatchObject({ aba: "atendimento", item: "2000009876543210", tipoDoItem: "conversa" });
  });

  it("sem id válido cai na lista certa, nunca num item inventado", () => {
    expect(destinoDoAviso("question_new")).toBe("/?tab=atendimento&f=perguntas");
    expect(destinoDoAviso("message_new", { packId: "" })).toBe("/?tab=atendimento&f=mensagens");
    expect(destinoDoAtendimento("pergunta", "../../x")).toBe("/?tab=atendimento&f=perguntas");
    expect(destinoDoAtendimento("conversa", "1 2")).toBe("/?tab=atendimento&f=mensagens");
  });
});
