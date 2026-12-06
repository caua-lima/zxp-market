import { log } from "@/lib/log";
import "server-only";
import { registrarSkus } from "@/lib/domain/indice-sku";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getAdminDb } from "@/lib/firebase/admin";
import { estimateOrderFinance, type ProdutoCusto } from "@/lib/ml/order-finance";
import { fetchShippingCost } from "@/lib/ml/orders";
import { fatiaDoPedidoNoEnvio, type ItemDoEnvio } from "@/lib/domain/frete-pacote";

const ML_API = "https://api.mercadolibre.com";
import { getMlAccessToken } from "@/app/api/ml/token";
import { createNotificationEventIdempotent } from "@/lib/notification-events";
import { destinoDoAviso } from "@/lib/domain/destino-notificacao";
import { VALIDADE_PUSH_MARCO_MS } from "@/lib/domain/marcos-periodo";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { dependenciasReais } from "@/lib/notification-outbox";
import { decidirRajada, especDaVendaAvulsa, publicarVendaComRajada } from "@/lib/notification-rajada";
import {
  buildOrderDeepLink,
  buildSaleContent,
  classifySale,
  type NotificationEventSeverity,
  type NotificationEventType,
  type SalePushPayload,
} from "@/lib/domain/notifications";

/**
 * Notificação de venda confirmada, num lugar só.
 *
 * ─── POR QUE ISTO SAIU DE DENTRO DO WEBHOOK ─────────────────────────────
 *
 * Enquanto esta lógica morava só no handler do webhook, o push dependia
 * INTEIRAMENTE de o Mercado Livre chamar a nossa URL. Qualquer falha nesse
 * caminho — notificação não cadastrada no painel de Developers, tópico
 * `orders_v2` não assinado, URL antiga apontando pra outro deploy, retry
 * estourado, indisponibilidade momentânea — significava venda sem aviso, sem
 * nada no sistema registrando que o aviso não saiu.
 *
 * Agora o sync usa a MESMA função (ver lib/ml/sync.ts): toda vez que ele
 * encontra um pedido pago recente sem evento, o aviso sai. O webhook continua
 * sendo o caminho rápido (segundos); o sync vira a rede de segurança
 * (minutos). Um push por venda continua garantido pelo `dedupeKey`, que é
 * atômico no Firestore — os dois caminhos podem correr juntos sem duplicar.
 */

const norm = (s: string) => s.trim().toLowerCase();
const normId = (s: string) => s.trim().toUpperCase().replace(/^MLB/, "");

/**
 * Idade máxima de uma venda (medida desde a APROVAÇÃO do pagamento, ou desde a
 * criação quando o pedido não informa a aprovação) para ainda valer push de
 * "venda confirmada".
 *
 * O webhook dispara a cada mudança do pedido — inclusive de ENVIO, dias depois
 * da venda — e o sync varre o mês inteiro. Sem este teto, pedido antigo que
 * nunca gerou evento viraria "venda confirmada" agora, notificando algo que
 * já foi. 12h cobre com folga atraso e retry reais sem ressuscitar venda velha.
 */
export const IDADE_MAX_VENDA_MS = 12 * 3600 * 1000;

export function vendaRecente(dateCreated: string, agora = Date.now()): boolean {
  const t = Date.parse(dateCreated);
  if (!Number.isFinite(t)) return false; // sem data confiável, não inventa venda nova
  const idade = agora - t;
  // Data no futuro (relógio torto de um dos lados) conta como recente.
  return idade <= IDADE_MAX_VENDA_MS;
}

export type ItemPedido = { title?: string; quantity?: number; unit_price?: number; item_id?: string; sku?: string; sale_fee?: number };

/** Custo médio + imposto de cada produto, indexado por MLB e SKU. */
export async function carregarProdutos(db: FirebaseFirestore.Firestore) {
  const snap = await db.collection("estoque").get();
  const porMlb = new Map<string, ProdutoCusto>();
  const porSku = new Map<string, ProdutoCusto>();
  const skusAtuais = new Set<string>();
  for (const doc of snap.docs) {
    const d = doc.data();
    const entry: ProdutoCusto = {
      custo: Number(d.custoMedio ?? d.custo ?? 0),
      imposto: d.imposto,
      impostoFaixas: d.impostoFaixas,
      // Ver ProdutoCusto: sem as faixas, o aviso e a aba Pedidos davam
      // margens diferentes pro mesmo pedido.
      custoMedioFaixas: d.custoMedioFaixas,
    };
    const mlbs: string[] = Array.isArray(d.mlbs) && d.mlbs.length ? d.mlbs : d.mlb ? [String(d.mlb)] : [];
    for (const m of mlbs) { const n = normId(String(m)); if (n) porMlb.set(n, entry); }
    // SKU atual e os anteriores — ver lib/domain/indice-sku.ts.
    registrarSkus(porSku, d, entry, norm, skusAtuais);
  }
  return { porMlb, porSku };
}

/**
 * Meta de margem do mês atual, se configurada — mesma lógica de "meta ativa"
 * do MetasTab. Só usada como limiar de "margem em atenção".
 */
export async function metaMargemAtual(db: FirebaseFirestore.Firestore): Promise<number | null> {
  try {
    const brNow = new Date(Date.now() - 3 * 3600 * 1000);
    const mesAtual = `${brNow.getUTCFullYear()}-${String(brNow.getUTCMonth() + 1).padStart(2, "0")}`;
    const snap = await db.collection("metasHistorico").orderBy("createdAt", "desc").get();
    const doMes = snap.docs.find((d) => d.data()?.mes === mesAtual);
    const escolhido = doMes ?? snap.docs[0];
    const v = escolhido?.data()?.metaMargem;
    return typeof v === "number" ? v : null;
  } catch {
    return null;
  }
}

function tipoParaSeveridade(type: NotificationEventType): NotificationEventSeverity {
  switch (type) {
    case "sale_high_value": case "sale_paid": return "success";
    case "sale_low_margin": return "warning";
    case "sale_negative_margin": case "sale_cancelled": case "return_opened": case "return_completed": return "danger";
    default: return "info";
  }
}

/** Máximos defensivos pro payload `data` do FCM (~4KB de teto). */
const ITENS_PUSH_MAX = 15;
const ITENS_PUSH_TITULO_MAX = 80;

export function buildPayload(eventId: string, type: NotificationEventType, title: string, body: string, opts: {
  orderId: string; productName?: string; grossAmount?: number; estimatedProfit?: number; estimatedMargin?: number;
  financialState?: "estimated" | "confirmed" | "unavailable"; tag: string;
  itens?: { title: string; quantity: number }[];
  /** Destino explícito; sem ele, o destino do TIPO (N10) — nunca `order=` vazio. */
  deepLink?: string;
}): SalePushPayload {
  return {
    eventId, type, title, body, tag: opts.tag,
    orderId: opts.orderId, deepLink: opts.deepLink ?? (opts.orderId ? buildOrderDeepLink(opts.orderId) : destinoDoAviso(type)),
    productName: opts.productName,
    grossAmount: opts.grossAmount != null ? opts.grossAmount.toFixed(2) : undefined,
    estimatedProfit: opts.estimatedProfit != null ? opts.estimatedProfit.toFixed(2) : undefined,
    estimatedMargin: opts.estimatedMargin != null ? opts.estimatedMargin.toFixed(1) : undefined,
    financialState: opts.financialState,
    itensJson: opts.itens && opts.itens.length > 1
      ? JSON.stringify(opts.itens.slice(0, ITENS_PUSH_MAX).map((i) => ({ title: i.title.slice(0, ITENS_PUSH_TITULO_MAX), quantity: i.quantity })))
      : undefined,
    timestamp: new Date().toISOString(),
  };
}

export type ResultadoNotificacao =
  | { estado: "notificada"; eventId: string; enviados: number }
  | { estado: "ja_existia"; eventId: string }
  | { estado: "agrupada"; eventId: string }
  | { estado: "antiga" }
  | { estado: "nao_paga" }
  /** Pedido recriado pelo ML na separação de pacote: a compra já foi avisada. */
  | { estado: "separacao" };

export type PedidoParaNotificar = {
  orderId: string;
  status: string;
  dateCreated: string;
  /**
   * Quando o pagamento foi APROVADO (ISO), se o pedido informa. É esta data — não
   * a da criação — que diz se a venda é "nova": um pedido criado ontem e pago agora
   * é uma venda de agora (ver lib/domain/confirmacao-de-venda).
   */
  datePaid?: string;
  items: ItemPedido[];
  /** Tag "splitted_order": o ML recriou o pedido ao separar o pacote (lib/domain/separacao-pacote). */
  nasceuDeSeparacao?: boolean;
  /**
   * Envio do pedido, pra apurar o frete que o VENDEDOR paga.
   *
   * Antes chegava aqui `order.shipping_cost`, que é o que o COMPRADOR pagou
   * — zero em toda venda com frete grátis, e por isso a margem do aviso saía
   * sempre inflada. O custo real só existe em /shipments/{id}/costs, então o
   * que o pedido precisa entregar é o ID do envio, não um valor.
   */
  shippingId: string | null;
  /**
   * Frete do vendedor já apurado, quando quem chama tiver. Evita uma ida ao
   * ML por venda; `null` manda buscar.
   */
  shippingCost?: number | null;
};

/** O cupom que o webhook/sync já gravou. Sem leitura, o aviso sai sem ele. */
async function cupomGravado(db: FirebaseFirestore.Firestore, orderId: string): Promise<number> {
  try {
    return Number((await db.collection("ml_orders").doc(orderId).get()).get("cupom_vendedor") ?? 0) || 0;
  } catch {
    return 0;
  }
}

/**
 * Frete do vendedor que cabe A ESTE pedido.
 *
 * ─── POR QUE NÃO É SÓ O CUSTO DO ENVIO ──────────────────────────────────
 *
 * O frete é do ENVIO, não do pedido. Uma compra com produtos diferentes vira
 * um PACOTE: vários pedidos na API, um envio só. Cobrar o custo inteiro em
 * cada pedido conta o mesmo frete duas, quatro, cinco vezes.
 *
 * Medido na conta: o envio 47890970706 custa R$ 3,60 e atende DOIS pedidos
 * (2000018192248924 e ...926). O aviso cobrava R$ 3,60 em cada um — R$ 7,20
 * num frete de R$ 3,60 — e a margem chegava diferente da que a aba Pedidos
 * mostra, que rateia (ver lib/domain/frete-pacote.ts).
 *
 * É o MESMO erro que o Dashboard já tinha corrigido, e que ali chegou a
 * fazer um dia fechar com margem negativa quando o real era positivo.
 *
 * A regra é a mesma de lá: o custo do envio é distribuído entre as UNIDADES
 * da compra, e cada pedido leva a fatia dele.
 */
async function apurarFrete(pedido: PedidoParaNotificar): Promise<number | null> {
  if (typeof pedido.shippingCost === "number" && pedido.shippingCost > 0) return pedido.shippingCost;
  if (!pedido.shippingId) {
    // Sem envio (retirada, digital) não há frete a pagar: zero de verdade.
    return 0;
  }
  try {
    const token = await getMlAccessToken();
    if (!token) return null;
    const custoDoEnvio = await fetchShippingCost(token, pedido.shippingId);
    if (custoDoEnvio == null || custoDoEnvio <= 0) return custoDoEnvio;

    const rateio = await fatiaDoEnvio(token, pedido.shippingId, pedido.orderId);
    return custoDoEnvio * rateio;
  } catch {
    // Aviso é best-effort: falha de rede vira "não sei", e o aviso sai sem
    // margem em vez de sair com uma margem errada.
    return null;
  }
}

/**
 * Fração do envio que cabe a este pedido. A REGRA mora em
 * lib/domain/frete-pacote (fatiaDoPedidoNoEnvio), a mesma que o Dashboard
 * usa — aqui só a busca dos itens do envio.
 *
 * Falha de rede devolve 1: cobra o frete inteiro, que erra pra MENOS na
 * margem. Num aviso que serve pra alertar, esse é o lado seguro.
 */
async function fatiaDoEnvio(token: string, shippingId: string, orderId: string): Promise<number> {
  try {
    const r = await fetchML(`${ML_API}/shipments/${shippingId}/items`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!r.ok) return 1;
    return fatiaDoPedidoNoEnvio((await r.json()) as ItemDoEnvio[], orderId);
  } catch {
    return 1;
  }
}

/**
 * Cria o evento de "venda confirmada" e publica o push, se ainda não existir.
 *
 * Idempotente por construção: `dedupeKey` é `sale_paid:{orderId}` e o
 * documento é criado com `create()`, que falha se já existir. Webhook e sync
 * podem chamar ao mesmo tempo sem risco de push duplicado — é justamente essa
 * garantia que permite ter dois caminhos.
 *
 * Evento que já existia NÃO significa entregue: o mesmo caminho roda de novo, e o
 * outbox reenvia só o que ficou pendente (e nada do que já foi aceito).
 */
export async function notificarVendaConfirmada(
  pedido: PedidoParaNotificar,
  ctx?: { porMlb: Map<string, ProdutoCusto>; porSku: Map<string, ProdutoCusto>; metaMargem: number | null },
): Promise<ResultadoNotificacao> {
  if (pedido.status !== "paid") return { estado: "nao_paga" };
  if (pedido.nasceuDeSeparacao) return { estado: "separacao" };
  // A idade que conta é a da APROVAÇÃO do pagamento quando o pedido a informa: pedido criado
  // ontem e pago agora é venda de agora. Sem ela, cai na criação (o comportamento anterior).
  if (!vendaRecente(pedido.datePaid || pedido.dateCreated)) return { estado: "antiga" };

  const db = getAdminDb();
  const { porMlb, porSku } = ctx ?? await carregarProdutos(db);
  const metaMargem = ctx ? ctx.metaMargem : await metaMargemAtual(db);

  const finance = estimateOrderFinance(
    pedido.items, porMlb, porSku, await apurarFrete(pedido),
    pedido.dateCreated || new Date().toISOString(),
    metaMargem,
    await cupomGravado(db, pedido.orderId),
  );
  const { type } = classifySale(finance);
  const content = buildSaleContent({ ...finance, type, itemCount: finance.itemCount, semCadastro: finance.semCadastro, freteDesconhecido: finance.freteDesconhecido });
  const financialState: "estimated" | "unavailable" = finance.estimatedProfit == null ? "unavailable" : "estimated";

  /**
   * dedupeKey ESTÁVEL por pedido — nunca varia com a classificação (alto
   * valor / margem baixa / etc.). Se variasse, um retry que recalculasse pra
   * outro tipo criaria um SEGUNDO evento pro mesmo pedido, que é exatamente a
   * duplicidade que isto existe pra evitar.
   */
  const dedupeKey = `sale_paid:${pedido.orderId}`;
  const payload = buildPayload(dedupeKey, type, content.title, content.body, {
    orderId: pedido.orderId, productName: finance.productName, grossAmount: finance.grossAmount,
    estimatedProfit: finance.estimatedProfit ?? undefined, estimatedMargin: finance.estimatedMargin ?? undefined,
    financialState, tag: `sale-${pedido.orderId}`, itens: finance.itens,
  });

  /**
   * S09: o push avulso nasce NO MESMO LOTE do evento. Pra isso a posição na
   * rajada é decidida antes — e pode ser: ela é idempotente por eventId (a
   * janela reconhece quem já está nela, e o retry relê a decisão gravada no
   * push). Se a decisão falhar, nada foi criado e quem chamou tenta de novo (o
   * inbox do webhook, o próximo sync) — em vez de um evento sem push.
   */
  const decisao = await decidirRajada(db, { eventId: dedupeKey, type, gross: finance.grossAmount });
  const { created, eventId } = await createNotificationEventIdempotent({
    type, severity: tipoParaSeveridade(type), entityType: "order", entityId: pedido.orderId, dedupeKey,
    title: content.title, body: content.body,
    orderId: pedido.orderId, orderExternalId: pedido.orderId,
    productName: finance.productName, productCount: finance.itemCount, quantity: finance.quantityTotal,
    itens: finance.itemCount > 1 ? finance.itens : undefined,
    grossAmount: finance.grossAmount,
    estimatedProfit: finance.estimatedProfit ?? undefined,
    estimatedMargin: finance.estimatedMargin ?? undefined,
    financialState,
    deepLink: buildOrderDeepLink(pedido.orderId),
  }, undefined, { push: especDaVendaAvulsa({ eventId: dedupeKey, type, payload }, decisao) });

  // A entrega do aviso avulso e a publicação dos resumos (ver lib/notification-rajada).
  // Falha de ENTREGA nunca derruba o webhook que a disparou: o que não saiu fica no outbox e a
  // varredura tenta de novo.
  let resultado: Awaited<ReturnType<typeof publicarVendaComRajada>>;
  try {
    resultado = await publicarVendaComRajada(dependenciasReais(), {
      eventId, type, payload, gross: finance.grossAmount, decisao,
      montarResumo: montarPayloadDoResumo,
    });
  } catch (err) {
    log.error("notificacoes", { mensagem: `falha ao publicar a venda ${eventId} (${String((err as { code?: unknown })?.code ?? "erro")})` });
    return created ? { estado: "notificada", eventId, enviados: 0 } : { estado: "ja_existia", eventId };
  }

  if (resultado.aceitas > 0) return { estado: "notificada", eventId, enviados: resultado.aceitas };
  // Nada foi aceito agora: ou a rajada absorveu a venda (todos agrupam), ou já estava entregue/pendente.
  if (resultado.agrupada) return { estado: "agrupada", eventId };
  return created ? { estado: "notificada", eventId, enviados: 0 } : { estado: "ja_existia", eventId };
}

/** O payload base de um resumo de rajada. Compartilhado com a reconciliação do worker (N11). */
export function montarPayloadDoResumo(pushId: string, titulo: string, corpo: string, tag: string): SalePushPayload {
  return {
    ...buildPayload(pushId, "sale_paid", titulo, corpo, { orderId: "", tag }),
    // A rajada não é UM pedido, então não há deep link de pedido: abre a lista.
    deepLink: "/?tab=pedidos",
  };
}

// ── Marcos comemorativos ───────────────────────────────────────────

/**
 * Cria o evento de um marco e manda o push, se ainda não existir.
 *
 * A dedupe é a peça central: a `chave` do marco vira o `dedupeKey`, e o
 * Firestore garante criação única com `create()`. Sem isso, o faturamento que
 * passou dos R$ 10 mil no dia 5 geraria um aviso a cada sync — cerca de 1.900
 * até o fim do mês — e o usuário desligaria as notificações no primeiro dia.
 *
 * NUNCA agrupa na janela de resumo (registrarVendaNaJanela): marco é raro e
 * é a única notícia boa que o app manda. Perdê-la dentro de um "4 vendas nos
 * últimos 90s" seria o oposto do ponto.
 */
export type OpcoesDoMarco = {
  /**
   * false = vai SÓ pra Central, como histórico (descoberto tarde, bootstrap):
   * nenhuma comemoração de algo que não acabou de acontecer (N03).
   */
  comPush?: boolean;
  /** Desde quando o fato pode ter acontecido (a avaliação anterior), se se sabe. */
  ocorreuDepoisDe?: number | null;
  agora?: number;
};

export async function notificarMarco(
  marco: { chave: string; titulo: string; corpo: string },
  opcoes: OpcoesDoMarco = {},
): Promise<boolean> {
  const agora = opcoes.agora ?? Date.now();
  const comPush = opcoes.comPush ?? true;
  const destino = destinoDoAviso("milestone");
  const evento = {
    type: "milestone" as const,
    severity: "success" as const,
    entityType: "system" as const,
    entityId: marco.chave,
    dedupeKey: marco.chave,
    title: marco.titulo,
    body: marco.corpo,
    financialState: "confirmed" as const,
    // N10: o Dashboard, onde estão o faturamento e o ritmo da meta. Era
    // `/?tab=desempenho`, uma aba que não existe — o link caía na aba padrão.
    deepLink: destino,
    tempo: {
      ocorreuEm: null,
      ocorreuDepoisDe: opcoes.ocorreuDepoisDe ?? null,
      detectadoEm: agora,
      certeza: opcoes.ocorreuDepoisDe != null ? ("janela" as const) : ("desconhecida" as const),
      historico: !comPush,
    },
  };
  if (!comPush) {
    const { created } = await createNotificationEventIdempotent(evento);
    return created;
  }
  /**
   * Publica SEMPRE. `if (!created) return false` tratava "já existe" como "já foi
   * avisado", e um marco cujo envio falhou logo depois de criar o evento nunca
   * mais chegava. Publicar é idempotente: o que já foi aceito não é reenviado, e
   * desde o N01 o que já foi limpo também não volta. Evento e push nascem no
   * mesmo lote (S09).
   *
   * Validade curta (VALIDADE_PUSH_MARCO_MS), contada do fato: conquista que
   * chega horas depois não é comemoração.
   */
  const { created } = await criarEventoEPublicar(evento, especDoPush(
    marco.chave,
    "milestone",
    buildPayload(marco.chave, "milestone", marco.titulo, marco.corpo, {
      orderId: "",
      tag: marco.chave,
      deepLink: destino,
    }),
    false,
    { origem: "marco", validadeMs: VALIDADE_PUSH_MARCO_MS },
  ));
  return created;
}
