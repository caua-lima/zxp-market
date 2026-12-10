import "server-only";
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { gravarPedidos } from "@/lib/ml/gravar-pedido";
import { pedirReavaliacaoDeMarcos } from "@/lib/marcos-gatilho";
import { buildPayload, notificarVendaConfirmada } from "@/lib/ml/notificar-venda";
import { publicarSinalAoVivo } from "@/lib/ml/ao-vivo-tempo-real";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { instanteDaConfirmacao } from "@/lib/domain/confirmacao-de-venda";
import { estadoDoPedido, mapOrderItems } from "@/lib/domain/estado-do-pedido";
import { canceladoPorSeparacao, nasceuDeSeparacao } from "@/lib/domain/separacao-pacote";
import { herdarDatasDaSeparacao } from "@/lib/ml/separacao-datas";
import { completarCustosDoPedido } from "@/lib/ml/custos-do-pedido";
import { rodarTravaDeDevolucao } from "@/lib/ml/trava-devolucao";
import { processarNotificacaoDeMensagem, processarNotificacaoDePergunta } from "@/lib/ml/atendimento";
import { avisarSeCaiuPraHoje } from "@/lib/ml/pedido-pra-hoje";
import { TOPICO_MENSAGENS, TOPICO_PERGUNTAS } from "@/lib/domain/webhook-ml";
import { buildCancelContent, buildOrderDeepLink } from "@/lib/domain/notifications";
import {
  APAGAR,
  TOPICO_PEDIDOS,
  aoConcluir,
  aoReceber,
  aoReivindicar,
  idDoItem,
  pedidoEhDoVendedor,
  podeReivindicar,
  type Alteracao,
  type Desfecho,
  type ItemInbox,
} from "@/lib/domain/webhook-inbox";

const ML_API = "https://api.mercadolibre.com";
export const COLECAO_INBOX = "ml_webhook_inbox";

const inbox = () => getAdminDb().collection(COLECAO_INBOX);

/** `APAGAR` (domínio, sem Firestore) vira `FieldValue.delete()`. */
function paraFirestore(a: Alteracao): Record<string, unknown> {
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v === APAGAR ? FieldValue.delete() : v]));
}

/**
 * Trilha de cada notificação processada — o que decidimos e o erro resumido,
 * nunca token nem corpo. Consultável em /api/ml/diagnostico-push.
 */
async function registrarChamada(dados: Record<string, unknown>) {
  try {
    await getAdminDb().collection("webhook_log").add({ ...dados, at: new Date().toISOString(), ts: Date.now() });
  } catch { /* log nunca pode derrubar o processamento */ }
}

/**
 * Grava a notificação no inbox. É a ÚNICA coisa que a rota faz antes de
 * responder — uma transação, uma leitura e uma escrita, dentro dos 500 ms que
 * o ML dá. Se ela falhar, a rota responde erro e o ML retenta: sem registro
 * durável não se confirma recebimento.
 */
export async function receberNotificacao(nova: { topic: string; orderId: string; sellerId: string }, agora = Date.now()) {
  const db = getAdminDb();
  const ref = inbox().doc(idDoItem(nova.topic, nova.orderId));
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const atual = snap.exists ? (snap.data() as ItemInbox) : undefined;
    tx.set(ref, paraFirestore(aoReceber(atual, nova, agora)), { merge: true });
  });
}

export type ResultadoItem =
  | { id: string; estado: "nao_elegivel" }
  | { id: string; estado: "perdeu_concessao"; desfecho: Desfecho }
  | { id: string; estado: "concluido"; desfecho: Desfecho };

/** Processa UM item: assume a concessão, trabalha fora da transação, conclui. */
export async function processarItem(
  id: string,
  processar: (orderId: string, sellerId: string, topic: string) => Promise<Desfecho> = processarPorTopico,
): Promise<ResultadoItem> {
  const db = getAdminDb();
  const ref = inbox().doc(id);
  const dono = randomUUID();

  const item = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const atual = snap.exists ? (snap.data() as ItemInbox) : undefined;
    if (!atual || !podeReivindicar(atual, Date.now())) return null;
    tx.update(ref, paraFirestore(aoReivindicar(atual, dono, Date.now())));
    return atual;
  });
  if (!item) return { id, estado: "nao_elegivel" };

  // Fora da transação: o Firestore reexecuta o callback em contenção, e aqui
  // dentro há chamada ao ML e push.
  let desfecho: Desfecho;
  try {
    desfecho = await processar(item.orderId, item.sellerId, item.topic);
  } catch (err) {
    desfecho = { tipo: "falha", erro: err instanceof Error ? err.message : String(err) };
    // Erro TEM que virar registro: sem isso, "o ML chamou e nós quebramos"
    // era indistinguível de "o ML nunca chamou".
    await registrarChamada({ orderId: item.orderId, topic: item.topic, ok: false, erro: desfecho.erro.slice(0, 300) });
  }

  const concluiu = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const alteracao = aoConcluir(snap.exists ? (snap.data() as ItemInbox) : undefined, dono, desfecho, Date.now());
    if (!alteracao) return false;
    tx.update(ref, paraFirestore(alteracao));
    return true;
  });
  return concluiu ? { id, estado: "concluido", desfecho } : { id, estado: "perdeu_concessao", desfecho };
}

/**
 * O trabalho de cada tópico. O inbox é o mesmo — fila, concessão, retentativa,
 * varredura do worker —, só muda o que se faz com o id: pedido vira venda,
 * pergunta e mensagem viram aviso de atendimento (lib/ml/atendimento.ts).
 * Tópico desconhecido nem entra (a rota valida antes), mas se entrar é descarte.
 */
export async function processarPorTopico(id: string, sellerId: string, topic: string): Promise<Desfecho> {
  if (topic === TOPICO_PEDIDOS) return processarNotificacaoDePedido(id, sellerId);
  if (topic === TOPICO_PERGUNTAS) return processarNotificacaoDePergunta(id, sellerId);
  if (topic === TOPICO_MENSAGENS) return processarNotificacaoDeMensagem(id, sellerId);
  return { tipo: "descartado", resultado: "topico_desconhecido" };
}

/**
 * Varre o que está elegível: pendente vencido e concessão de processo morto.
 *
 * Roda de carona depois de cada webhook e no cron diário — o plano gratuito da
 * Vercel não tem worker frequente (S09 trata disso). Mais antigos primeiro, com
 * teto de itens e de tempo pra caber na função de quem chamou.
 */
export async function varrerInbox(opcoes: { limite?: number; orcamentoMs?: number } = {}) {
  const limite = opcoes.limite ?? 50;
  const prazo = Date.now() + (opcoes.orcamentoMs ?? 15_000);
  const snap = await inbox().where("elegivelEm", "<=", Date.now()).orderBy("elegivelEm").limit(limite).get();

  const resumo = { elegiveis: snap.size, feitos: 0, descartados: 0, falhas: 0, parouPorTempo: false };
  for (const doc of snap.docs) {
    if (Date.now() >= prazo) { resumo.parouPorTempo = true; break; }
    const r = await processarItem(doc.id).catch(() => null);
    if (!r || r.estado === "nao_elegivel") continue;
    if (r.desfecho.tipo === "feito") resumo.feitos++;
    else if (r.desfecho.tipo === "descartado") resumo.descartados++;
    else resumo.falhas++;
  }
  return resumo;
}

/**
 * Apaga itens concluídos há mais de `diasRetencao` — um por pedido, pra sempre,
 * seria a mesma coleção sem teto que o `webhook_log` já foi.
 *
 * Só `feito` e `descartado`: a fila de falhas (`falhou`) fica, é o que alguém
 * precisa ver. E cada delete leva a precondição da leitura: se uma notificação
 * nova reviveu o item entre a consulta e o delete, o delete falha e ele fica.
 */
export async function podarInbox(opcoes: { diasRetencao?: number; limite?: number } = {}) {
  const corte = Date.now() - (opcoes.diasRetencao ?? 30) * 86_400_000;
  const snap = await inbox().where("concluidoEm", "<", corte).limit(opcoes.limite ?? 300).get();
  let apagados = 0;
  await Promise.all(snap.docs.map(async (d) => {
    const estado = d.get("estado");
    if (estado !== "feito" && estado !== "descartado") return;
    try {
      await d.ref.delete({ lastUpdateTime: d.updateTime });
      apagados++;
    } catch { /* mudou depois da leitura: fica pra próxima */ }
  }));
  return { apagados };
}

/**
 * O trabalho que a rota fazia ANTES de responder: busca o estado atual do
 * pedido, confere que é nosso, grava (com a guarda de versão do S12) e produz
 * os avisos. Lança = falha que vale retentar; devolve `descartado` = nada a
 * fazer, de forma definitiva.
 */
export async function processarNotificacaoDePedido(orderId: string, sellerId: string): Promise<Desfecho> {
  const token = await getValidMlAccessToken();
  const res = await fetchML(`${ML_API}/orders/${orderId}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (res.status === 404) {
    // Pedido de teste/sandbox do próprio ML: não existe pra nós, e retentar não muda isso.
    await registrarChamada({ orderId, topic: "orders_v2", ok: true, resultado: "nao_encontrado" });
    return { tipo: "descartado", resultado: "nao_encontrado" };
  }
  if (!res.ok) throw new Error(`ML orders ${res.status}`);

  const order = (await res.json()) as Record<string, unknown>;
  if (!pedidoEhDoVendedor(order, sellerId)) {
    await registrarChamada({ orderId, topic: "orders_v2", ok: true, resultado: "nao_e_do_vendedor" });
    return { tipo: "descartado", resultado: "nao_e_do_vendedor" };
  }

  const status = String(order.status ?? "");
  const items = mapOrderItems(order);
  const primeiro = items[0]?.title || "Pedido";
  const db = getAdminDb();

  // Mantém o dashboard atualizado mesmo em chamadas que não geram evento
  // (troca de status de envio, etc.) — sincronização completa (frete,
  // repasse) continua vindo do cron/sync manual, isto aqui é só o essencial.
  // O mesmo estado que o sync grava, e só se este retrato não for mais velho
  // que o gravado (S12).
  const estado = estadoDoPedido(order);
  const [gravacao] = await gravarPedidos(db, [{ orderId, estado }]);
  const antes = gravacao.antes;
  // N02: o faturamento pode ter mudado — anota pro worker avaliar os marcos,
  // sem calcular nada aqui (o ACK do webhook não espera soma do mês).
  if (gravacao.gravouEstado) await pedirReavaliacaoDeMarcos();
  /**
   * Separação de pacote: o pedido novo herda a data da compra
   * (lib/ml/separacao-datas.ts). Roda tanto no pedido novo quanto no
   * cancelamento do original — qualquer um dos dois pode chegar primeiro.
   */
  if (nasceuDeSeparacao(order) || canceladoPorSeparacao(order)) {
    await herdarDatasDaSeparacao(db).catch((e) => console.error("herdarDatasDaSeparacao", e));
  }

  /**
   * ── Tempo real ──
   * O sinal sai ANTES do aviso da venda (que lê estoque, custo e frete): a
   * barra de quem está com o app aberto soma na hora. Só quando o retrato
   * gravado é o novo — um retrato
   * velho não muda o que a barra mostra. Melhor-esforço: nada aqui derruba o
   * processamento (ver lib/ml/ao-vivo-tempo-real.ts).
   */
  const sinal = gravacao.gravouEstado
    ? await publicarSinalAoVivo(db, estado, antes).catch((err) => {
        void registrarChamada({ orderId, topic: "orders_v2", ok: false, erro: `ao_vivo: ${String(err instanceof Error ? err.message : err).slice(0, 200)}` });
        return null;
      })
    : null;
  /**
   * "Já era paga ANTES de nós existirmos como registro" — só serve pro
   * cancelamento, que precisa saber se a venda chegou a valer. Para a venda
   * em si NÃO se usa este sinal: ver vendaRecente() em lib/ml/notificar-venda.
   */
  const jaConheciaComoPago = antes?.status === "paid";

  // Frete do vendedor e cupom não vêm no pedido: busca já, antes do aviso e da
  // tela (lib/ml/custos-do-pedido.ts). Falha aqui fica pra sincronização.
  if (status === "paid") {
    await completarCustosDoPedido(token, orderId, order).catch((e) => console.error("custos-do-pedido", e));
  }

  // ── Venda confirmada ─────────────────────────────────────────
  // Toda a regra (idade, classificacao, dedupe, agrupamento, push) vive em
  // lib/ml/notificar-venda.ts — a MESMA que o sync usa como rede de segurança.
  const resultadoVenda = await notificarVendaConfirmada({
    orderId,
    status,
    dateCreated: String(order.date_created ?? ""),
    // A aprovação do pagamento, não a criação, é o que diz se a venda é nova.
    datePaid: instanteDaConfirmacao(order),
    items,
    // O ID do envio, não o valor: `order.shipping_cost` é o que o comprador
    // pagou (zero em frete grátis), e usá-lo inflava a margem do aviso.
    shippingId: String((order.shipping as Record<string, unknown>)?.id ?? "").trim() || null,
    // Pedido recriado na separação de pacote: a compra já foi avisada.
    nasceuDeSeparacao: nasceuDeSeparacao(order),
  });

  /**
   * ── Pedido que caiu pra hoje depois das etiquetas ──
   * Agência, pago depois das 8h, despacho HOJE (lib/domain/pedido-pra-hoje).
   * Melhor-esforço: o sync tenta de novo, e o aviso é um só por pedido.
   */
  if (status === "paid" && !nasceuDeSeparacao(order)) {
    await avisarSeCaiuPraHoje({
      orderId,
      status,
      pagoEm: instanteDaConfirmacao(order),
      shippingId: String((order.shipping as Record<string, unknown>)?.id ?? "").trim() || null,
      itens: items,
    }).catch((e) => console.error("pedido-pra-hoje", e));
  }

  /**
   * ── Cancelamento ──
   * Só avisa se a venda chegou a ser ANUNCIADA como venda. A pergunta certa
   * é "existe evento sale_paid deste pedido?", não "o doc do pedido estava
   * com status paid?": o sync pode ter gravado "cancelled" antes, e aí o
   * cancelamento de uma venda que o usuário JÁ tinha visto passava batido.
   * `jaConheciaComoPago` fica como atalho — se o doc ainda diz "paid", não
   * precisa nem ler notification_events.
   */
  // Pacote separado na agência: o ML cancela o original e recria — não é
  // cancelamento de comprador, e avisar "venda cancelada" seria alarme falso.
  const separacao = canceladoPorSeparacao(order);
  const anunciamosAVenda = status !== "cancelled" || separacao
    ? false
    : jaConheciaComoPago ||
      (await db.collection("notification_events").doc(`sale_paid:${orderId}`).get()).exists;
  if (status === "cancelled" && anunciamosAVenda) {
    const dedupeKey = `sale_cancelled:${orderId}`;
    const valorImpacto = Number(order.total_amount ?? antes?.total_amount ?? 0);
    const content = buildCancelContent(primeiro, items.length, valorImpacto);
    /**
     * Publica SEMPRE, também quando o evento já existia: um cancelamento cujo
     * envio falhou logo depois de criar o evento precisa de nova chance.
     * Publicar é idempotente — o que já foi aceito não é reenviado. Evento e
     * push nascem no mesmo lote (S09): a falha de entrega é engolida lá dentro,
     * mas o push já está no outbox e a varredura o completa.
     */
    const payload = buildPayload(dedupeKey, "sale_cancelled", content.title, content.body, {
      orderId, productName: primeiro, grossAmount: valorImpacto, financialState: "estimated", tag: `sale-${orderId}`,
    });
    await criarEventoEPublicar({
      type: "sale_cancelled", severity: "warning", entityType: "order", entityId: orderId, dedupeKey,
      title: content.title, body: content.body,
      orderId, orderExternalId: orderId,
      productName: primeiro, productCount: items.length,
      grossAmount: valorImpacto, financialState: "estimated",
      deepLink: buildOrderDeepLink(orderId),
    }, especDoPush(dedupeKey, "sale_cancelled", payload, false, { origem: "webhook:cancelamento" }));
  }

  /**
   * Trava de devolução (lib/ml/trava-devolucao.ts): cada aviso de pedido é a
   * hora de reler os anúncios. Cancelamento roda na hora; o resto respeita o
   * intervalo de 1 minuto. Nunca derruba o processamento do aviso.
   */
  await rodarTravaDeDevolucao({ respeitarIntervalo: status !== "cancelled" })
    .catch((e) => console.error("trava-devolucao", e));

  await registrarChamada({
    orderId, topic: "orders_v2", status,
    ...(sinal ? { aoVivo: sinal.valida ? "venda" : "cancelada" } : {}),
    resultado: resultadoVenda.estado,
    enviados: "enviados" in resultadoVenda ? resultadoVenda.enviados : null,
    estadoGravado: gravacao.gravouEstado,
    ok: true,
  });
  return { tipo: "feito", resultado: resultadoVenda.estado };
}
