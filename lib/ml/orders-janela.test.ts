import { describe, expect, it, vi } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

vi.mock("server-only", () => ({}));
const { inicioDaBusca, loadOrders } = await import("./orders");

describe("a janela dos pedidos", () => {
  it("começa uma hora antes, para alcançar a venda da meia-noite", () => {
    expect(inicioDaBusca("2026-03-09T00:00:00.000Z", "2026-03-09T00:00:00.000-03:00")).toBe("2026-03-08T23:00:00");
    expect(inicioDaBusca("2026-03-01", "2026-03-01")).toBe("2026-02-28T23:00:00");
  });
  it("traz a venda das 00:13 do primeiro dia e deixa fora a do dia seguinte e a de 23:50 da véspera", async () => {
    const p = (date_created: string) => ({ date_created });
    const { db } = bancoDeMemoria({ ml_orders: {
      A: { order_id: "A", ...p("2026-03-08T23:13:00.000-04:00") }, B: { order_id: "B", ...p("2026-03-09T15:00:00.000-04:00") },
      C: { order_id: "C", ...p("2026-03-09T23:20:00.000-04:00") }, D: { order_id: "D", ...p("2026-03-08T22:50:00.000-04:00") },
    } });
    const r = await loadOrders(db, "2026-03-09T00:00:00.000Z", "2026-03-09T23:59:59.999Z", "2026-03-09T00:00:00.000-03:00", "2026-03-09T23:59:59.999-03:00");
    expect(r.map((o) => o.order_id).sort()).toEqual(["A", "B"]);
  });
});
