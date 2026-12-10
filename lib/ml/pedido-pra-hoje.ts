import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { caminhoDoTime } from "@/lib/empresas";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { destinoDoAviso } from "@/lib/domain/destino-notificacao";
import { podeCapacidade } from "@/lib/domain/capacidades";
import { papelDe, type PermissionTab } from "@/lib/domain/types";
import type { SalePushPayload } from "@/lib/domain/notifications";
import {
  conteudoDoAvisoPraHoje,
  decidirAvisoPraHoje,
  dedupeDoPraHoje,
  pagoHojeDepoisDaSeparacao,
  validadeDoAvisoPraHoje,
  type DecisaoPraHoje,
} from "@/lib/domain/pedido-pra-hoje";

const ML_API = "https://api.mercadolibre.com";

/**
 * Servidor do aviso "pedido caiu pra hoje" — a regra mora em
 * lib/domain/pedido-pra-hoje.ts.
 *
 * Só LEITURA no ML: o envio (logística, status) e o SLA (`expected_date`, o
 * limite de despacho). Nada é alterado na conta.
 *
 * Quem recebe: quem usa Etiquetas (`usar_etiquetas` — o dono, o Sócio e a
 * Colaboradora, que é quem separa). Direcionado: cai no feed pessoal de cada
 * um, e a Colaboradora vê a faixa "Caiu pra hoje" no /tarefas.
 */

export type PedidoParaPraHoje = {
  orderId: string;
  status: string;
  /** Aprovação do pagamento (ou criação), ISO. */
  pagoEm: string;
  shippingId: string | null;
  itens: { title?: string; quantity?: number }[];
};

async function lerJson(caminho: string, token: string): Promise<Record<string, unknown> | null> {
  const r = await fetchML(`${ML_API}${caminho}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`ML ${caminho.split("/")[1]} ${r.status}`);
  return (await r.json()) as Record<string, unknown>;
}

/** Quem separa: os e-mails com `usar_etiquetas` agora. */
export async function quemSepara(): Promise<string[]> {
  const snap = await getAdminDb().collection(caminhoDoTime()).get();
  const emails = new Set<string>();
  for (const d of snap.docs) {
    const x = d.data() ?? {};
    const permissoes: PermissionTab[] = Array.isArray(x.permissoesEdicao) ? (x.permissoesEdicao as PermissionTab[]) : [];
    const email = String(x.email ?? d.id).trim().toLowerCase();
    if (email && podeCapacidade(papelDe(x.role), permissoes, "usar_etiquetas")) emails.add(email);
  }
  return [...emails].sort();
}

export type ResultadoPraHoje =
  | { estado: "avisado" | "ja_avisado"; eventId: string }
  | { estado: "ignorado"; motivo: Extract<DecisaoPraHoje, { avisar: false }>["motivo"] | "sem_envio" | "sem_quem_separe" | "envio_nao_encontrado" };

/**
 * Avisa se o pedido caiu pra hoje depois das etiquetas. Idempotente: um aviso
 * por pedido (`order_same_day:{id}`), então webhook e sync podem chamar juntos.
 * Lança só em falha de rede/ML que vale retentar — quem chama decide engolir.
 */
export async function avisarSeCaiuPraHoje(p: PedidoParaPraHoje, agora = Date.now()): Promise<ResultadoPraHoje> {
  // Filtro barato antes de ir ao ML: só pedido pago HOJE, depois das 8h.
  if (p.status !== "paid") return { estado: "ignorado", motivo: "nao_pago" };
  if (!pagoHojeDepoisDaSeparacao(p.pagoEm, agora)) return { estado: "ignorado", motivo: "antes_da_separacao" };
  if (!p.shippingId) return { estado: "ignorado", motivo: "sem_envio" };

  const token = await getValidMlAccessToken();
  const envio = await lerJson(`/shipments/${encodeURIComponent(p.shippingId)}`, token);
  if (!envio) return { estado: "ignorado", motivo: "envio_nao_encontrado" };
  const logistica = String(envio.logistic_type ?? "");
  // Full: o ML despacha — nem consulta o SLA.
  if (logistica.toLowerCase() === "fulfillment") return { estado: "ignorado", motivo: "full" };
  const sla = await lerJson(`/shipments/${encodeURIComponent(p.shippingId)}/sla`, token).catch(() => null);

  const decisao = decidirAvisoPraHoje({
    status: p.status,
    pagoEm: p.pagoEm,
    logistica,
    statusDoEnvio: String(envio.status ?? ""),
    substatusDoEnvio: String(envio.substatus ?? ""),
    prazoDeDespacho: typeof sla?.expected_date === "string" ? sla.expected_date : null,
  }, agora);
  if (!decisao.avisar) return { estado: "ignorado", motivo: decisao.motivo };

  const audiencia = await quemSepara();
  if (audiencia.length === 0) return { estado: "ignorado", motivo: "sem_quem_separe" };

  const dedupeKey = dedupeDoPraHoje(p.orderId);
  const { title, body } = conteudoDoAvisoPraHoje({ orderId: p.orderId, pagoEm: decisao.pagoEm, prazo: decisao.prazo, itens: p.itens });
  const deepLink = destinoDoAviso("order_same_day", { orderId: p.orderId });
  const payload: SalePushPayload = {
    eventId: dedupeKey, type: "order_same_day", title, body,
    tag: `pra-hoje-${p.orderId}`, orderId: p.orderId, deepLink,
    productName: p.itens[0]?.title || undefined,
    timestamp: new Date(agora).toISOString(),
  };
  const r = await criarEventoEPublicar({
    type: "order_same_day", severity: "warning", entityType: "order", entityId: p.orderId,
    dedupeKey, title, body,
    orderId: p.orderId, orderExternalId: p.orderId,
    productName: p.itens[0]?.title || undefined,
    quantity: p.itens.reduce((s, i) => s + (Number(i.quantity) || 0), 0) || undefined,
    deepLink,
    prazoDeDespacho: decisao.prazo,
    financialState: "unavailable",
    tempo: { ocorreuEm: decisao.pagoEm, detectadoEm: agora, certeza: "exata" },
  }, especDoPush(dedupeKey, "order_same_day", payload, false, {
    audiencia, origem: "pedido:pra_hoje", atualizaEvento: false,
    // O outbox conta a validade a partir de agora: vale até o limite de despacho.
    validadeMs: validadeDoAvisoPraHoje(decisao.prazo, agora),
  }), { audiencia });
  return { estado: r.created ? "avisado" : "ja_avisado", eventId: dedupeKey };
}
