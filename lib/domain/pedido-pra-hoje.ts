/**
 * "Pedido caiu pra hoje" — o pedido de AGÊNCIA que entra depois que a
 * separação do dia começou e ainda precisa sair hoje.
 *
 * ─── O PROBLEMA ─────────────────────────────────────────────────────────
 *
 * A separação começa por volta das 8h, com todas as etiquetas do dia já
 * impressas. Um pedido pago às 10h, 10h30 ou 11h que o ML manda despachar no
 * MESMO dia não está naquele lote: a etiqueta dele não foi impressa, e o
 * pacote passava batido. O aviso existe pra esse pedido, e só pra ele.
 *
 * ─── A REGRA ────────────────────────────────────────────────────────────
 *
 * Avisa quando TUDO isto vale:
 *  - pedido pago;
 *  - envio fora do Full (no Full quem despacha é o ML);
 *  - o prazo de despacho do ML (`/shipments/{id}/sla` → `expected_date`) é
 *    HOJE, no fuso da operação;
 *  - o pagamento entrou HOJE, a partir do início da separação (8h);
 *  - a etiqueta ainda não foi impressa nem o pacote despachado.
 *
 * Sem prazo do ML não há aviso: "talvez seja pra hoje" em todo pedido depois
 * das 8h seria ruído, e o aviso que vira ruído é desligado no primeiro dia.
 *
 * Tudo aqui é puro (sem rede nem banco) pra ser testado sem pedido real.
 */

export const FUSO_DA_SEPARACAO = "America/Sao_Paulo";

/** Quando a separação do dia começa (as etiquetas do lote já estão impressas). Pedido pago antes disso entra no lote. */
export const INICIO_DA_SEPARACAO = "08:00";

export type PedidoPraHoje = {
  status: string;
  /** Quando o pagamento foi aprovado (ou a criação, sem aprovação), ISO. */
  pagoEm: string;
  /** `logistic_type` do envio — "fulfillment" é Full. */
  logistica: string | null;
  /** `status`/`substatus` do envio. */
  statusDoEnvio: string | null;
  substatusDoEnvio: string | null;
  /** `expected_date` do SLA do ML: até quando despachar, ISO com fuso. */
  prazoDeDespacho: string | null;
};

export type DecisaoPraHoje =
  | { avisar: true; pagoEm: number; prazo: number }
  | { avisar: false; motivo: "nao_pago" | "full" | "sem_prazo" | "prazo_nao_e_hoje" | "antes_da_separacao" | "nao_e_de_hoje" | "ja_impresso" | "ja_despachado" | "data_invalida" };

/** "2026-12-10" no fuso da operação. */
export function diaNoFuso(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO_DA_SEPARACAO, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** Minutos desde a meia-noite no fuso da operação. */
function minutosNoFuso(ms: number): number {
  const partes = new Intl.DateTimeFormat("en-GB", { timeZone: FUSO_DA_SEPARACAO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const h = Number(partes.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(partes.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

function minutosDe(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** "10:42" no fuso da operação. */
export function horaNoFuso(ms: number): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO_DA_SEPARACAO, hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
}

export function decidirAvisoPraHoje(p: PedidoPraHoje, agora: number, inicio = INICIO_DA_SEPARACAO): DecisaoPraHoje {
  if (p.status !== "paid") return { avisar: false, motivo: "nao_pago" };
  if (String(p.logistica ?? "").toLowerCase() === "fulfillment") return { avisar: false, motivo: "full" };

  const envio = String(p.statusDoEnvio ?? "").toLowerCase();
  if (envio === "shipped" || envio === "delivered" || envio === "not_delivered" || envio === "cancelled") {
    return { avisar: false, motivo: "ja_despachado" };
  }
  if (String(p.substatusDoEnvio ?? "").toLowerCase() === "printed") return { avisar: false, motivo: "ja_impresso" };

  if (!p.prazoDeDespacho) return { avisar: false, motivo: "sem_prazo" };
  const prazo = Date.parse(p.prazoDeDespacho);
  const pagoEm = Date.parse(p.pagoEm);
  if (!Number.isFinite(prazo) || !Number.isFinite(pagoEm)) return { avisar: false, motivo: "data_invalida" };

  const hoje = diaNoFuso(agora);
  if (diaNoFuso(prazo) !== hoje) return { avisar: false, motivo: "prazo_nao_e_hoje" };
  if (diaNoFuso(pagoEm) !== hoje) return { avisar: false, motivo: "nao_e_de_hoje" };
  if (minutosNoFuso(pagoEm) < minutosDe(inicio)) return { avisar: false, motivo: "antes_da_separacao" };
  return { avisar: true, pagoEm, prazo };
}

/**
 * Filtro barato, sem ir ao ML: o pagamento entrou HOJE, a partir do início da
 * separação. Só esses pedidos valem a consulta do envio e do SLA.
 */
export function pagoHojeDepoisDaSeparacao(pagoEmIso: string, agora: number, inicio = INICIO_DA_SEPARACAO): boolean {
  const pagoEm = Date.parse(pagoEmIso);
  if (!Number.isFinite(pagoEm)) return false;
  return diaNoFuso(pagoEm) === diaNoFuso(agora) && minutosNoFuso(pagoEm) >= minutosDe(inicio);
}

/** Uma vez por pedido: retry do webhook e o sync não repetem. */
export function dedupeDoPraHoje(orderId: string): string {
  return `order_same_day:${orderId}`;
}

/** Os itens como cabem numa linha: "Trot's Menta Limão ×2 e mais 1". */
export function resumoDosItens(itens: { title?: string; quantity?: number }[]): string {
  const validos = itens.filter((i) => String(i.title ?? "").trim());
  if (validos.length === 0) return "";
  const primeiro = `${String(validos[0].title).trim()} ×${Math.max(1, Number(validos[0].quantity) || 1)}`;
  return validos.length > 1 ? `${primeiro} e mais ${validos.length - 1}` : primeiro;
}

/**
 * O texto do aviso. Sem valor nenhum: vai pra Colaboradora, que não vê
 * venda, e pra tela de bloqueio.
 */
export function conteudoDoAvisoPraHoje(p: { orderId: string; pagoEm: number; prazo: number; itens: { title?: string; quantity?: number }[] }): { title: string; body: string } {
  const itens = resumoDosItens(p.itens);
  return {
    title: `Pedido caiu pra hoje · ${horaNoFuso(p.pagoEm)}`,
    body: `${itens ? `${itens} · ` : ""}pedido ${p.orderId}. Chegou depois das etiquetas: imprimir e despachar hoje até ${horaNoFuso(p.prazo)}.`,
  };
}

/** O push vale até o prazo de despacho: depois dele o aviso já não muda nada. */
export function validadeDoAvisoPraHoje(prazo: number, agora: number): number {
  return Math.max(15 * 60_000, prazo - agora);
}

/**
 * Os pedidos que caíram pra hoje e ainda estão na lista — pra faixa da tela
 * (Tarefas, Etiquetas). Só os de HOJE e não dispensados, mais novos primeiro.
 */
export function pedidosPraHojeNaTela<T extends { type?: string; orderId?: string; dismissedBy?: Record<string, number>; tempo?: { ocorreuEm?: number | null; detectadoEm?: number } }>(
  itens: T[],
  email: string,
  agora: number,
): T[] {
  const hoje = diaNoFuso(agora);
  const vistos = new Set<string>();
  return itens
    .filter((e) => e.type === "order_same_day" && e.orderId)
    .filter((e) => !e.dismissedBy?.[email.toLowerCase()])
    .filter((e) => {
      const quando = e.tempo?.ocorreuEm ?? e.tempo?.detectadoEm;
      return typeof quando === "number" && diaNoFuso(quando) === hoje;
    })
    .sort((a, b) => (b.tempo?.ocorreuEm ?? 0) - (a.tempo?.ocorreuEm ?? 0))
    .filter((e) => (vistos.has(e.orderId!) ? false : (vistos.add(e.orderId!), true)));
}
