import { describe, expect, it } from "vitest";
import { ABAS_LEGADAS, destinoDoAviso } from "./destino-notificacao";
import { lerContexto } from "./contexto-url";
import { NOTIFICATION_TYPE_META, type NotificationEventType } from "./notifications";

// As abas que o app aceita (app/page.tsx, VALID_TABS). Destino fora delas é descartado em silêncio.
const ABAS = ["dashboard", "pedidos", "pdv", "ads", "metas", "custos", "estoque", "full", "dre", "devolucoes", "financeiro", "etiquetas", "tarefas", "acesso"] as const;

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

  it("link antigo já entregue (`?tab=desempenho`) ainda abre, no Dashboard", () => {
    expect(ABAS_LEGADAS.desempenho).toBe("dashboard");
    expect(lerContexto("?tab=desempenho", ABAS).aba).toBe("dashboard");
  });
});
