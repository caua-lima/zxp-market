import type { NotificationEventType } from "./notifications";

/**
 * Para onde cada tipo de aviso leva — N10. Um lugar só, usado pelo evento (a
 * Central), pelo push e pelo toast: antes o marco gravava `/?tab=desempenho`
 * (aba que não existe mais e era descartada) e o push do mesmo marco ia pra
 * `/?tab=pedidos&order=` vazio, porque todo payload passava por
 * `buildOrderDeepLink`.
 */
export function destinoDoAviso(
  type: NotificationEventType,
  ref: { orderId?: string | null; taskId?: string | null } = {},
): string {
  const orderId = ref.orderId?.trim();
  const taskId = ref.taskId?.trim();
  switch (type) {
    case "milestone":
      // O faturamento do mês/dia e o ritmo da meta moram no Dashboard.
      return "/?tab=dashboard";
    case "stock_low":
      return "/?tab=estoque";
    case "full_agenda":
    case "full_agenda_status":
    case "full_entrada":
      return "/?tab=full";
    case "task_assigned":
    case "task_due":
      return taskId ? `/?tab=tarefas&task=${encodeURIComponent(taskId)}` : "/?tab=tarefas";
    case "return_opened":
    case "return_completed":
      return orderId ? `/?tab=pedidos&order=${encodeURIComponent(orderId)}` : "/?tab=devolucoes";
    case "sale_paid":
    case "sale_high_value":
    case "sale_low_margin":
    case "sale_negative_margin":
    case "sale_cancelled":
      // Pedido só quando há pedido: `order=` vazio abria a aba num estado quebrado.
      return orderId ? `/?tab=pedidos&order=${encodeURIComponent(orderId)}` : "/?tab=pedidos";
    default:
      return "/";
  }
}

/**
 * Abas antigas que ainda chegam por links já entregues (push e Central de
 * semanas atrás). Mapeadas pra onde o conteúdo mora hoje, em vez de cair na
 * aba padrão sem explicação.
 */
export const ABAS_LEGADAS: Readonly<Record<string, string>> = {
  desempenho: "dashboard",
};
