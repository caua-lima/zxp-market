import "server-only";
import { custoDoVendedor } from "@/lib/domain/frete-vendedor";
import { aplicarDatasHerdadas, motivoDoCancelamento } from "@/lib/domain/separacao-pacote";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "./fetch-ml";
import { sellerIdAtual } from "@/lib/ml/vendedor";
import { recortarPorDiaBR } from "@/lib/domain/periodo-br";

export const ML_API = "https://api.mercadolibre.com";

export type OrderItemDoc = {
  sku?: string;
  item_id?: string;
  quantity?: number;
  unit_price?: number;
  sale_fee?: number;
  title?: string;
};

export type OrderDoc = {
  order_id: string;
  status: string;
  date_created: string;
  total_amount: number;
  shipping_id?: string;
  shipping_cost?: number | null;
  /** Pacote: agrupa os pedidos de uma mesma compra com produtos diferentes. */
  pack_id?: string | null;
  motivo_cancelamento?: string | null;
  items: OrderItemDoc[];
};

/** Lê os pedidos de um intervalo (UTC e BR) do Firestore, deduplicando por order_id. */
/**
 * UMA busca no lugar das duas (janela UTC + janela BR). As duas janelas se
 * sobrepõem quase inteiras — a BR começa e termina 3 h antes, e em texto
 * "…-03:00" vem antes de "…Z" —, então a união delas é um intervalo só:
 * do menor começo ao maior fim. Mesmo resultado, metade das leituras (as
 * duas buscas liam o período inteiro cada uma; em 11/11/2026 a cota diária
 * do Firestore acabou antes das 13 h).
 */
export const menorTexto = (a: string, b: string) => (a < b ? a : b);
export const maiorTexto = (a: string, b: string) => (a > b ? a : b);
/**
 * De onde a busca no banco começa: 1 h ANTES do primeiro dia.
 *
 * A data é guardada como o ML manda, em -04:00: a venda das 00:13 de Brasília está escrita
 * "23:13" do dia anterior e, comparada como texto, ficava fora do primeiro dia do filtro. Em
 * 29/12/2026, "Ontem" em Pedidos dava uma venda a menos que o Dashboard. Quem lê com esta
 * janela recorta depois pelo dia de Brasília (recortarPorDiaBR).
 */
export const inicioDaBusca = (inicioUTC: string, inicioBR: string) => {
  const menor = menorTexto(inicioUTC, inicioBR);
  return new Date(Date.parse(`${menor.slice(0, 10)}T00:00:00Z`) - 3_600_000).toISOString().slice(0, 19);
};
/** O lugar da segunda busca, vazio: quem chama continua juntando as duas como antes. */
export const SEM_DOCS = { docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] };

export async function loadOrders(
  db: FirebaseFirestore.Firestore,
  start: string,
  end: string,
  startBR: string,
  endBR: string,
): Promise<FirebaseFirestore.DocumentData[]> {
  const [snapUTC, snapBR] = await Promise.all([
    db.collection("ml_orders").where("date_created", ">=", inicioDaBusca(start, startBR)).where("date_created", "<=", maiorTexto(end, endBR)).get(),
    SEM_DOCS,
  ]);
  const map = new Map<string, FirebaseFirestore.DocumentData>();
  for (const snap of [snapUTC, snapBR])
    for (const doc of snap.docs) {
      const d = doc.data();
      map.set(d.order_id ?? doc.id, d);
    }
  return recortarPorDiaBR(Array.from(map.values()), startBR.slice(0, 10), endBR.slice(0, 10)).dentro;
}

/**
 * Busca pedidos AO VIVO no ML para o intervalo (evita depender da sincronização
 * para o faturamento/pedidos aparecerem). Retorna null em falha (usa fallback).
 * O frete (shipping_cost) é enriquecido do cache do Firestore depois.
 */
export async function fetchOrdersLive(
  token: string,
  fromISO: string,
  toISO: string,
): Promise<FirebaseFirestore.DocumentData[] | null> {
  try {
    const all: FirebaseFirestore.DocumentData[] = [];
    let offset = 0;
    while (true) {
      const url =
        `${ML_API}/orders/search?seller=${await sellerIdAtual()}` +
        `&order.date_created.from=${encodeURIComponent(fromISO)}` +
        `&order.date_created.to=${encodeURIComponent(toISO)}` +
        `&limit=50&offset=${offset}`;
      const res = await fetchML(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as { results?: Record<string, unknown>[]; paging?: { total?: number } };
      const results = data.results ?? [];
      for (const o of results) {
        const rawItems = (o.order_items as Record<string, unknown>[]) ?? [];
        all.push({
          order_id: String(o.id),
          status: String(o.status ?? ""),
          date_created: String(o.date_created ?? ""),
          total_amount: Number(o.total_amount ?? 0),
          shipping_id: String((o.shipping as Record<string, unknown>)?.id ?? ""),
          pack_id: o.pack_id ? String(o.pack_id) : null,
          // "pack_splitted" = o ML cancelou só porque o pacote foi separado (lib/domain/separacao-pacote).
          motivo_cancelamento: motivoDoCancelamento(o),
          /**
           * O comprador é o que permite reconhecer a SEPARAÇÃO DE ENVIO quando
           * o Mercado Livre não reaproveita o `pack_id`: o pedido original é
           * cancelado e outros nascem no lugar, do mesmo comprador, no mesmo
           * dia, com os mesmos itens. Sem este campo (a busca de pedidos nunca
           * o trazia, só o sync completo) não havia como ligar um ao outro, e
           * o cancelamento administrativo era contado como venda perdida.
           */
          buyer_id: (o.buyer as Record<string, unknown>)?.id
            ? String((o.buyer as Record<string, unknown>).id)
            : null,
          items: rawItems.map((it) => {
            const itemObj = (it.item as Record<string, unknown>) ?? {};
            const itemId = String(itemObj.id ?? "").trim();
            const sellerSku = String(itemObj.seller_sku ?? "").trim();
            return {
              item_id: itemId,
              sku: sellerSku || itemId,
              title: String(itemObj.title ?? ""),
              quantity: Number(it.quantity ?? 0),
              unit_price: Number(it.unit_price ?? 0),
              sale_fee: Number(it.sale_fee ?? 0),
            };
          }),
        });
      }
      const total = data.paging?.total ?? 0;
      offset += results.length;
      if (offset >= total || results.length === 0) break;
    }
    // Separação de pacote: a venda fica no dia da COMPRA (lib/domain/separacao-pacote.ts).
    return aplicarDatasHerdadas(all, await pedidosComDataHerdada(), fromISO, toISO);
  } catch {
    return null;
  }
}

/**
 * Os pedidos da separação que já herdaram a data da compra (poucos: só os de
 * pacote separado). Falha de leitura não derruba a busca ao vivo — volta vazio,
 * e o resultado fica como o ML mandou.
 */
async function pedidosComDataHerdada(): Promise<FirebaseFirestore.DocumentData[]> {
  try {
    const snap = await getAdminDb().collection("ml_orders").where("separacao_resolvida", "==", true).get();
    return snap.docs.map((d) => ({ ...d.data(), order_id: String(d.get("order_id") ?? d.id) }) as FirebaseFirestore.DocumentData).filter((d) => d.date_created_ml);
  } catch {
    return [];
  }
}

/** Frete e cupom gravados, numa leitura só (a busca ao vivo do ML não traz nenhum dos dois). */
export async function lerCustosGravados(
  db: FirebaseFirestore.Firestore,
  ids: string[],
): Promise<{ frete: Map<string, number>; cupom: Map<string, number> }> {
  const frete = new Map<string, number>();
  const cupom = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 300) {
    const refs = ids.slice(i, i + 300).filter(Boolean).map((id) => db.collection("ml_orders").doc(id));
    if (refs.length === 0) continue;
    for (const snap of await db.getAll(...refs)) {
      if (!snap.exists) continue;
      const f = snap.get("shipping_cost");
      if (typeof f === "number") frete.set(snap.id, f);
      const c = snap.get("cupom_vendedor");
      if (typeof c === "number") cupom.set(snap.id, c);
    }
  }
  return { frete, cupom };
}

/** Lê shipping_cost já sincronizado do Firestore para os pedidos informados. */
export async function readShippingCosts(
  db: FirebaseFirestore.Firestore,
  ids: string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const CHUNK = 300;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const refs = ids.slice(i, i + CHUNK).filter(Boolean).map((id) => db.collection("ml_orders").doc(id));
    if (refs.length === 0) continue;
    const snaps = await db.getAll(...refs);
    for (const snap of snaps) {
      const v = snap.get("shipping_cost");
      if (typeof v === "number") map.set(snap.id, v);
    }
  }
  return map;
}

/**
 * Custo de frete do VENDEDOR para um envio, direto do ML.
 *
 * ─── POR QUE ISTO SAIU DO SYNC ──────────────────────────────────────────
 *
 * O custo só existia depois que `syncOrdersRange` passava pelo pedido e
 * gravava. Pedido recente, ou que o sync ainda não alcançou, ficava sem — e o
 * Dashboard resolvia isso com `?? 0`, transformando "não sei" em "frete
 * grátis". A margem daquele pedido saía inflada, e nada na tela dizia que
 * aquele número era um teto.
 *
 * Com o helper aqui, quem calcula margem pode BUSCAR o que falta em vez de
 * assumir zero. Mesma leitura do sync, pra não existirem duas definições de
 * custo de frete no app.
 */
export async function fetchShippingCost(token: string, shipmentId: string): Promise<number | null> {
  if (!shipmentId) return null;
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  try {
    // `/costs` é o mais preciso: `senders` é literalmente o que VOCÊ paga.
    const rc = await fetchML(`${ML_API}/shipments/${shipmentId}/costs`, { headers, cache: "no-store" });
    if (rc.ok) {
      const jc = (await rc.json()) as { senders?: { cost?: number }[] };
      const soma = (Array.isArray(jc?.senders) ? jc.senders : []).reduce((s, x) => s + Number(x?.cost ?? 0), 0);
      if (soma > 0) return soma;
    }
  } catch { /* cai no detalhe do envio */ }

  try {
    const rs = await fetchML(`${ML_API}/shipments/${shipmentId}`, { headers, cache: "no-store" });
    if (!rs.ok) return null;
    const j = (await rs.json()) as {
      base_cost?: number;
      shipping_option?: { cost?: number; list_cost?: number };
    };
    // O vendedor paga a tarifa menos o que o comprador pagou — comprador
    // pagando uma PARTE não zera a parte do vendedor (ver custoDoVendedor).
    return custoDoVendedor(Number(j.shipping_option?.list_cost ?? 0), Number(j.base_cost ?? 0), Number(j.shipping_option?.cost ?? 0));
  } catch {
    return null;
  }
}

/**
 * Completa o custo de frete dos pedidos que o cache não tinha, consultando o
 * ML. Devolve quantos continuaram sem — esses seguem entrando como 0, e a
 * tela precisa saber pra avisar que a margem é um teto.
 *
 * `limite` existe porque isto é uma requisição por pedido: num mês inteiro
 * sem sync, buscar tudo estouraria o tempo da função. O teto prioriza os
 * pedidos de maior valor, que são os que mais distorcem a margem.
 */
export async function completarFretesFaltantes(
  token: string,
  pedidos: FirebaseFirestore.DocumentData[],
  limite = 40,
): Promise<{ buscados: number; aindaSemFrete: number }> {
  const faltando = pedidos
    .filter((o) => o.shipping_cost == null && String(o.shipping_id ?? "").trim())
    .sort((a, b) => Number(b.total_amount ?? 0) - Number(a.total_amount ?? 0));

  const alvos = faltando.slice(0, limite);
  let buscados = 0;
  // Concorrência baixa: o ML já devolveu 429 neste endpoint em outras rotas.
  const CONC = 4;
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONC, alvos.length) }, async () => {
      while (i < alvos.length) {
        const o = alvos[i++];
        const c = await fetchShippingCost(token, String(o.shipping_id ?? ""));
        if (c != null) { o.shipping_cost = c; buscados++; }
      }
    }),
  );

  const aindaSemFrete = pedidos.filter((o) => o.shipping_cost == null).length;
  return { buscados, aindaSemFrete };
}
