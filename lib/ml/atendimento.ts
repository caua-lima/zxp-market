import "server-only";
import { anuncioDaLinha, caminhoDeItens } from "@/lib/ml/itens-em-lote";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { caminhoDoTime } from "@/lib/empresas";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { destinoDoAviso } from "@/lib/domain/destino-notificacao";
import { podeCapacidade } from "@/lib/domain/capacidades";
import { papelDe, type PermissionTab } from "@/lib/domain/types";
import type { SalePushPayload } from "@/lib/domain/notifications";
import type { Desfecho } from "@/lib/domain/webhook-inbox";
import {
  LIMITE_RESPOSTA_PERGUNTA,
  assinarResposta,
  aguardandoResposta,
  audienciaDoAtendimento,
  chaveDaTrava,
  conteudoDoAvisoDeMensagem,
  conteudoDoAvisoDePergunta,
  conversaAceitaResposta,
  decidirTrava,
  dedupeDaMensagem,
  dedupeDaPergunta,
  destinatarioDaResposta,
  ehDaLoja,
  explicarErroDoML,
  lerComprador,
  lerConversa,
  lerMensagem,
  lerPergunta,
  naoRespondidas,
  perguntaAberta,
  rotaDeEnvio,
  trecho,
  validarTextoDaResposta,
  type Comprador,
  type Conversa,
  type ErroDoAtendimento,
  type Mensagem,
  type Pergunta,
  type TravaDeEnvio,
} from "@/lib/domain/atendimento";

/**
 * Atendimento — o lado que fala com o ML e com o Firestore.
 *
 * As regras (o que é pergunta aberta, quem responde, pra onde vai a resposta,
 * como travar o envio) estão em lib/domain/atendimento.ts, puras e testadas.
 * Aqui só há a chamada, a gravação e a ordem entre elas.
 *
 * ─── O QUE ESTE MÓDULO ESCREVE NO MERCADO LIVRE ─────────────────────────
 *
 * Só duas coisas, e só quando uma PESSOA com `atender_clientes` aperta
 * "Enviar" na aba Atendimento: POST /answers e o POST da mensagem pós-venda.
 * Webhook, varredura, lista e detalhe só LEEM — e a leitura da conversa vai
 * sempre com `mark_as_read=false`, pra abrir no app não marcar nada como lido
 * no ML (a doc avisa que o GET sem isso marca).
 */

const ML_API = "https://api.mercadolibre.com";
/** Trava de cada envio (ver decidirTrava): uma por pergunta, ou por (conversa, rascunho). */
export const COLECAO_TRAVAS = "atendimento_envios";
/** Índice mínimo das conversas que esperam resposta: só ids e datas, nunca o texto. */
export const COLECAO_CONVERSAS = "atendimento_conversas";

type RespostaML = { status: number; corpo: unknown; texto: string };

/**
 * Uma chamada ao ML com o token da loja. Escrita = UMA tentativa: repetir um
 * POST cujo resultado não se sabe (timeout) poderia mandar a resposta duas
 * vezes ao comprador.
 */
async function ml(caminho: string, init: { method?: "GET" | "POST"; body?: unknown } = {}): Promise<RespostaML> {
  const token = await getValidMlAccessToken();
  const metodo = init.method ?? "GET";
  const res = await fetchML(`${ML_API}${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  }, metodo === "GET" ? { maxTentativas: 2 } : { maxTentativas: 1 });
  const texto = await res.text().catch(() => "");
  let corpo: unknown = null;
  try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = null; }
  return { status: res.status, corpo, texto: texto.slice(0, 2000) };
}

export class FalhaDoAtendimento extends Error {
  constructor(public readonly erro: ErroDoAtendimento & { detalhe?: unknown }) {
    super(erro.mensagem);
    this.name = "FalhaDoAtendimento";
  }
}

function falhar(r: RespostaML): never {
  throw new FalhaDoAtendimento(explicarErroDoML(r.status, r.texto));
}

// ── anúncios e pedidos, pra dar nome ao que se responde ─────────────────

export type ResumoDoAnuncio = { id: string; titulo: string; miniatura: string | null; link: string | null };

/** Título e miniatura dos anúncios, 20 por chamada (multiget). Falha vira "sem título" — não derruba a lista. */
export async function resumirAnuncios(ids: string[]): Promise<Map<string, ResumoDoAnuncio>> {
  const unicos = [...new Set(ids.filter((i) => /^[A-Z]{3}\d{1,15}$/.test(i)))];
  const mapa = new Map<string, ResumoDoAnuncio>();
  for (let i = 0; i < unicos.length; i += 20) {
    const lote = unicos.slice(i, i + 20);
    const r = await ml(caminhoDeItens(lote, "id,title,thumbnail,permalink")).catch(() => null);
    if (!r || r.status !== 200 || !Array.isArray(r.corpo)) continue;
    for (const x of r.corpo as { code?: number; body?: Record<string, unknown> }[]) {
      const b = x?.body;
      const id = String(b?.id ?? "");
      if (!anuncioDaLinha(x) || !id) continue;
      mapa.set(id, {
        id,
        titulo: String(b?.title ?? id),
        miniatura: typeof b?.thumbnail === "string" ? String(b.thumbnail).replace(/^http:/, "https:") : null,
        link: typeof b?.permalink === "string" ? String(b.permalink) : null,
      });
    }
  }
  return mapa;
}

export type ResumoDoPedido = { pedidos: string[]; produtos: string[]; status: string | null; criadoEm: string | null };

/**
 * O pedido por trás da conversa, lido do que o sync JÁ gravou (`ml_orders`) —
 * nenhuma chamada ao ML. A conversa é por pack; venda sem pack usa o próprio
 * pedido como id (é o que a doc manda fazer).
 */
export async function resumirPedidoDaConversa(packId: string): Promise<ResumoDoPedido> {
  const db = getAdminDb();
  const col = db.collection("ml_orders");
  const [porPack, direto] = await Promise.all([
    col.where("pack_id", "==", packId).limit(5).get().catch(() => null),
    col.doc(packId).get().catch(() => null),
  ]);
  const docs = [...(porPack?.docs ?? []).map((d) => d.data()), ...(direto?.exists ? [direto.data() ?? {}] : [])];
  const pedidos = [...new Set(docs.map((d) => String(d.order_id ?? "")).filter(Boolean))];
  const produtos = [...new Set(docs.flatMap((d) => (Array.isArray(d.items) ? d.items : []).map((it: Record<string, unknown>) => String(it?.title ?? "")).filter(Boolean)))];
  const primeiro = docs[0];
  return { pedidos, produtos, status: primeiro ? String(primeiro.status ?? "") || null : null, criadoEm: primeiro ? String(primeiro.date_created ?? "") || null : null };
}

/**
 * O comprador, pra chamar pelo nome. Leitura no ML e nada gravado: o nome é
 * dado pessoal e só aparece na tela de quem atende. Falha vira `null` — a
 * resposta nunca depende disso.
 */
async function compradorDoUsuario(userId: string): Promise<Comprador | null> {
  if (!/^\d{1,20}$/.test(userId)) return null;
  const r = await ml(`/users/${userId}`).catch(() => null);
  return r?.status === 200 ? lerComprador(r.corpo) : null;
}

/** Do pedido (o ML dá o primeiro nome ao vendedor). Venda sem pack: o id da conversa é o do pedido. */
async function compradorDoPedido(orderId: string): Promise<Comprador | null> {
  if (!/^\d{1,24}$/.test(orderId)) return null;
  const r = await ml(`/orders/${orderId}`).catch(() => null);
  return r?.status === 200 ? lerComprador((r.corpo as { buyer?: unknown } | null)?.buyer) : null;
}

// ── quem atende ─────────────────────────────────────────────────────────

/** Os e-mails que recebem o aviso: quem tem `atender_clientes` AGORA. */
export async function quemAtende(): Promise<string[]> {
  const snap = await getAdminDb().collection(caminhoDoTime()).get();
  return audienciaDoAtendimento(snap.docs.map((d) => {
    const x = d.data() ?? {};
    const permissoes: PermissionTab[] = Array.isArray(x.permissoesEdicao) ? (x.permissoesEdicao as PermissionTab[]) : [];
    return [String(x.email ?? d.id), { pode: podeCapacidade(papelDe(x.role), permissoes, "atender_clientes") }] as [string, { pode: boolean }];
  }));
}

// ── webhook: pergunta e mensagem novas viram aviso ──────────────────────

async function publicarAviso(p: {
  tipo: "question_new" | "message_new";
  dedupeKey: string;
  title: string;
  body: string;
  entityType: "question" | "conversation";
  entityId: string;
  ref: { questionId?: string; packId?: string };
  produto: string;
  ocorreuEm: number | null;
  audiencia: string[];
}) {
  const deepLink = destinoDoAviso(p.tipo, p.ref);
  const payload: SalePushPayload = {
    eventId: p.dedupeKey, type: p.tipo, title: p.title, body: p.body,
    // Uma notificação por pergunta/conversa no aparelho: a segunda mensagem da
    // mesma conversa SUBSTITUI a primeira em vez de empilhar.
    tag: p.tipo === "question_new" ? `pergunta-${p.ref.questionId}` : `conversa-${p.ref.packId}`,
    deepLink, productName: p.produto || undefined, timestamp: new Date().toISOString(),
  };
  return criarEventoEPublicar({
    type: p.tipo, severity: "info", entityType: p.entityType, entityId: p.entityId,
    dedupeKey: p.dedupeKey, title: p.title, body: p.body,
    ...p.ref,
    productName: p.produto || undefined,
    deepLink,
    financialState: "unavailable",
    tempo: { ocorreuEm: p.ocorreuEm, detectadoEm: Date.now(), certeza: p.ocorreuEm ? "exata" : "desconhecida" },
  }, especDoPush(p.dedupeKey, p.tipo, payload, false, {
    audiencia: p.audiencia, origem: p.tipo === "question_new" ? "webhook:pergunta" : "webhook:mensagem", atualizaEvento: false,
  }), { audiencia: p.audiencia });
}

/**
 * Tópico `questions`. O ML notifica a pergunta nova E a resposta (inclusive a
 * nossa): a pergunta é relida e só a que ainda está aberta vira aviso. Uma
 * pergunta, um aviso (`question_new:{id}`): retry do ML e varredura não repetem.
 */
export async function processarNotificacaoDePergunta(questionId: string, sellerId: string): Promise<Desfecho> {
  const r = await ml(`/questions/${questionId}?api_version=4`);
  if (r.status === 404) return { tipo: "descartado", resultado: "pergunta_nao_encontrada" };
  if (r.status !== 200) {
    // Sem a permissão funcional, retentar não muda nada: fica registrado como descarte com o motivo.
    if (explicarErroDoML(r.status, r.texto).codigo === "sem_permissao_ml") return { tipo: "descartado", resultado: "sem_permissao_ml" };
    throw new Error(`ML questions ${r.status}`);
  }
  const pergunta = lerPergunta(r.corpo);
  if (!pergunta) return { tipo: "descartado", resultado: "pergunta_ilegivel" };
  // A pergunta tem que ser feita NUM anúncio nosso — a notificação não prova nada.
  if (pergunta.vendedorId !== String(sellerId)) return { tipo: "descartado", resultado: "nao_e_do_vendedor" };
  if (!perguntaAberta(pergunta)) return { tipo: "descartado", resultado: `pergunta_${pergunta.status.toLowerCase() || "sem_status"}` };

  const audiencia = await quemAtende();
  // Sem ninguém que atenda, o evento cairia na Central do time inteiro — e o
  // texto do comprador não é do time inteiro.
  if (audiencia.length === 0) return { tipo: "descartado", resultado: "sem_quem_atenda" };
  const anuncio = (await resumirAnuncios([pergunta.itemId]).catch(() => new Map<string, ResumoDoAnuncio>())).get(pergunta.itemId);
  const produto = anuncio?.titulo ?? "";
  const conteudo = conteudoDoAvisoDePergunta(produto, pergunta.texto);
  const r2 = await publicarAviso({
    tipo: "question_new", dedupeKey: dedupeDaPergunta(pergunta.id), ...conteudo,
    entityType: "question", entityId: pergunta.id, ref: { questionId: pergunta.id }, produto,
    ocorreuEm: pergunta.criadaEm, audiencia,
  });
  return { tipo: "feito", resultado: r2.created ? "pergunta_avisada" : "pergunta_ja_avisada" };
}

/** Grava o estado da conversa no índice — só se esta mensagem não for mais velha que a última vista. */
async function anotarConversa(packId: string, m: Pick<Mensagem, "id" | "criadaEm">, aguardando: boolean): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(COLECAO_CONVERSAS).doc(packId);
  await db.runTransaction(async (tx) => {
    const atual = await tx.get(ref);
    const ultima = Number(atual.data()?.ultimaMensagemEm ?? 0);
    if (m.criadaEm != null && ultima > m.criadaEm) return;
    tx.set(ref, {
      packId, aguardando, ultimaMensagemId: m.id, ultimaMensagemEm: m.criadaEm ?? Date.now(), atualizadoEm: Date.now(),
    }, { merge: true });
  });
}

/**
 * Tópico `messages` (ação `created`). A mensagem é relida pelo id; a da própria
 * loja (resposta dada aqui ou no app do ML) só fecha a conversa no índice. A do
 * comprador abre a conversa e vira aviso — um por mensagem (`message_new:{id}`),
 * com a mesma `tag` por conversa, então o aparelho mostra a mais nova.
 */
export async function processarNotificacaoDeMensagem(messageId: string, sellerId: string): Promise<Desfecho> {
  const r = await ml(`/messages/${messageId}?tag=post_sale`);
  if (r.status === 404 || r.status === 400) return { tipo: "descartado", resultado: "mensagem_nao_encontrada" };
  if (r.status !== 200) {
    if (explicarErroDoML(r.status, r.texto).codigo === "sem_permissao_ml") return { tipo: "descartado", resultado: "sem_permissao_ml" };
    throw new Error(`ML messages ${r.status}`);
  }
  const msg = lerMensagem(r.corpo);
  if (!msg || !msg.packId) return { tipo: "descartado", resultado: "mensagem_ilegivel" };

  if (ehDaLoja(msg, sellerId)) {
    await anotarConversa(msg.packId, msg, false);
    return { tipo: "descartado", resultado: "mensagem_da_loja" };
  }
  // A conversa precisa ser NOSSA: a mensagem é pra loja, ou o pack é de um pedido nosso.
  const resumo = await resumirPedidoDaConversa(msg.packId);
  if (msg.para !== String(sellerId) && resumo.pedidos.length === 0) return { tipo: "descartado", resultado: "nao_e_do_vendedor" };
  // Moderada/recusada não aparece pra loja no ML: não é algo a responder.
  if (msg.status && msg.status !== "available" && msg.status !== "pending_review") {
    return { tipo: "descartado", resultado: `mensagem_${msg.status}` };
  }
  await anotarConversa(msg.packId, msg, true);

  const audiencia = await quemAtende();
  if (audiencia.length === 0) return { tipo: "descartado", resultado: "sem_quem_atenda" };
  const produto = resumo.produtos.length > 1 ? `${resumo.produtos[0]} e outros ${resumo.produtos.length - 1}` : (resumo.produtos[0] ?? "");
  const conteudo = conteudoDoAvisoDeMensagem(produto, msg.texto);
  const r2 = await publicarAviso({
    tipo: "message_new", dedupeKey: dedupeDaMensagem(msg.id), ...conteudo,
    entityType: "conversation", entityId: msg.packId, ref: { packId: msg.packId }, produto,
    ocorreuEm: msg.criadaEm, audiencia,
  });
  return { tipo: "feito", resultado: r2.created ? "mensagem_avisada" : "mensagem_ja_avisada" };
}

// ── leitura pra tela ────────────────────────────────────────────────────

export type PerguntaNaTela = Pergunta & { anuncio: ResumoDoAnuncio | null; comprador?: Comprador | null };

/** As perguntas sem resposta, mais novas primeiro. */
export async function listarPerguntasAbertas(sellerId: string): Promise<PerguntaNaTela[]> {
  const r = await ml(`/questions/search?seller_id=${encodeURIComponent(sellerId)}&status=UNANSWERED&api_version=4&sort_fields=date_created&sort_types=DESC&limit=50`);
  if (r.status !== 200) falhar(r);
  const lista = (Array.isArray((r.corpo as { questions?: unknown[] })?.questions) ? (r.corpo as { questions: unknown[] }).questions : [])
    .map(lerPergunta).filter((p): p is Pergunta => p !== null && perguntaAberta(p));
  const anuncios = await resumirAnuncios(lista.map((p) => p.itemId));
  return lista.map((p) => ({ ...p, anuncio: anuncios.get(p.itemId) ?? null }));
}

/** Uma pergunta, em qualquer estado — o link da notificação abre mesmo depois de respondida. */
export async function lerPerguntaDaLoja(questionId: string, sellerId: string): Promise<PerguntaNaTela | null> {
  const r = await ml(`/questions/${questionId}?api_version=4`);
  if (r.status === 404) return null;
  if (r.status !== 200) falhar(r);
  const p = lerPergunta(r.corpo);
  if (!p || p.vendedorId !== String(sellerId)) return null;
  const [anuncios, comprador] = await Promise.all([resumirAnuncios([p.itemId]), compradorDoUsuario(p.compradorId)]);
  return { ...p, anuncio: anuncios.get(p.itemId) ?? null, comprador };
}

export type ConversaNaTela = {
  packId: string;
  aguardando: boolean;
  naoRespondidas: number;
  status: string;
  substatus: string | null;
  limite: number;
  podeResponder: boolean;
  ultima: Mensagem | null;
  pedido: ResumoDoPedido;
};

export type ConversaCompleta = ConversaNaTela & { mensagens: (Mensagem & { daLoja: boolean })[]; comprador: Comprador | null };

async function lerConversaDoML(packId: string, sellerId: string): Promise<Conversa> {
  // mark_as_read=false: abrir no app NÃO marca como lido no ML.
  const r = await ml(`/messages/packs/${encodeURIComponent(packId)}/sellers/${encodeURIComponent(sellerId)}?tag=post_sale&mark_as_read=false&limit=50`);
  if (r.status !== 200) falhar(r);
  return lerConversa(r.corpo);
}

function paraTela(packId: string, c: Conversa, sellerId: string, pedido: ResumoDoPedido): ConversaNaTela {
  return {
    packId,
    aguardando: aguardandoResposta(c.mensagens, sellerId),
    naoRespondidas: naoRespondidas(c.mensagens, sellerId),
    status: c.status,
    substatus: c.substatus,
    limite: c.limite,
    podeResponder: conversaAceitaResposta(c) && destinatarioDaResposta(c, sellerId) !== null,
    ultima: c.mensagens[c.mensagens.length - 1] ?? null,
    pedido,
  };
}

export async function lerConversaDaLoja(packId: string, sellerId: string): Promise<ConversaCompleta> {
  const [c, pedido] = await Promise.all([lerConversaDoML(packId, sellerId), resumirPedidoDaConversa(packId)]);
  const tela = paraTela(packId, c, sellerId, pedido);
  const [comprador] = await Promise.all([
    compradorDoPedido(pedido.pedidos[0] ?? packId),
    tela.ultima ? anotarConversa(packId, tela.ultima, tela.aguardando).catch(() => {}) : null,
  ]);
  return { ...tela, mensagens: c.mensagens.map((m) => ({ ...m, daLoja: ehDaLoja(m, sellerId) })), comprador };
}

/** "/packs/123/sellers/456" → "123". */
function packDoRecurso(recurso: unknown): string | null {
  return String(recurso ?? "").match(/\/packs\/(\d{1,24})\//)?.[1] ?? null;
}

/**
 * "Mensagens não respondidas" — o filtro da tela de pós-venda do ML.
 *
 * Duas fontes, porque nenhuma basta: o índice do webhook (conversa cuja última
 * mensagem foi do comprador — inclusive as que alguém já LEU no app do ML) e o
 * `/messages/unread` do ML (a redundância que a doc recomenda, caso uma
 * notificação tenha se perdido). Cada conversa candidata é relida e só fica a
 * que de fato termina numa mensagem do comprador; o índice é corrigido com o
 * que o ML disse (respondida no app do ML some daqui também).
 */
export async function listarConversasAguardando(sellerId: string, max = 25): Promise<{ conversas: ConversaNaTela[]; avisoParcial: string | null }> {
  const db = getAdminDb();
  const [doIndice, naoLidas] = await Promise.all([
    db.collection(COLECAO_CONVERSAS).where("aguardando", "==", true).limit(60).get(),
    ml(`/messages/unread?role=seller&tag=post_sale`),
  ]);
  if (naoLidas.status !== 200 && explicarErroDoML(naoLidas.status, naoLidas.texto).codigo === "sem_permissao_ml") falhar(naoLidas);

  const candidatos = new Map<string, number>();
  for (const r of ((naoLidas.corpo as { results?: { resource?: unknown }[] })?.results ?? [])) {
    const p = packDoRecurso(r?.resource);
    if (p) candidatos.set(p, Number.MAX_SAFE_INTEGER); // não lidas primeiro
  }
  for (const d of doIndice.docs) {
    if (!candidatos.has(d.id)) candidatos.set(d.id, Number(d.data()?.ultimaMensagemEm ?? 0));
  }
  const ordem = [...candidatos.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  const lidas = ordem.slice(0, max);

  const conversas: ConversaNaTela[] = [];
  let falhas = 0;
  for (let i = 0; i < lidas.length; i += 4) {
    const lote = await Promise.all(lidas.slice(i, i + 4).map(async (packId) => {
      try {
        const [c, pedido] = await Promise.all([lerConversaDoML(packId, sellerId), resumirPedidoDaConversa(packId)]);
        const tela = paraTela(packId, c, sellerId, pedido);
        if (tela.ultima) await anotarConversa(packId, tela.ultima, tela.aguardando).catch(() => {});
        return tela;
      } catch {
        falhas++;
        return null;
      }
    }));
    for (const t of lote) if (t?.aguardando) conversas.push(t);
  }
  conversas.sort((a, b) => (b.ultima?.criadaEm ?? 0) - (a.ultima?.criadaEm ?? 0));
  const avisos = [
    naoLidas.status !== 200 ? "a lista de não lidas do Mercado Livre não respondeu — mostrando só as conversas que o app já conhecia" : null,
    falhas > 0 ? `${falhas} conversa(s) não puderam ser lidas agora` : null,
    ordem.length > max ? `há mais ${ordem.length - max} conversa(s) por conferir — responda as primeiras e atualize` : null,
  ].filter(Boolean);
  return { conversas, avisoParcial: avisos.length ? avisos.join("; ") : null };
}

// ── responder ───────────────────────────────────────────────────────────

/**
 * Toma a trava do envio numa transação. Devolve a decisão: só "tomar" segue
 * pro ML. A trava existe ANTES do POST, então dois toques (ou duas pessoas) no
 * mesmo envio não mandam duas respostas.
 */
async function tomarTrava(chave: string, tipo: "pergunta" | "mensagem", quem: string) {
  const db = getAdminDb();
  const ref = db.collection(COLECAO_TRAVAS).doc(chave);
  return db.runTransaction(async (tx) => {
    const atual = await tx.get(ref);
    const decisao = decidirTrava(atual.exists ? (atual.data() as TravaDeEnvio) : null, Date.now(), tipo);
    if (decisao === "tomar") tx.set(ref, { estado: "enviando", em: Date.now(), por: quem, tentativas: FieldValue.increment(1) }, { merge: true });
    return decisao;
  });
}

async function soltarTrava(chave: string, estado: "enviada" | "falhou", extra: Record<string, unknown> = {}) {
  await getAdminDb().collection(COLECAO_TRAVAS).doc(chave).set({ estado, em: Date.now(), ...extra }, { merge: true }).catch(() => {});
}

async function auditar(entidadeId: string, detalhe: string, por: string) {
  await getAdminDb().collection("auditLog").doc(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "responder", entidade: "atendimento", entidadeId, entidadeLabel: entidadeId,
    // Só o que aconteceu, nunca o texto: a resposta mora no ML.
    detalhe, por: por.toLowerCase(), em: Date.now(),
  }).catch(() => {});
}

const ERRO_DA_TRAVA: Record<"ja_enviada" | "em_andamento" | "incerto", ErroDoAtendimento> = {
  ja_enviada: { codigo: "pergunta_indisponivel", http: 409, mensagem: "Esta resposta já foi enviada." },
  em_andamento: { codigo: "recusado_pelo_ml", http: 409, mensagem: "Já tem um envio desta resposta em andamento. Espere alguns segundos e atualize." },
  incerto: { codigo: "recusado_pelo_ml", http: 409, mensagem: "Um envio anterior desta mensagem não confirmou. Atualize a conversa e confira se ela foi antes de mandar de novo." },
};

/**
 * Responde uma pergunta (POST /answers). Relê a pergunta antes: respondida,
 * apagada ou de outro vendedor não recebe nada.
 */
export async function responderPergunta(questionId: string, textoBruto: unknown, sellerId: string, quem: string) {
  // Assinada ANTES de validar: o limite do ML vale para o texto que sai, com a assinatura.
  const v = validarTextoDaResposta(assinarResposta(typeof textoBruto === "string" ? textoBruto : ""), LIMITE_RESPOSTA_PERGUNTA);
  if (!v.ok) throw new FalhaDoAtendimento({ codigo: "recusado_pelo_ml", http: 400, mensagem: v.mensagem });

  const antes = await lerPerguntaDaLoja(questionId, sellerId);
  if (!antes) throw new FalhaDoAtendimento({ codigo: "nao_encontrado", http: 404, mensagem: "Pergunta não encontrada nesta conta." });
  if (!perguntaAberta(antes)) {
    throw new FalhaDoAtendimento({ codigo: "pergunta_indisponivel", http: 409, mensagem: "Esta pergunta não aceita mais resposta (já respondida, apagada ou fechada).", detalhe: antes });
  }

  const chave = chaveDaTrava("pergunta", questionId);
  const decisao = await tomarTrava(chave, "pergunta", quem);
  if (decisao !== "tomar") throw new FalhaDoAtendimento(ERRO_DA_TRAVA[decisao]);

  let r: RespostaML;
  try {
    r = await ml("/answers", { method: "POST", body: { question_id: Number(questionId), text: v.texto } });
  } catch {
    // Sem resposta do ML: não se sabe se entrou. A trava fica "enviando" e,
    // vencida, a próxima tentativa relê a pergunta (o ML recusa a 2ª resposta).
    throw new FalhaDoAtendimento({ codigo: "ml_indisponivel", http: 504, mensagem: "O Mercado Livre não confirmou a tempo. Atualize a pergunta em 1–2 minutos pra ver se a resposta entrou." });
  }
  if (r.status < 200 || r.status >= 300) {
    await soltarTrava(chave, "falhou", { http: r.status });
    falhar(r);
  }
  await soltarTrava(chave, "enviada", { http: r.status });
  await auditar(`pergunta ${questionId}`, `resposta enviada ao ML (HTTP ${r.status}, ${v.texto.length} caracteres)`, quem);
  const depois = lerPergunta(r.corpo);
  return { ok: true as const, pergunta: depois ? { ...antes, ...depois, anuncio: antes.anuncio } : antes };
}

/**
 * Responde uma conversa pós-venda. Relê a conversa (sem marcar como lida) pra
 * saber o limite de caracteres, se ela aceita resposta, a rota e o destinatário
 * — tudo que a doc manda tirar do GET em vez de supor.
 */
export async function responderConversa(packId: string, textoBruto: unknown, idEnvio: string, sellerId: string, quem: string) {
  const conversa = await lerConversaDoML(packId, sellerId);
  const v = validarTextoDaResposta(assinarResposta(typeof textoBruto === "string" ? textoBruto : ""), conversa.limite, { mensagem: true });
  if (!v.ok) throw new FalhaDoAtendimento({ codigo: v.motivo === "longo" ? "texto_longo" : "recusado_pelo_ml", http: 400, mensagem: v.mensagem });
  if (!conversaAceitaResposta(conversa)) {
    throw new FalhaDoAtendimento({ codigo: "conversa_bloqueada", http: 409, mensagem: `O Mercado Livre bloqueou esta conversa${conversa.substatus ? ` (${conversa.substatus})` : ""}. Não dá pra responder por aqui.` });
  }
  const para = destinatarioDaResposta(conversa, sellerId);
  if (!para) throw new FalhaDoAtendimento({ codigo: "recusado_pelo_ml", http: 409, mensagem: "O comprador ainda não escreveu nesta conversa — o Mercado Livre não deixa a loja começar." });

  const chave = chaveDaTrava("mensagem", packId, idEnvio);
  const decisao = await tomarTrava(chave, "mensagem", quem);
  if (decisao !== "tomar") throw new FalhaDoAtendimento(ERRO_DA_TRAVA[decisao]);

  let r: RespostaML;
  try {
    r = await ml(rotaDeEnvio(packId, sellerId, conversa.caminho), {
      method: "POST",
      body: { from: { user_id: String(sellerId) }, to: { user_id: para }, text: v.texto },
    });
  } catch {
    throw new FalhaDoAtendimento({ codigo: "ml_indisponivel", http: 504, mensagem: "O Mercado Livre não confirmou a tempo. Atualize a conversa antes de mandar de novo — a mensagem pode ter ido." });
  }
  if (r.status < 200 || r.status >= 300) {
    await soltarTrava(chave, "falhou", { http: r.status });
    falhar(r);
  }
  await soltarTrava(chave, "enviada", { http: r.status });
  const enviada = lerMensagem(r.corpo);
  await anotarConversa(packId, { id: enviada?.id ?? `envio_${idEnvio}`, criadaEm: enviada?.criadaEm ?? Date.now() }, false).catch(() => {});
  await auditar(`conversa ${packId}`, `mensagem enviada ao ML (HTTP ${r.status}, ${v.texto.length} caracteres${enviada?.status ? `, ${enviada.status}` : ""})`, quem);
  // 202 + pending_review: o ML ainda vai moderar. A tela diz isso em vez de "enviada".
  return { ok: true as const, emRevisao: r.status === 202 || enviada?.status === "pending_review", trecho: trecho(v.texto, 80) };
}
