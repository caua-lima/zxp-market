import "server-only";
import { etapaOk, etapaParcial, type ResultadoEtapa } from "@/lib/domain/sync-resultado";
import { escolherLote, precisaReconferir } from "@/lib/domain/reconciliacao";
import { cupomDoPagamento, type EncargoDoPagamento } from "@/lib/domain/cupom-vendedor";
import { custoDoVendedor } from "@/lib/domain/frete-vendedor";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getAdminDb } from "@/lib/firebase/admin";
import {
  carregarProdutos,
  metaMargemAtual,
  notificarVendaConfirmada,
  vendaRecente,
} from "@/lib/ml/notificar-venda";
import { MAX_AVISOS_POR_SYNC, instanteDaConfirmacao } from "@/lib/domain/confirmacao-de-venda";
import { estadoDoPedido, mapOrderItems } from "@/lib/domain/estado-do-pedido";
import { canceladoPorSeparacao, nasceuDeSeparacao } from "@/lib/domain/separacao-pacote";
import { herdarDatasDaSeparacao } from "@/lib/ml/separacao-datas";
import { gravarPedidos } from "@/lib/ml/gravar-pedido";
import { sellerIdAtual } from "@/lib/ml/vendedor";
import { avisarSeCaiuPraHoje } from "@/lib/ml/pedido-pra-hoje";
import { pagoHojeDepoisDaSeparacao } from "@/lib/domain/pedido-pra-hoje";

const ML_API = "https://api.mercadolibre.com";
const MP_API = "https://api.mercadopago.com";

export type SyncRange = { from: string; to: string };

/** Intervalo do mês atual (fuso BR, -03:00) em ISO. */
export function currentMonthRangeBR(): SyncRange {
  const brTime = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const year = brTime.getUTCFullYear();
  const month = brTime.getUTCMonth();
  const mm = String(month + 1).padStart(2, "0");
  const ld = String(new Date(Date.UTC(year, month + 1, 0)).getUTCDate()).padStart(2, "0");
  return {
    from: `${year}-${mm}-01T00:00:00.000-03:00`,
    to: `${year}-${mm}-${ld}T23:59:59.999-03:00`,
  };
}

/**
 * Intervalo do MÊS ANTERIOR (fuso BR). O cron precisa dele porque dado de
 * venda não para de mudar quando o mês vira: o repasse do Mercado Pago cai
 * dias depois, devolução em disputa fecha depois, envio finaliza depois.
 * Sincronizar só o mês corrente congelava o fechamento do mês passado.
 */
export function previousMonthRangeBR(): SyncRange {
  const brTime = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const year = brTime.getUTCFullYear();
  const month = brTime.getUTCMonth(); // 0-based; -1 = mês anterior
  const ini = new Date(Date.UTC(year, month - 1, 1));
  const y = ini.getUTCFullYear();
  const m = ini.getUTCMonth();
  const mm = String(m + 1).padStart(2, "0");
  const ld = String(new Date(Date.UTC(y, m + 1, 0)).getUTCDate()).padStart(2, "0");
  return {
    from: `${y}-${mm}-01T00:00:00.000-03:00`,
    to: `${y}-${mm}-${ld}T23:59:59.999-03:00`,
  };
}

/** Intervalo dos últimos N dias (fuso BR) em ISO, incluindo hoje. */
export function lastNDaysRangeBR(days: number): SyncRange {
  const brNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  const to = brNow.toISOString().slice(0, 10);
  const brStart = new Date(brNow.getTime() - Math.max(0, days - 1) * 24 * 60 * 60 * 1000);
  const from = brStart.toISOString().slice(0, 10);
  return {
    from: `${from}T00:00:00.000-03:00`,
    to: `${to}T23:59:59.999-03:00`,
  };
}

// Mora no domínio desde o S12, junto do resto do estado do pedido; continua
// exportado daqui pra quem já importava.
export { mapOrderItems };

/** Executa `fn` sobre `items` com no máximo `limit` chamadas simultâneas. */
async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx]);
    }
  });
  await Promise.all(workers);
}

type ShipmentInfo = {
  cost: number | null;
  /** Frete que o COMPRADOR pagou — informativo, nunca entra no lucro. */
  buyerPaidShipping: number | null;
  /** Fim da faixa de entrega, quando o ML da uma em vez de um dia so. */
  estimadaAte: string;
  status: string;
  substatus: string;
  logistic: string;
  tracking: string;
  estimated: string;
  dateDelivered: string;   // data real da entrega (status_history)
};

/**
 * Busca custo (senders) + status/logística do envio numa passada.
 * Retorna null em falha (para permitir nova tentativa no próximo sync).
 */
type LeadTime = {
  estimated_delivery_time?: { date?: string };
  estimated_delivery_final?: { date?: string };
  estimated_delivery_limit?: { date?: string };
};
function pickEstimate(lt?: LeadTime): string {
  return String(lt?.estimated_delivery_final?.date ?? lt?.estimated_delivery_time?.date ?? lt?.estimated_delivery_limit?.date ?? "");
}

async function fetchShipment(accessToken: string, shipmentId: string): Promise<ShipmentInfo | null> {
  // x-format-new enriquece o envio (inclui lead_time/prazo)
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: "application/json", "x-format-new": "true" };
  try {
    // detalhe do envio (status, logística, tracking, prazo, list_cost)
    const rs = await fetchML(`${ML_API}/shipments/${shipmentId}`, { headers, cache: "no-store" });
    if (!rs.ok) return null;
    const j = (await rs.json()) as {
      status?: string; substatus?: string; logistic_type?: string; tracking_number?: string;
      shipping_option?: { cost?: number; list_cost?: number; estimated_delivery_time?: { date?: string }; estimated_delivery_final?: { date?: string } };
      base_cost?: number; lead_time?: LeadTime;
      status_history?: { date_delivered?: string };
    };
    const status = String(j.status ?? "");
    const substatus = String(j.substatus ?? "");
    const logistic = String(j.logistic_type ?? "");
    const tracking = String(j.tracking_number ?? "");
    const dateDelivered = String(j.status_history?.date_delivered ?? "");
    let estimated = pickEstimate(j.lead_time) ||
      String(j.shipping_option?.estimated_delivery_final?.date ?? j.shipping_option?.estimated_delivery_time?.date ?? "");
    // fallback: sub-recurso de prazo, quando o envio não trouxe lead_time
    if (!estimated) {
      try {
        const rl = await fetchML(`${ML_API}/shipments/${shipmentId}/lead_time`, { headers, cache: "no-store" });
        if (rl.ok) estimated = pickEstimate((await rl.json()) as LeadTime);
      } catch { /* segue */ }
    }
    /**
     * Limite da estimativa. O ML as vezes da uma FAIXA ("chega entre os dias
     * 2 e 3") em vez de um dia so; sem este campo a tela so consegue mostrar
     * o inicio da faixa como se fosse data exata.
     */
    const estimadaAte = String(
      (j.shipping_option as Record<string, { date?: string }> | undefined)?.estimated_delivery_limit?.date ?? "",
    );
    const buyerCost = Number(j.shipping_option?.cost ?? 0);
    const listCost = Number(j.shipping_option?.list_cost ?? 0);
    const baseCost = Number(j.base_cost ?? 0);

    // custo do vendedor: /costs senders (mais preciso), fallback list_cost em frete grátis
    // (sem x-format-new para não alterar a estrutura de custo já validada)
    const costHeaders = { Authorization: `Bearer ${accessToken}`, Accept: "application/json" };
    let cost: number | null = null;
    let buyerPaidShipping: number | null = null;
    try {
      const rc = await fetchML(`${ML_API}/shipments/${shipmentId}/costs`, { headers: costHeaders, cache: "no-store" });
      if (rc.ok) {
        const jc = (await rc.json()) as {
          senders?: { cost?: number }[];
          receiver?: { cost?: number };
        };
        const senders = Array.isArray(jc?.senders) ? jc.senders : [];
        const sum = senders.reduce((s, x) => s + Number(x?.cost ?? 0), 0);
        if (sum > 0) cost = sum;
        /**
         * `receiver.cost` é o frete que o COMPRADOR pagou — a resposta já vinha
         * e era descartada. Ele não entra em nenhuma conta de lucro (o custo do
         * vendedor é `senders`), mas é o que o painel do ML exibe na linha
         * "Envios", e sem ele a tela do app e a do ML pareciam discordar.
         */
        // Grava mesmo quando ZERO: frete grátis é zero de verdade, não
        // ausência de dado, e a tela usa essa diferença pra decidir se há o
        // que reconciliar com a linha "Envios" do ML.
        buyerPaidShipping = Number(jc?.receiver?.cost ?? 0);
      }
    } catch { /* segue */ }
    /**
     * Sem `senders`: o vendedor paga a TARIFA menos o que o comprador pagou.
     * Antes, comprador pagando qualquer parte virava "vendedor paga 0" — e
     * não é: no Abacaxi de 12/11 a tarifa era R$ 12,94, o comprador pagou
     * R$ 5,99 e o vendedor R$ 6,95. Frete zerado inflava a margem do pedido.
     */
    if (cost == null) cost = custoDoVendedor(listCost, baseCost, buyerCost);

    return { cost, buyerPaidShipping, status, substatus, logistic, tracking, estimated, estimadaAte, dateDelivered };
  } catch {
    return null;
  }
}

/** Ids de pedidos cujo envio já está em estado FINAL (não precisa re-buscar). */
/**
 * Ids que NÃO precisam ser re-buscados nesta rodada.
 *
 * Antes a regra era só o status: `delivered`, `not_delivered` ou `cancelled`
 * entrava no conjunto e o pedido nunca mais era consultado.
 *
 * Mas o que congela ali é o STATUS, não o dinheiro. O Mercado Livre ajusta
 * custo de frete DEPOIS da entrega — repesagem do pacote, sobretaxa, estorno,
 * correção de tarifa — e o valor da primeira leitura ficava gravado pra
 * sempre, com o CMV daquele pedido junto.
 *
 * Pior: um pedido cujo `/costs` falhou na hora ficava com o frete AUSENTE e
 * com status terminal. Nunca mais era tentado, e frete ausente vira margem
 * inflada — permanentemente.
 *
 * Agora quem decide é `precisaReconferir` (lib/domain/reconciliacao): sem o
 * dado financeiro tenta sempre; dentro da janela de ajuste reconfere no máximo
 * uma vez por dia; passada a janela, para — o ML não mexe mais, e continuar
 * perguntando gastaria chamada à toa.
 */
/** Versão da regra do frete do vendedor (2 = tarifa − parte do comprador, 12/11/2026). */
const REGRA_DO_FRETE = 2;

async function terminalShipmentIds(db: FirebaseFirestore.Firestore, orderIds: string[]): Promise<Set<string>> {
  const set = new Set<string>();
  const agora = Date.now();
  const CHUNK = 300;
  for (let i = 0; i < orderIds.length; i += CHUNK) {
    const refs = orderIds.slice(i, i + CHUNK).map((id) => db.collection("ml_orders").doc(id));
    if (refs.length === 0) continue;
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) {
      const st = String(snap.get("shipping_status") ?? "");
      // Entregue mas ainda sem a data de entrega salva → re-busca pra capturá-la.
      if (st === "delivered" && !snap.get("date_delivered")) continue;

      const reconferir = precisaReconferir({
        orderId: snap.id,
        statusEnvio: st,
        // `shipping_cost` ausente é buraco, não zero: zero é frete grátis.
        // Frete 0 gravado pela regra antiga (comprador pagou parte → "vendedor 0") é
        // suspeito: conta como sem dado até ser relido com a regra certa.
        temDadoFinanceiro: typeof snap.get("shipping_cost") === "number"
          && !(snap.get("shipping_cost") === 0 && snap.get("freteRegra") !== REGRA_DO_FRETE),
        finalizadoEm: String(snap.get("date_delivered") ?? snap.get("date_created") ?? ""),
        ultimaTentativa: Number(snap.get("reconciliadoEm") ?? 0) || null,
      }, agora);

      if (!reconferir) set.add(snap.id);
    }
  }
  return set;
}

/**
 * Quando cada pedido foi tentado pela última vez na busca do líquido.
 *
 * Sem este carimbo não há como girar a fila: a ordenação cairia de volta na
 * ordem natural da lista, que é justamente o que causava a fome.
 */
async function carimbosDeTentativa(
  db: FirebaseFirestore.Firestore,
  orderIds: string[],
): Promise<Map<string, number>> {
  const mapa = new Map<string, number>();
  const CHUNK = 300;
  for (let i = 0; i < orderIds.length; i += CHUNK) {
    const refs = orderIds.slice(i, i + CHUNK).map((id) => db.collection("ml_orders").doc(id));
    if (refs.length === 0) continue;
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) {
      const t = Number(snap.get("netTentadoEm") ?? 0);
      if (Number.isFinite(t) && t > 0) mapa.set(snap.id, t);
    }
  }
  return mapa;
}

/** Ids de pedidos que já têm o campo salvo no Firestore (evita re-buscar). */
async function idsComCampo(db: FirebaseFirestore.Firestore, orderIds: string[], field: string): Promise<Set<string>> {
  const set = new Set<string>();
  const CHUNK = 300;
  for (let i = 0; i < orderIds.length; i += CHUNK) {
    const refs = orderIds.slice(i, i + CHUNK).map((id) => db.collection("ml_orders").doc(id));
    if (refs.length === 0) continue;
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) if (snap.get(field)) set.add(snap.id);
  }
  return set;
}

/** Como idsComCampo, mas zero conta: o campo numérico existe. */
async function idsComNumero(db: FirebaseFirestore.Firestore, orderIds: string[], field: string): Promise<Set<string>> {
  const set = new Set<string>();
  for (let i = 0; i < orderIds.length; i += 300) {
    const refs = orderIds.slice(i, i + 300).map((id) => db.collection("ml_orders").doc(id));
    if (refs.length === 0) continue;
    for (const snap of await db.getAll(...refs)) if (typeof snap.get(field) === "number") set.add(snap.id);
  }
  return set;
}

/**
 * Detalhe do pagamento no Mercado Pago: líquido REAL (net_received_amount) e a
 * data de liberação. Usa o mesmo token do ML. Retorna null se não autorizado.
 */
async function fetchPaymentInfo(accessToken: string, paymentId: string): Promise<{ net: number; release: string; cupom: number } | null> {
  try {
    const r = await fetchML(`${MP_API}/v1/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { status?: string; money_release_date?: string; transaction_details?: { net_received_amount?: number }; charges_details?: EncargoDoPagamento[] };
    const recusado = j.status === "rejected" || j.status === "cancelled";
    return { net: Number(j.transaction_details?.net_received_amount ?? 0), release: String(j.money_release_date ?? ""), cupom: recusado ? 0 : cupomDoPagamento(j.charges_details) };
  } catch {
    return null;
  }
}

/**
 * Pagina os pedidos do período, PRESERVANDO o que já veio.
 *
 * Antes fazia `throw` na primeira página que falhasse — e as páginas já
 * buscadas iam junto. Setecentos pedidos lidos com sucesso viravam nada porque
 * a página 15 deu erro, o erro subia até a rota, que respondia 500, e
 * `savedOrders` nunca chegava a ser reportado.
 *
 * E não havia cursor: a rodada seguinte começava do offset 0, batia na mesma
 * falha e descartava tudo de novo. O rabo do período nunca sincronizava.
 *
 * @param inicio offset de onde continuar — o cursor guardado da rodada anterior.
 */
async function fetchAllOrders(
  accessToken: string,
  range: SyncRange,
  extraQuery = "",
  inicio = 0,
): Promise<{ pedidos: Record<string, unknown>[]; completo: boolean; cursor: number; erro?: unknown }> {
  const all: Record<string, unknown>[] = [];
  let offset = Math.max(0, Number(inicio) || 0);
  const limit = 50;

  while (true) {
    const url =
      `${ML_API}/orders/search?seller=${await sellerIdAtual()}` +
      `&order.date_created.from=${encodeURIComponent(range.from)}` +
      `&order.date_created.to=${encodeURIComponent(range.to)}` +
      `${extraQuery}&limit=${limit}&offset=${offset}`;

    let data: { results?: Record<string, unknown>[]; paging?: { total?: number } };
    try {
      const res = await fetchML(url, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
        cache: "no-store",
      });
      // O corpo NÃO entra no erro: pode trazer identificadores, e este texto
      // acaba gravado no estado da sincronização.
      if (!res.ok) return { pedidos: all, completo: false, cursor: offset, erro: `ML orders ${res.status}` };
      data = await res.json();
    } catch (err) {
      // Rede caiu no meio: devolve o que já veio, marcado como incompleto.
      return { pedidos: all, completo: false, cursor: offset, erro: err };
    }

    const results = data.results ?? [];
    all.push(...results);
    const total = data.paging?.total ?? 0;
    offset += results.length;
    if (offset >= total || results.length === 0) break;
  }
  return { pedidos: all, completo: true, cursor: offset };
}

/** Busca pedidos do período no ML (com custo de frete real) e grava em `ml_orders`. */
export async function syncOrdersRange(
  accessToken: string,
  range: SyncRange,
  /** Offset de onde continuar, quando a rodada anterior não terminou. */
  inicio = 0,
): Promise<ResultadoEtapa> {
  const db = getAdminDb();
  const busca = await fetchAllOrders(accessToken, range, "", inicio);
  const all = busca.pedidos;

  // ── Envio (Full): custo + status, via API de envios ──
  // Re-busca envios não-finais para o status ficar atualizado (a caminho→entregue)
  const orderIds = all.map((o) => String((o as Record<string, unknown>).id));
  const finais = await terminalShipmentIds(db, orderIds);

  const toFetch: { orderId: string; shipmentId: string }[] = [];
  for (const o of all) {
    const orderId = String((o as Record<string, unknown>).id);
    const shipmentId = String((o.shipping as Record<string, unknown>)?.id ?? "").trim();
    if (shipmentId && !finais.has(orderId)) toFetch.push({ orderId, shipmentId });
  }

  const infoByOrder = new Map<string, ShipmentInfo>();
  await mapPool(toFetch, 8, async ({ orderId, shipmentId }) => {
    const info = await fetchShipment(accessToken, shipmentId);
    if (info) infoByOrder.set(orderId, info);
  });

  // ── Repasse + líquido REAL (Mercado Pago, por pagamento do pedido) ──
  // net_received_amount e money_release_date vêm do pagamento. Busca o detalhe
  // do MP só de quem ainda não tem o líquido salvo (limite por rodada).
  const releaseByOrder = new Map<string, string>();     // do MP (preferido)
  const releaseFromSearch = new Map<string, string>();  // do payload de busca (fallback)
  const netByOrder = new Map<string, number>();
  const paymentsByOrder = new Map<string, string[]>();
  for (const o of all) {
    const oo = o as Record<string, unknown>;
    const id = String(oo.id);
    const payments = Array.isArray(oo.payments) ? (oo.payments as Record<string, unknown>[]) : [];
    paymentsByOrder.set(id, payments.map((p) => String(p.id ?? "")).filter(Boolean));
    const rel = payments.map((p) => String(p.money_release_date ?? "")).filter(Boolean).sort().pop() ?? "";
    if (rel) releaseFromSearch.set(id, rel);
  }
  const cupomByOrder = new Map<string, number>();
  const comNet = await idsComCampo(db, orderIds, "net_received");
  // Zero é um cupom lido; falta é o campo não existir.
  const comCupom = await idsComNumero(db, orderIds, "cupom_vendedor");
  const jaTemNet = new Set([...comNet].filter((id) => comCupom.has(id)));
  /**
   * O teto continua — ele protege a quota da API. O que mudou é que a fila
   * GIRA.
   *
   * Era `.slice(0, 250)` sobre a lista na ordem natural: com mais de 250
   * pendentes, a rodada pegava sempre os MESMOS primeiros 250, na mesma ordem,
   * toda vez. Se alguns falhassem de forma persistente, os demais nunca eram
   * alcançados — fome permanente, com o job reportando sucesso.
   *
   * Ordenando pela tentativa mais antiga (nunca tentado primeiro), todos
   * entram eventualmente.
   */
  const tentativasMP = await carimbosDeTentativa(db, orderIds.filter((id) => !jaTemNet.has(id)));
  const tentadoNestaRodada = new Set<string>();
  const buscarMP = escolherLote(
    orderIds.filter((id) => !jaTemNet.has(id)).map((id) => ({ orderId: id, ultimaTentativa: tentativasMP.get(id) ?? null })),
    250,
  ).map((c) => c.orderId);
  await mapPool(buscarMP, 8, async (id) => {
    let net = 0;
    let release = "";
    let cupom = 0;
    let leuTodos = (paymentsByOrder.get(id) ?? []).length > 0;
    for (const pid of paymentsByOrder.get(id) ?? []) {
      const info = await fetchPaymentInfo(accessToken, pid);
      if (!info) { leuTodos = false; continue; }
      cupom += info.cupom;
      net += info.net;
      if (info.release > release) release = info.release; // libera na data mais tardia
    }
    if (net > 0) netByOrder.set(id, net);
    if (leuTodos) cupomByOrder.set(id, Math.round(cupom * 100) / 100);
    if (release) releaseByOrder.set(id, release);
    // Tentado — mesmo sem resultado. E o carimbo que faz a fila GIRAR: sem
    // ele, um pedido que falha sempre seguraria a vaga pra sempre e os demais
    // nunca chegariam a ser tentados.
    tentadoNestaRodada.add(id);
  });

  // ── Gravação ──
  // O estado do pedido só é gravado se este retrato não for mais velho que o
  // do documento — o webhook pode ter gravado um cancelamento enquanto esta
  // rodada buscava envio e pagamento (S12, lib/domain/estado-do-pedido.ts).
  await gravarPedidos(db, all.map((order) => {
    const o = order as Record<string, unknown>;
    const orderId = String(o.id);
    // Repasse (data) e líquido real do Mercado Pago.
    const moneyRelease = releaseByOrder.get(orderId) ?? releaseFromSearch.get(orderId) ?? "";
    const netReceived = netByOrder.get(orderId);
    const complemento: Record<string, unknown> = {
      ...(tentadoNestaRodada.has(orderId) ? { netTentadoEm: Date.now() } : {}),
    };
    if (moneyRelease) complemento.money_release_date = moneyRelease;
    if (typeof netReceived === "number" && netReceived > 0) complemento.net_received = netReceived;
    const cupom = cupomByOrder.get(orderId);
    if (cupom != null) complemento.cupom_vendedor = cupom;
    const info = infoByOrder.get(orderId);
    if (info) {
      // Quando reconferimos — é o que faz a janela de ajuste girar em vez de
      // reconsultar o mesmo pedido a cada rodada.
      complemento.reconciliadoEm = Date.now();
      if (typeof info.cost === "number") { complemento.shipping_cost = info.cost; complemento.freteRegra = REGRA_DO_FRETE; }
      if (typeof info.buyerPaidShipping === "number") complemento.shipping_cost_comprador = info.buyerPaidShipping;
      complemento.shipping_status = info.status;
      complemento.shipping_substatus = info.substatus;
      complemento.logistic_type = info.logistic;
      complemento.tracking = info.tracking;
      complemento.estimated_delivery = info.estimated;
      if (info.estimadaAte) complemento.estimated_delivery_limit = info.estimadaAte;
      if (info.dateDelivered) complemento.date_delivered = info.dateDelivered;
    }
    return { orderId, estado: estadoDoPedido(o), complemento };
  }));

  // Separação de pacote: os pedidos novos herdam a data da compra (lib/ml/separacao-datas.ts).
  await herdarDatasDaSeparacao(db).catch((e) => console.error("herdarDatasDaSeparacao", e));

  await notificarVendasPendentes(all);

  /**
   * O que veio é gravado mesmo quando a paginação não terminou — descartar
   * seria repetir o bug. O que muda é o `completo`, e o cursor pra a próxima
   * rodada continuar de onde parou em vez de recomeçar e falhar no mesmo ponto.
   */
  return busca.completo
    ? etapaOk("pedidos", all.length)
    : etapaParcial("pedidos", all.length, busca.cursor, busca.erro);
}

/**
 * REDE DE SEGURANÇA das notificações de venda.
 *
 * O push dependia inteiramente de o Mercado Livre chamar o nosso webhook.
 * Quando esse caminho falha — notificação não cadastrada no painel de
 * Developers, tópico `orders_v2` não assinado, URL apontando pro deploy
 * antigo, retry estourado, indisponibilidade momentânea — a venda entrava no
 * Dashboard normalmente e o aviso simplesmente nunca saía, sem nada
 * registrando a falta.
 *
 * Como o sync já passa por todos os pedidos do período, ele é o lugar natural
 * pra fechar esse buraco: pedido pago e RECENTE que ainda não tem evento
 * ganha o aviso agora. O webhook segue sendo o caminho rápido (segundos) e
 * isto é a rede (minutos).
 *
 * Não duplica: `notificarVendaConfirmada` usa `dedupeKey` criado com
 * `create()` atômico, então webhook e sync podem correr juntos que só um
 * cria o evento. E o teto de 12h de idade impede que um sync de mês inteiro
 * dispare avisos de vendas antigas.
 */
async function notificarVendasPendentes(orders: unknown[]): Promise<void> {
  // A idade que conta é a da APROVAÇÃO do pagamento (ver lib/domain/confirmacao-de-venda): pedido criado
  // ontem e pago agora é venda de agora, e uma importação de pedidos antigos já pagos continua sem avisar.
  // Mais recentes primeiro e com teto por execução — segunda trava contra um enxame de pushes.
  const candidatos = orders
    .map((o) => o as Record<string, unknown>)
    // Pedido que nasceu da separação de pacote é a mesma compra já avisada.
    .filter((o) => String(o.status ?? "") === "paid" && !nasceuDeSeparacao(o) && vendaRecente(instanteDaConfirmacao(o)))
    .sort((a, b) => Date.parse(instanteDaConfirmacao(b)) - Date.parse(instanteDaConfirmacao(a)))
    .slice(0, MAX_AVISOS_POR_SYNC);
  if (candidatos.length === 0) return;

  const db = getAdminDb();
  // Contexto carregado UMA vez pro lote — sem isto seria uma varredura do
  // estoque por pedido.
  const [{ porMlb, porSku }, metaMargem] = await Promise.all([
    carregarProdutos(db),
    metaMargemAtual(db),
  ]);

  for (const o of candidatos) {
    try {
      await notificarVendaConfirmada({
        orderId: String(o.id),
        status: "paid",
        dateCreated: String(o.date_created ?? ""),
        datePaid: instanteDaConfirmacao(o),
        items: mapOrderItems(o),
        shippingId: String((o.shipping as Record<string, unknown>)?.id ?? "").trim() || null,
      }, { porMlb, porSku, metaMargem });
    } catch {
      // Best-effort por pedido: uma venda que falhe no aviso não pode
      // derrubar o sync inteiro, que é o que mantém o Dashboard correto.
    }
  }

  // Rede de segurança do "pedido caiu pra hoje" (o webhook é o caminho rápido).
  // Só os pagos hoje depois das 8h vão ao ML; o aviso é um só por pedido.
  const agora = Date.now();
  for (const o of candidatos.filter((x) => pagoHojeDepoisDaSeparacao(instanteDaConfirmacao(x), agora))) {
    await avisarSeCaiuPraHoje({
      orderId: String(o.id),
      status: "paid",
      pagoEm: instanteDaConfirmacao(o),
      shippingId: String((o.shipping as Record<string, unknown>)?.id ?? "").trim() || null,
      itens: mapOrderItems(o),
    }, agora).catch(() => { /* melhor-esforço, como o aviso de venda */ });
  }
}

/**
 * Busca pedidos cancelados do período e grava/atualiza em `ml_returns`.
 *
 * Devolve `ResultadoEtapa` em vez de um número: zero por não ter cancelamento
 * e zero por não ter conseguido buscar são coisas diferentes, e o número
 * sozinho não distinguia as duas.
 */
export async function syncReturnsRange(
  accessToken: string,
  range: SyncRange,
  inicio = 0,
): Promise<ResultadoEtapa> {
  const db = getAdminDb();
  const busca = await fetchAllOrders(accessToken, range, "&order.status=cancelled", inicio);
  const all = busca.pedidos;
  // Nada a gravar, mas o resultado carrega se a BUSCA terminou: "não houve
  // cancelamento" e "não consegui perguntar" são respostas diferentes.
  if (all.length === 0) {
    return busca.completo
      ? etapaOk("devolucoes", 0)
      : etapaParcial("devolucoes", 0, busca.cursor, busca.erro);
  }

  const BATCH_SIZE = 400;
  for (let i = 0; i < all.length; i += BATCH_SIZE) {
    const batch = db.batch();
    for (const order of all.slice(i, i + BATCH_SIZE)) {
      const o = order as Record<string, unknown>;
      const id = String(o.id);
      // Pacote separado na agência não é cancelamento: o ML cancela o original
      // e cria pedidos novos (lib/domain/separacao-pacote). Sai do cache de
      // cancelados — inclusive o que um sync antigo já tinha gravado.
      if (canceladoPorSeparacao(o)) {
        batch.delete(db.collection("ml_returns").doc(id));
        continue;
      }
      batch.set(
        db.collection("ml_returns").doc(id),
        {
          order_id: id,
          status: o.status ?? null,
          tipo: "cancelamento",
          date_created: String(o.date_created ?? ""),
          total_amount: Number(o.total_amount ?? 0),
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
    }
    await batch.commit();
  }
  return busca.completo
    ? etapaOk("devolucoes", all.length)
    : etapaParcial("devolucoes", all.length, busca.cursor, busca.erro);
}

/**
 * Busca DEVOLUÇÕES reais (claims do tipo return) via API de pós-venda e grava
 * em `ml_returns` com motivo e produto. Best-effort: falha silenciosa (mantém
 * as devoluções baseadas em cancelamento como fallback).
 */
export async function syncClaimsRange(accessToken: string, range: SyncRange): Promise<ResultadoEtapa> {
  const db = getAdminDb();
  const headers = { Authorization: `Bearer ${accessToken}`, Accept: "application/json", "x-format-new": "true" };

  // 1. Coleta claims (paginado)
  const claims: Record<string, unknown>[] = [];
  let offset = 0;
  while (offset <= 500) {
    // Sem um filtro o ML responde 400 ("atLeastOneFilterProvided", 29/11/2026) e nenhuma devolução entrava.
    const res = await fetchML(`${ML_API}/post-purchase/v1/claims/search?player_role=respondent&player_user_id=${await sellerIdAtual()}&sort=date_created:desc&limit=50&offset=${offset}`, {
      headers,
      cache: "no-store",
    });
    /**
     * Isto era `return 0`. Falta de permissão devolvia ZERO RECLAMAÇÕES
     * SINCRONIZADAS — exatamente o que o app devolve quando não houve
     * reclamação nenhuma. A rota reportava `savedClaims: 0` com `ok: true`, e
     * ninguém tinha como saber a diferença entre "está tudo em ordem" e "não
     * consegui olhar".
     */
    if (!res.ok) return etapaParcial("reclamacoes", 0, offset, `claims ${res.status}`);
    const data = (await res.json()) as { data?: Record<string, unknown>[]; results?: Record<string, unknown>[]; paging?: { total?: number } };
    const results = data.data ?? data.results ?? [];
    claims.push(...results);
    const total = data.paging?.total ?? results.length;
    offset += results.length;
    if (offset >= total || results.length === 0) break;
  }
  // Buscou e não havia nada: isso é sucesso, e o fallback por cancelamento
  // continua valendo.
  if (claims.length === 0) return etapaOk("reclamacoes", 0);

  const fromDate = range.from.slice(0, 10);
  const toDate = range.to.slice(0, 10);

  // 2. Filtra devoluções no período
  const devs = claims.filter((c) => {
    const type = String(c.type ?? "").toLowerCase();
    const isReturn = type.includes("return") || type.includes("devol");
    const dc = String(c.date_created ?? "").slice(0, 10);
    return isReturn && dc >= fromDate && dc <= toDate;
  });
  if (devs.length === 0) return etapaOk("reclamacoes", 0);

  // 3. Enriquecer com dados do pedido (valor + produto) do cache Firestore
  const orderIds = devs.map((c) => String(c.resource_id ?? c.resource ?? c.order_id ?? "")).filter(Boolean);
  const orderMap = new Map<string, FirebaseFirestore.DocumentData>();
  const CHUNK = 300;
  for (let i = 0; i < orderIds.length; i += CHUNK) {
    const refs = orderIds.slice(i, i + CHUNK).map((id) => db.collection("ml_orders").doc(id));
    if (refs.length === 0) continue;
    const snaps = await db.getAll(...refs);
    for (const s of snaps) if (s.exists) orderMap.set(s.id, s.data()!);
  }

  const batch = db.batch();
  for (const c of devs) {
    const orderId = String(c.resource_id ?? c.resource ?? c.order_id ?? "");
    if (!orderId) continue;
    const ord = orderMap.get(orderId);
    const items = (ord?.items as { title?: string }[]) ?? [];
    const produto = items.map((it) => it.title).filter(Boolean).join(", ");
    const valor = Number(c.amount ?? ord?.total_amount ?? 0);
    batch.set(
      db.collection("ml_returns").doc(orderId),
      {
        order_id: orderId,
        claim_id: String(c.id ?? ""),
        tipo: "devolucao",
        status: String(c.status ?? ""),
        // stage/status dizem se a devolução ainda está em disputa: sem isso não
        // dá para saber se ela foi concluída antes de descontar do lucro.
        stage: String(c.stage ?? ""),
        reason: String(c.reason_id ?? c.reason ?? ""),
        produto,
        date_created: String(c.date_created ?? ord?.date_created ?? ""),
        total_amount: valor,
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
  }
  await batch.commit();
  return etapaOk("reclamacoes", devs.length);
}
