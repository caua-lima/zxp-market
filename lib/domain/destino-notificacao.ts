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
  ref: { orderId?: string | null; taskId?: string | null; questionId?: string | null; packId?: string | null; anuncioId?: string | null; contaId?: string | null } = {},
): string {
  const orderId = ref.orderId?.trim();
  const taskId = ref.taskId?.trim();
  switch (type) {
    case "question_new":
      return destinoDoAtendimento("pergunta", ref.questionId);
    case "message_new":
      return destinoDoAtendimento("conversa", ref.packId);
    case "milestone":
      // O faturamento do mês/dia e o ritmo da meta moram no Dashboard.
      return "/?tab=dashboard";
    case "stock_low":
      return "/?tab=estoque";
    case "order_same_day":
      // Etiquetas: é lá que a faixa "Caiu pra hoje" mostra o pedido. A
      // Colaboradora, que não usa o painel, é levada pro /tarefas, que tem a mesma faixa.
      return "/?tab=etiquetas";
    case "listing_ready": {
      const id = ref.anuncioId?.trim() ?? "";
      return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? `/?tab=criar-anuncio&item=${encodeURIComponent(id)}&tipo=anuncio` : "/?tab=criar-anuncio";
    }
    case "bill_due": {
      // Direto na lista de contas a pagar, com a conta em destaque.
      const id = ref.contaId?.trim() ?? "";
      return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? `/?tab=financeiro&item=${encodeURIComponent(id)}&tipo=conta` : "/?tab=financeiro";
    }
    case "ads_changed":
      return "/?tab=ads";
    case "robot_question":
    case "robot_answer":
      // O robô abre por cima da tela em que a pessoa está, já nas dúvidas.
      return DESTINO_DO_ROBO;
    case "full_agenda":
    case "full_agenda_status":
    case "full_entrada":
      return "/?tab=full";
    case "task_assigned":
    case "task_due":
    case "task_done": case "task_blocked": case "task_unblocked":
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

/** O robô aberto nas dúvidas. Com o app aberto, a aba não muda. `tipo` é um parâmetro que o Service Worker já aceita. */
export const DESTINO_DO_ROBO = "/?tab=dashboard&tipo=robo";
export const TIPO_DO_ROBO = "robo";

/**
 * A pergunta ou a conversa aberta na aba Atendimento.
 *
 * Usa `item` + `tipo`, os parâmetros que o Service Worker JÁ aceita
 * (validarDeepLink em lib/domain/deep-link): um aparelho com o Service Worker
 * antigo abre o link novo sem precisar atualizar nada. Id fora do formato
 * (o validador do SW descartaria) cai na lista, nunca num item quebrado.
 */
export function destinoDoAtendimento(tipo: "pergunta" | "conversa", id?: string | null): string {
  const limpo = String(id ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(limpo)) return `/?tab=atendimento&f=${tipo === "pergunta" ? "perguntas" : "mensagens"}`;
  return `/?tab=atendimento&item=${encodeURIComponent(limpo)}&tipo=${tipo}`;
}

/**
 * Abas antigas que ainda chegam por links já entregues (push e Central de
 * semanas atrás). Mapeadas pra onde o conteúdo mora hoje, em vez de cair na
 * aba padrão sem explicação.
 */
export const ABAS_LEGADAS: Readonly<Record<string, string>> = {
  desempenho: "dashboard",
};

/**
 * A página própria do Atendimento (/atendimento) — pra quem não usa o painel
 * (Colaboradora, que mora no /tarefas, e Partner, que só vê a barra ao vivo).
 *
 * O link da notificação continua sendo `/?tab=atendimento…`: o Service Worker
 * só aceita a raiz do app (validarDeepLink). Quem não usa o painel chega nele e
 * é levado pra cá com o mesmo item.
 */
export function paginaDoAtendimento(c: { item?: string | null; tipoDoItem?: string | null; filtros?: readonly string[] }): string {
  const id = String(c.item ?? "").trim();
  if ((c.tipoDoItem === "pergunta" || c.tipoDoItem === "conversa") && /^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    return `/atendimento?item=${encodeURIComponent(id)}&tipo=${c.tipoDoItem}`;
  }
  const f = (c.filtros ?? []).find((x) => x === "perguntas" || x === "mensagens");
  return f ? `/atendimento?f=${f}` : "/atendimento";
}

/** A página da equipe pra montar anúncio, com o mesmo anúncio aberto. */
export function paginaDoAnuncio(item?: string | null): string {
  const id = String(item ?? "").trim();
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? `/anuncios?item=${encodeURIComponent(id)}&tipo=anuncio` : "/anuncios";
}

/** A pergunta ou conversa que um endereço pede — `null` quando não é nenhuma das duas. */
export function itemDoAtendimento(c: { item?: string | null; tipoDoItem?: string | null }): { tipo: "pergunta" | "conversa"; id: string } | null {
  const id = String(c.item ?? "").trim();
  if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
  return c.tipoDoItem === "pergunta" || c.tipoDoItem === "conversa" ? { tipo: c.tipoDoItem, id } : null;
}
