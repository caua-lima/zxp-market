import type { NotificationEventType } from "@/lib/domain/notifications";

/**
 * N13 — identidade visual por SIGNIFICADO, não por "lido/não lido".
 *
 * Central e toast leem a mesma categoria: a cor vem de um token do tema
 * tropical por categoria (globals.css, `.notif-cat-*`), nunca de cor solta em
 * cada componente. Prejuízo e cancelamento são "perda" — nunca celebração.
 */
export type CategoriaVisual = "venda" | "conquista" | "perda" | "alerta" | "estoque" | "tarefa" | "atendimento" | "sistema";

export function categoriaVisual(type: NotificationEventType | string): CategoriaVisual {
  switch (type) {
    case "sale_paid": case "sale_high_value": return "venda";
    case "milestone": return "conquista";
    case "sale_negative_margin": case "sale_cancelled": case "return_opened": case "return_completed": return "perda";
    case "sale_low_margin": case "order_same_day": case "bill_due": return "alerta";
    case "stock_low": case "full_agenda": case "full_entrada": return "estoque";
    case "task_assigned": case "task_due": case "task_done": case "task_blocked": case "task_unblocked": case "listing_ready": return "tarefa";
    case "question_new": case "message_new": case "robot_question": case "robot_answer": return "atendimento";
    default: return "sistema";
  }
}

/**
 * O texto da ação, igual na central, no toast e no destino (destinoDoAviso):
 * "Ver desempenho" levava pra uma aba que não existia mais.
 */
export function rotuloDaAcaoDoAviso(type: NotificationEventType | string, o: { orderId?: string; deepLink?: string } = {}): string | null {
  if (type === "test") return null; // o teste não leva a lugar nenhum
  if (type === "milestone") return "Ver resultado";
  // Antes de `orderId`: a mensagem pós-venda é sobre um pedido, mas o que a pessoa vai fazer é responder.
  if (type === "question_new" || type === "message_new") return "Responder";
  // Antes de `orderId`: o que a pessoa vai fazer é imprimir a etiqueta, não revisar a venda.
  if (type === "order_same_day") return "Ver pedidos de hoje";
  if (o.orderId) return categoriaVisual(type) === "perda" ? "Revisar pedido" : "Ver pedido";
  if (type.startsWith("task_")) return "Abrir tarefa";
  if (type === "listing_ready") return "Abrir anúncio";
  if (type === "robot_question") return "Responder";
  if (type === "robot_answer") return "Ver a resposta";
  if (type === "bill_due") return "Ver a conta";
  if (type === "ads_changed") return "Ver o Ads";
  if (type === "stock_low") return "Ver estoque";
  if (type === "full_agenda" || type === "full_entrada") return "Ver Full";
  if (type === "return_opened" || type === "return_completed") return "Ver devoluções";
  if (type === "sync_warning") return "Ver detalhes";
  if (type === "sale_paid" || type === "sale_high_value") return "Ver vendas";
  return o.deepLink && o.deepLink !== "/" ? "Abrir" : null;
}

const FUSO = "America/Sao_Paulo";
const diaNoFuso = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/** Cabeçalho do grupo temporal na central — Hoje, Ontem ou a data — no fuso da operação. */
export function rotuloDoDia(ms: number, agora: number): string {
  const dia = diaNoFuso(ms);
  if (dia === diaNoFuso(agora)) return "Hoje";
  if (dia === diaNoFuso(agora - 24 * 3600 * 1000)) return "Ontem";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "numeric", month: "long" }).format(new Date(ms));
}

/**
 * "Ocorreu depois de 14:10 · visto às 14:32" — só quando o instante do fato é
 * incerto (janela) e diferente da detecção. Nunca inventa hora exata.
 */
export function textoDoTempo(t: { ocorreuEm?: number | null; ocorreuDepoisDe?: number | null; detectadoEm?: number; certeza?: string } | undefined): string | null {
  if (!t?.detectadoEm) return null;
  const hora = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
  if (t.certeza === "janela" && t.ocorreuDepoisDe && t.detectadoEm - t.ocorreuDepoisDe > 60_000) {
    return `Ocorreu entre ${hora(t.ocorreuDepoisDe)} e ${hora(t.detectadoEm)}`;
  }
  if (t.certeza === "exata" && t.ocorreuEm && t.detectadoEm - t.ocorreuEm > 5 * 60_000) {
    return `Ocorreu às ${hora(t.ocorreuEm)} · visto às ${hora(t.detectadoEm)}`;
  }
  return null;
}
