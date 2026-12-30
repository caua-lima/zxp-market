import { expect, it, vi } from "vitest";
import type { Task } from "@/lib/domain/types";
vi.mock("@/lib/firebase/data", () => ({ watchTasks: vi.fn() }));
vi.mock("@/lib/firebase/client", () => ({ getFirebase: vi.fn() }));
const { paraODia } = await import("./rotina");

it("só as tarefas da pessoa, abertas, sem dizer quem pediu", () => {
  const t = (id: string, x: Partial<Task>): Task => ({ id, title: id, status: "todo", assignedTo: "ana@loja.test", createdBy: "chefe@loja.test", createdByName: "Chefe", ...x });
  const r = paraODia([t("a", { dueDate: "2026-03-19" }), t("b", { dueDate: "2026-03-20", status: "doing" }), t("c", { status: "done" }), t("d", { assignedTo: "bia@loja.test" }), t("e", {})], "ana@loja.test", "2026-03-20");
  expect(r).toEqual([{ titulo: "a", atrasada: true, hoje: false, fazendo: false }, { titulo: "b", atrasada: false, hoje: true, fazendo: true }, { titulo: "e", atrasada: false, hoje: false, fazendo: false }]);
  expect(JSON.stringify(r)).not.toMatch(/chefe/i);
});
