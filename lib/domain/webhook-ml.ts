/**
 * O que aceitar na única porta aberta do sistema.
 *
 * ─── O QUE ESTA ROTA ACEITAVA ───────────────────────────────────────────
 *
 * `/api/ml/webhook` é público por natureza: o Mercado Livre chama sem token,
 * e não há como exigir um. Mas a rota aceitava qualquer JSON com um
 * `resource` parecido com `/orders/123` e, a partir daí, buscava o pedido na
 * API do ML COM O NOSSO TOKEN e gravava no Firestore.
 *
 * Nada era conferido: nem o `topic`, nem o `user_id` (de qual vendedor é a
 * notificação), nem o `application_id` (de qual aplicação). Qualquer pessoa
 * que soubesse a URL podia disparar trabalho pago por nós — uma chamada à
 * API do ML e escritas no Firestore por requisição, sem limite — e ressuscitar
 * pedidos antigos em laço.
 *
 * ─── O QUE DÁ PRA CONFERIR DE VERDADE ───────────────────────────────────
 *
 * O Mercado Livre NÃO assina as notificações. Não existe HMAC pra validar, e
 * inventar um cabeçalho de assinatura seria teatro. O que o ML manda de fato,
 * e que dá pra conferir, é o conteúdo:
 *
 *   topic           — o assunto; só tratamos orders_v2
 *   user_id         — o vendedor; tem que ser o NOSSO
 *   application_id  — a aplicação; tem que ser a NOSSA
 *   resource        — o ponteiro, que tem que ter a forma esperada
 *
 * Isso não prova origem (quem souber os três números forja um corpo válido),
 * e é justamente por isso que a validação é barata e vem ANTES da consulta
 * cara: o objetivo aqui é recusar lixo e repetição sem pagar por eles, não
 * autenticar o remetente. A garantia real de não duplicar efeito continua
 * sendo a idempotência pelo `dedupeKey`.
 */

export type NotificacaoML = {
  resource?: unknown;
  topic?: unknown;
  user_id?: unknown;
  application_id?: unknown;
  attempts?: unknown;
  /** Tópicos com subtópico (ex.: `messages`): ["created"] ou ["read"]. */
  actions?: unknown;
};

export type RecusaWebhook =
  | "corpo_invalido"
  /** Faltou topic, user_id ou (com a aplicação configurada) application_id. */
  | "campo_ausente"
  | "topico_nao_tratado"
  | "vendedor_diferente"
  | "aplicacao_diferente"
  | "recurso_invalido"
  /** Tópico tratado, mas a ação não interessa (ex.: mensagem LIDA — só a criada vira aviso). */
  | "acao_nao_tratada";

export type VeredictoWebhook =
  /**
   * `orderId` é o id do RECURSO do tópico — o pedido em orders_v2, a pergunta
   * em questions, a mensagem em messages. O nome ficou por compatibilidade com
   * o inbox, que guarda tudo por (tópico, id).
   */
  | { ok: true; topic: string; sellerId: string; orderId: string; tentativa: number }
  | { ok: false; motivo: RecusaWebhook; topic: string };

/** O tópico das vendas — o primeiro que esta rota transformou em evento de negócio. */
export const TOPICO_TRATADO = "orders_v2";
export const TOPICO_PERGUNTAS = "questions";
export const TOPICO_MENSAGENS = "messages";

/**
 * O formato do `resource` de cada tópico tratado (página oficial de
 * Notificações do ML, conferida em 08/12/2026):
 *   orders_v2  "/orders/2000123456"
 *   questions  "/questions/5036111111"
 *   messages   "3f6da1e35ac84f70a24af7360d24c7bc"  — o id da mensagem, sem barra
 * Ancorado: "/orders/1/../../users/me" não passa. A mensagem aceita também a
 * forma com "/messages/" na frente, que o ML já usou em outros tópicos.
 */
const RECURSO_POR_TOPICO: Record<string, RegExp> = {
  [TOPICO_TRATADO]: /^\/orders\/(\d+)$/,
  [TOPICO_PERGUNTAS]: /^\/questions\/(\d+)$/,
  [TOPICO_MENSAGENS]: /^(?:\/messages\/)?([0-9a-fA-F]{16,64})$/,
};

/** Os tópicos que viram trabalho no inbox. */
export const TOPICOS_TRATADOS: readonly string[] = Object.keys(RECURSO_POR_TOPICO);

/**
 * Tópicos que o ML manda e nós descartamos de propósito. Listados pra a
 * contagem diária separar "descartado porque não tratamos" de "descartado
 * porque veio errado" — são diagnósticos diferentes.
 */
export const TOPICOS_CONHECIDOS = [
  "orders_v2", "shipments", "items", "payments", "invoices",
  "stock-locations", "price_suggestion", "messages", "claims", "questions",
];

function texto(v: unknown): string {
  return typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
}

/**
 * Decide se esta notificação entra no inbox.
 *
 * ─── S07: CAMPO AUSENTE NÃO É CAMPO CERTO ────────────────────────────────
 *
 * Cada conferência só valia quando o campo VINHA: sem `topic`, assumia
 * orders_v2; sem `user_id` ou `application_id`, não barrava. Então
 * `{ "resource": "/orders/123" }` sozinho passava por tudo, mesmo com vendedor
 * e aplicação configurados — era só omitir o que seria recusado.
 *
 * O ML manda os quatro campos em toda notificação (exemplo da página oficial
 * de Notificações: resource, user_id, topic, application_id, attempts, sent,
 * received). E `user_id` é o que ROTEIA a notificação pra conexão certa — sem
 * ele não há de quem é o pedido. Agora são obrigatórios; a recusa é contada
 * por motivo em `webhook_topicos`, então se o ML um dia mudar o formato isso
 * aparece como `campo_ausente`, não como silêncio.
 *
 * @param esperado.sellerId nosso vendedor. Vazio = não compara (o campo continua
 *   obrigatório). Na rota ele nunca é vazio: cai no SELLER_ID fixo.
 * @param esperado.appId nossa aplicação. Configurada, `application_id` passa a
 *   ser obrigatório e tem que bater.
 */
export function validarNotificacao(
  body: NotificacaoML | null | undefined,
  esperado: { sellerId?: string; appId?: string },
): VeredictoWebhook {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, motivo: "corpo_invalido", topic: "" };
  }

  const topic = texto(body.topic);
  const resource = texto(body.resource);
  const sellerRecebido = texto(body.user_id);
  const appEsperado = texto(esperado.appId);
  const appRecebido = texto(body.application_id);

  if (!topic || !sellerRecebido || (appEsperado && !appRecebido)) {
    return { ok: false, motivo: "campo_ausente", topic };
  }

  // O tópico manda. Antes a rota olhava só o formato do `resource`, então uma
  // notificação de outro assunto com um resource parecido entrava como venda.
  const formato = RECURSO_POR_TOPICO[topic];
  if (!formato) {
    return { ok: false, motivo: "topico_nao_tratado", topic };
  }

  const sellerEsperado = texto(esperado.sellerId);
  if (sellerEsperado && sellerRecebido !== sellerEsperado) {
    return { ok: false, motivo: "vendedor_diferente", topic };
  }

  if (appEsperado && appRecebido !== appEsperado) {
    return { ok: false, motivo: "aplicacao_diferente", topic };
  }

  const m = resource.match(formato);
  if (!m) return { ok: false, motivo: "recurso_invalido", topic };

  // Mensagem: só a CRIADA é aviso. "read" (alguém leu) chega aos montes e não
  // pede nada. Sem `actions` (formato antigo do tópico) vale como criada — o
  // processamento confere quem mandou e descarta a mensagem da própria loja.
  if (topic === TOPICO_MENSAGENS && Array.isArray(body.actions) && !body.actions.map(String).includes("created")) {
    return { ok: false, motivo: "acao_nao_tratada", topic };
  }

  const tentativa = Number(body.attempts);
  return {
    ok: true,
    topic,
    sellerId: sellerRecebido,
    orderId: m[1],
    tentativa: Number.isFinite(tentativa) && tentativa > 0 ? tentativa : 1,
  };
}

/** Rótulo curto pra contagem diária — sem id de pedido, sem corpo. */
export function rotuloDaRecusa(v: VeredictoWebhook): string {
  if (v.ok) return "aceito";
  const t = v.topic && TOPICOS_CONHECIDOS.includes(v.topic) ? v.topic : "outro";
  if (v.motivo === "acao_nao_tratada") return `${t}_acao_ignorada`;
  return v.motivo === "topico_nao_tratado" ? t : v.motivo;
}
