import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { anuncioDaLinha, urlDeItens, type LinhaDoLote } from "@/lib/ml/itens-em-lote";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { buildPayload } from "@/lib/ml/notificar-venda";
import { lerDevolucaoNoML } from "@/lib/ml/devolucao-no-ml";
import { COLECAO_CASOS, desfazerAvariaNaChegada, marcarAvariadoNaChegada } from "@/lib/ml/devolucoes";
import {
  LACUNA_MAXIMA_MS, aCaminho, atribuirAumentos, aumentoSemExplicacao, baseAindaVale, dentroDaJanela, ehRetornoACaminho, faltaAjustar,
  movimentoDesde, planejarRetirada, registrarChegada, type Devolucao, type PedidoDaTrava, type Sobra,
} from "@/lib/domain/trava-devolucao";
import {
  MAXIMO_POR_RODADA, comMaiuscula, emObservacao, precisaConferir, resumoDoEstado, vereditoDaDevolucao,
  type Conclusao, type Veredito,
} from "@/lib/domain/devolucao-no-ml";

/**
 * O lado do servidor da trava de devolução — regras em lib/domain/trava-devolucao.ts.
 *
 * Roda depois de cada aviso de pedido do ML, na sincronização de pedidos, quando
 * a extensão manda os envios do Full (a cada ~20 min) e quando a aba Estoque
 * abre. Cada rodada: registra as devoluções novas, lê a quantidade dos anúncios
 * de agência, atribui o que subiu sem explicação e TIRA o que subiu por
 * devolução que ainda não chegou. Subir, só no "Chegou": o clique do dono
 * (chegouDevolucao) ou, desde 24/12/2026, o ML dizendo que a devolução chegou
 * e foi encerrada sem problema (conferirNoML, regras em
 * lib/domain/devolucao-no-ml.ts).
 *
 * Na primeira rodada de um anúncio, e depois de mais de 3 dias sem conseguir
 * lê-lo, só grava a quantidade (não mexe em nada). Só entram cancelamentos de
 * depois da ativação.
 */
export const COLECAO_TRAVA = "trava_estoque";
export const COLECAO_DEVOLUCOES = "devolucoes_a_caminho";
const DOC_CONFIG = "_config";
const DOC_TRAVA = "_lock";
const ML_API = "https://api.mercadolibre.com";
const INTERVALO_MINIMO_MS = 60_000;
const DURACAO_DO_LOCK_MS = 55_000;

export type DevolucaoGravada = Devolucao & {
  productId: string;
  produto: string;
  historico: string[];
  /** Última leitura no ML: o que aparece na tela e, em `detalhe`, os estados que vieram. */
  noML?: { situacao: string; detalhe: string; em: number };
  conferidaNoMLEm?: number;
  /** Reclamação da devolução, quando há (é por ela que se lê a conferência). */
  claimId?: string;
  /** Envio do pedido, guardado na primeira leitura (não relê o pedido a cada conferência). */
  envioId?: string;
  /** Concluída pelo que o ML informou, sem clique. */
  conclusao?: Conclusao;
  /** Chegou com problema: não voltou pro anúncio e o custo do produto entra no DRE. */
  avariada?: boolean;
  /** Avisos já mandados por esta devolução (um de cada). */
  avisos?: string[];
  /** A última leitura no ML falhou: tenta de novo antes (lib/domain/devolucao-no-ml.ts). */
  leituraFalhou?: boolean;
  /** Reserva de quem está pondo a chegada no anúncio agora (reservarChegada). */
  registrandoAte?: number;
};

const normMlb = (s: unknown) => {
  const up = String(s ?? "").trim().toUpperCase();
  return up ? (up.startsWith("MLB") ? up : `MLB${up}`) : "";
};
const quandoBR = (ms: number) => new Date(ms - 3 * 3600000).toISOString().slice(5, 16).replace("T", " ");

type Anuncio = { mlb: string; quantidade: number; pool: string; variacoes: boolean; titulo: string };

const ATRIBUTOS = "id,title,available_quantity,shipping,item_relations,variations";

/** Anúncio do Full (o estoque é do ML) ou sem quantidade informada fica de fora: null, nunca zero. */
function paraAnuncio(b: Record<string, unknown>): Anuncio | null {
  const mlb = String(b.id ?? "").toUpperCase();
  if (!mlb || b.available_quantity == null) return null;
  if ((b.shipping as { logistic_type?: string } | undefined)?.logistic_type === "fulfillment") return null;
  const rel = Array.isArray(b.item_relations) ? (b.item_relations as { id?: string }[]).map((r) => String(r?.id ?? "").toUpperCase()).filter(Boolean) : [];
  return {
    mlb, quantidade: Number(b.available_quantity), pool: rel.length ? [mlb, ...rel].sort().join("+") : mlb,
    variacoes: Array.isArray(b.variations) && b.variations.length > 0, titulo: String(b.title ?? ""),
  };
}

async function cabecalhos() {
  const token = await getValidMlAccessToken();
  return { Authorization: `Bearer ${token}`, Accept: "application/json" };
}

/** Quantidade atual dos anúncios. Anúncio do Full fica de fora. Quem não vier, não entra (não vira zero). */
async function lerAnuncios(mlbs: string[], semLeitura?: string[]): Promise<Map<string, Anuncio>> {
  const headers = await cabecalhos();
  const out = new Map<string, Anuncio>();
  /**
   * NENHUM BLOCO SOME CALADO (mesma regra de /api/ml/estoque-ml): bloco que
   * falha é refeito em metades até o anúncio sozinho. Em 29/11, na primeira
   * rodada, um bloco perdido deixou a trava vigiando 6 de 20 anúncios.
   */
  async function bloco(ids: string[]): Promise<void> {
    const r = await fetchML(urlDeItens(ids, ATRIBUTOS), { headers, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
    const vieram = new Set<string>();
    if (r?.ok) {
      const linhas = (await r.json().catch(() => [])) as LinhaDoLote[];
      for (const linha of Array.isArray(linhas) ? linhas : []) {
        const b = anuncioDaLinha(linha);
        if (!b) continue;
        const a = paraAnuncio(b);
        if (a) out.set(a.mlb, a);
        vieram.add(String(b.id).toUpperCase());
      }
    }
    const resto = ids.filter((id) => !vieram.has(id));
    if (!resto.length) return;
    if (ids.length === 1) { semLeitura?.push(ids[0]); return; }
    const meio = Math.ceil(resto.length / 2);
    await bloco(resto.slice(0, meio));
    if (resto.length > meio) await bloco(resto.slice(meio));
  }
  for (let i = 0; i < mlbs.length; i += 20) await bloco(mlbs.slice(i, i + 20));
  return out;
}

/** Um anúncio só, direto nele: é a leitura que confere o que acabou de ser gravado. */
async function lerUm(mlb: string): Promise<Anuncio | null> {
  const r = await fetchML(`${ML_API}/items/${mlb}?attributes=${ATRIBUTOS}`, { headers: await cabecalhos(), cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
  return r?.ok ? paraAnuncio((await r.json().catch(() => ({}))) as Record<string, unknown>) : null;
}

/** Grava a quantidade no anúncio e RELÊ pra conferir (o ML pode responder 200 sem mudar nada). */
async function gravarQuantidade(a: Anuncio, novo: number, motivo: string): Promise<{ ok: boolean; texto: string }> {
  if (a.variacoes) return { ok: false, texto: "anúncio com variações — ajuste à mão no ML" };
  const headers = await cabecalhos();
  const put = await fetchML(`${ML_API}/items/${a.mlb}`, {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ available_quantity: novo }), cache: "no-store",
  }, { maxTentativas: 1 }).catch(() => null);
  if (put && !put.ok) return { ok: false, texto: `o ML recusou ${a.quantidade} → ${novo} (HTTP ${put.status})` };
  const relido = await lerUm(a.mlb).catch(() => null);
  /**
   * Errar pra "não mudou" quando mudou faria a próxima rodada mudar DE NOVO
   * (tirar em dobro). Então:
   *  · releu a quantidade antiga → não aplicou;
   *  · PUT sem resposta e sem confirmação → não sabemos: não conta;
   *  · PUT 200 e releitura indisponível ou já diferente (venda no meio) → aplicou.
   */
  if (relido && relido.quantidade === a.quantidade) return { ok: false, texto: `o ML não mudou a quantidade (continua ${a.quantidade}, esperado ${novo})` };
  if (!put && relido?.quantidade !== novo) return { ok: false, texto: `o ML não respondeu ao mudar ${a.quantidade} → ${novo}` };
  await getAdminDb().collection("auditLog").doc(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "editar", entidade: "anuncio", entidadeId: a.mlb, entidadeLabel: a.titulo.slice(0, 80),
    detalhe: `estoque no ML: ${a.quantidade} → ${novo} (${motivo})`, por: "trava-devolucao", em: Date.now(),
  }).catch(() => {});
  return { ok: true, texto: `${a.quantidade} → ${novo}` };
}

async function avisar(chave: string, titulo: string, corpo: string, orderId: string, produto: string) {
  const dedupeKey = `trava:${chave}`;
  const payload = buildPayload(dedupeKey, "sync_warning", titulo, corpo, { orderId, productName: produto, tag: dedupeKey });
  await criarEventoEPublicar({
    type: "sync_warning", severity: "warning", entityType: "order", entityId: orderId, dedupeKey,
    title: titulo, body: corpo, orderId, orderExternalId: orderId, productName: produto,
    financialState: "unavailable", deepLink: "/?tab=estoque",
  }, especDoPush(dedupeKey, "sync_warning", payload, false, { origem: "trava-devolucao" }));
}

/**
 * Aviso no celular do que o ML resolveu numa devolução: um por devolução e
 * por tipo (a chave é o dedupeKey). Vai como "Devolução concluída".
 */
async function avisarDaDevolucao(d: DevolucaoGravada, tipo: "chegou" | "problema" | "nao_vai_chegar" | "extraviado" | "falhou", titulo: string, corpo: string) {
  const dedupeKey = `devolucao-ml:${tipo}:${d.id}`;
  const payload = buildPayload(dedupeKey, "return_completed", titulo, corpo, { orderId: d.orderId, productName: d.produto, tag: dedupeKey, deepLink: "/?tab=estoque" });
  await criarEventoEPublicar({
    type: "return_completed", severity: tipo === "chegou" ? "success" : "warning", entityType: "order", entityId: d.orderId, dedupeKey,
    title: titulo, body: corpo, orderId: d.orderId, orderExternalId: d.orderId, productName: d.produto,
    financialState: "unavailable", deepLink: "/?tab=estoque",
  }, especDoPush(dedupeKey, "return_completed", payload, false, { origem: "trava-devolucao" }));
}

/** Uma rodada de cada vez: webhook e cron chegam juntos, e duas retiradas em paralelo tirariam em dobro. */
async function comTrava<T>(fn: () => Promise<T>, opcoes: { respeitarIntervalo?: boolean } = {}): Promise<T | null> {
  const db = getAdminDb();
  const ref = db.collection(COLECAO_TRAVA).doc(DOC_TRAVA);
  const dono = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const pegou = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const agora = Date.now();
    if (Number(s.get("ate") ?? 0) > agora) return false;
    if (opcoes.respeitarIntervalo && agora - Number(s.get("ultima") ?? 0) < INTERVALO_MINIMO_MS) return false;
    tx.set(ref, { ate: agora + DURACAO_DO_LOCK_MS, dono, ultima: agora }, { merge: true });
    return true;
  });
  if (!pegou) return null;
  try {
    return await fn();
  } finally {
    await ref.set({ ate: 0 }, { merge: true }).catch(() => {});
  }
}

function paraTrava(id: string, d: FirebaseFirestore.DocumentData): PedidoDaTrava {
  return {
    orderId: id,
    status: d.status ?? null,
    motivoCancelamento: d.motivo_cancelamento ?? null,
    shippingStatus: d.shipping_status ?? null,
    logisticType: d.logistic_type ?? null,
    criadoEm: String(d.date_created_ml ?? d.date_created ?? ""),
    canceladoEm: d.cancelado_em ?? (String(d.status) === "cancelled" ? (d.last_updated ?? null) : null),
    daSeparacao: d.pedido_da_separacao === true,
    itens: (Array.isArray(d.items) ? d.items : []).map((i: { item_id?: unknown; quantity?: unknown }) => ({ mlb: normMlb(i?.item_id), quantidade: Number(i?.quantity ?? 0) })),
  };
}

export type ResultadoDaTrava = {
  rodou: boolean; novas: number; retiradas: string[]; falhas: string[]; anuncios: number; rearmados: string[];
  /** O que o ML resolveu nesta rodada (Chegou automático, problema, não vai chegar, extravio). */
  automaticas: string[];
};

export async function rodarTravaDeDevolucao(opcoes: { respeitarIntervalo?: boolean } = {}): Promise<ResultadoDaTrava> {
  const vazio: ResultadoDaTrava = { rodou: false, novas: 0, retiradas: [], falhas: [], anuncios: 0, rearmados: [], automaticas: [] };
  return (await comTrava(() => rodar({ conferirNoML: true }), opcoes)) ?? vazio;
}

async function rodar(opcoes: { conferirNoML?: boolean } = {}): Promise<ResultadoDaTrava> {
  const db = getAdminDb();
  const agora = Date.now();
  const cfgRef = db.collection(COLECAO_TRAVA).doc(DOC_CONFIG);
  const cfg = await cfgRef.get();
  const desde = Number(cfg.get("desde") ?? 0) || agora;
  if (!cfg.exists) await cfgRef.set({ desde });

  // Anúncios de agência do Estoque.
  const prodSnap = await db.collection("estoque").get();
  const produtoDoMlb = new Map<string, { id: string; name: string }>();
  for (const doc of prodSnap.docs) {
    const p = doc.data();
    if (p.ativo === false) continue;
    const lista: unknown[] = Array.isArray(p.mlbs) && p.mlbs.length ? p.mlbs : p.mlb ? [p.mlb] : [];
    for (const m of lista) { const n = normMlb(m); if (n && !produtoDoMlb.has(n)) produtoDoMlb.set(n, { id: String(p.id ?? doc.id), name: String(p.name ?? "") }); }
  }

  // A hora da leitura fecha a janela: pedido criado depois dela conta na próxima.
  const semLeitura: string[] = [];
  const anuncios = await lerAnuncios([...produtoDoMlb.keys()], semLeitura);
  const lidaEm = Date.now();

  /**
   * SÓ O QUE MUDOU desde a última rodada (`updatedAt`, gravado em toda escrita
   * de pedido): venda nova, cancelamento e mudança de envio caem aí. Ler os
   * pedidos de 45 dias a cada aviso do ML estouraria a cota de leitura do
   * Firestore. A folga de 10 min cobre pedido gravado durante a rodada anterior;
   * o teto de 3 dias, um anúncio que ficou sem ser lido.
   */
  const estadoSnap = await db.collection(COLECAO_TRAVA).get();
  const leituras = estadoSnap.docs.filter((d) => !d.id.startsWith("_")).map((d) => Number(d.get("lidaEm") ?? 0)).filter((t) => t > 0);
  const ultimaRodada = Number(cfg.get("ultimaRodada") ?? 0) || desde;
  const aPartirDe = Math.max(Math.min(ultimaRodada, ...(leituras.length ? leituras : [ultimaRodada])), agora - LACUNA_MAXIMA_MS) - 10 * 60000;
  const desdeDia = new Date(desde - 86400000).toISOString().slice(0, 10);
  const [ordSnap, retSnap, devSnap] = await Promise.all([
    db.collection("ml_orders").where("updatedAt", ">=", new Date(aPartirDe).toISOString()).get(),
    db.collection("ml_returns").where("date_created", ">=", desdeDia).get(),
    db.collection(COLECAO_DEVOLUCOES).get(),
  ]);
  const comDevolucao = new Set(retSnap.docs.filter((d) => String(d.get("tipo") ?? "") === "devolucao").map((d) => d.id));
  const porId = new Map(ordSnap.docs.map((d) => [d.id, paraTrava(d.id, d.data())]));
  // Devolução aberta numa venda que não mudou agora: busca o pedido pelo id.
  const jaRegistrados = new Set(devSnap.docs.map((d) => String(d.get("orderId") ?? "")));
  const buscar = [...comDevolucao].filter((id) => !porId.has(id) && !jaRegistrados.has(id)).slice(0, 30);
  if (buscar.length) {
    for (const d of await db.getAll(...buscar.map((id) => db.collection("ml_orders").doc(id)))) if (d.exists) porId.set(d.id, paraTrava(d.id, d.data()!));
  }
  const pedidos = [...porId.values()];

  // 1) Devoluções novas (só de depois da ativação, só anúncio de agência).
  const devolucoes = new Map<string, DevolucaoGravada>(devSnap.docs.map((d) => [d.id, d.data() as DevolucaoGravada]));
  let novas = 0;
  for (const p of pedidos) {
    const devolucaoAberta = comDevolucao.has(p.orderId);
    if (!ehRetornoACaminho(p, devolucaoAberta)) continue;
    const quando = Date.parse(String(p.canceladoEm ?? "")) || (devolucaoAberta ? Date.parse(String(retSnap.docs.find((d) => d.id === p.orderId)?.get("date_created") ?? "")) : NaN);
    if (!Number.isFinite(quando) || quando < desde) continue;
    for (const item of p.itens) {
      const anuncio = anuncios.get(item.mlb);
      const produto = produtoDoMlb.get(item.mlb);
      if (!anuncio || !produto || item.quantidade <= 0) continue;
      const id = `${p.orderId}_${item.mlb}`;
      if (devolucoes.has(id)) continue;
      const nova: DevolucaoGravada = {
        id, orderId: p.orderId, mlb: item.mlb, productId: produto.id, produto: produto.name, unidades: item.quantidade,
        repostoPeloML: 0, tirado: 0, posto: 0, chegaram: 0, canceladaEm: quando, criadaEm: agora,
        historico: [`${quandoBR(agora)} · venda ${devolucaoAberta ? "com devolução" : "cancelada depois de enviada"}: ${item.quantidade} un a caminho`],
      };
      devolucoes.set(id, nova);
      await db.collection(COLECAO_DEVOLUCOES).doc(id).set(nova);
      novas += 1;
    }
  }

  // 2) Por estoque (um anúncio, ou o grupo de anúncios sincronizados).
  const pools = new Map<string, Anuncio[]>();
  for (const a of anuncios.values()) pools.set(a.pool, [...(pools.get(a.pool) ?? []), a]);
  const estados = new Map(estadoSnap.docs.filter((d) => !d.id.startsWith("_")).map((d) => [d.id, d.data() as { quantidade: number; lidaEm: number; sobras?: Sobra[] }]));
  const retiradas: string[] = [];
  const rearmados: string[] = [];
  // Anúncio que o ML não devolveu fica com a leitura anterior (não vira zero) e aparece na tela.
  const falhas: string[] = semLeitura.length ? [`o ML não devolveu ${semLeitura.length} anúncio(s) nesta rodada: ${semLeitura.slice(0, 6).join(", ")}`] : [];

  for (const [pool, lista] of pools) {
    const ref = db.collection(COLECAO_TRAVA).doc(pool);
    const atual = lista[0].quantidade;
    const base = estados.get(pool);
    if (!base) { await ref.set({ quantidade: atual, lidaEm, sobras: [] }); continue; }
    if (!baseAindaVale(base.lidaEm, lidaEm)) {
      await ref.set({ quantidade: atual, lidaEm, sobras: [] });
      rearmados.push(`${produtoDoMlb.get(lista[0].mlb)?.name ?? lista[0].mlb}: ${base.quantidade} → ${atual}`);
      continue;
    }

    const mlbs = new Set(pool.split("+"));
    const mov = movimentoDesde(pedidos, mlbs, base.lidaEm, lidaEm);
    const aumento = aumentoSemExplicacao({ antes: base.quantidade, agora: atual, ...mov });
    const doPool = [...devolucoes.values()].filter((d) => mlbs.has(d.mlb) && dentroDaJanela(d, agora));
    const r = atribuirAumentos(doPool, base.sobras ?? [], aumento, agora);
    const atribuidas = r.devolucoes as DevolucaoGravada[];
    for (const d of atribuidas) {
      const antes = devolucoes.get(d.id)!;
      if (d.repostoPeloML !== antes.repostoPeloML) {
        d.historico = [...antes.historico, `${quandoBR(agora)} · o ML repôs ${d.repostoPeloML - antes.repostoPeloML} un no anúncio sozinho`];
      }
    }

    let quantidadeFinal = atual;
    const plano = planejarRetirada(atribuidas, atual);
    if (plano.tirar > 0) {
      const alvo = lista[0];
      const quem = atribuidas.filter((d) => plano.porDevolucao[d.id]);
      const gravado = await gravarQuantidade(alvo, plano.novo, `devolução a caminho: ${quem.map((d) => `${d.orderId} (${plano.porDevolucao[d.id]} un)`).join(", ")}`);
      if (gravado.ok) {
        quantidadeFinal = plano.novo;
        for (const d of quem) {
          d.tirado += plano.porDevolucao[d.id];
          d.historico = [...d.historico, `${quandoBR(agora)} · trava tirou ${plano.porDevolucao[d.id]} un do anúncio (${gravado.texto})`];
        }
        retiradas.push(`${quem[0].produto}: ${gravado.texto}`);
        await avisar(`tirou:${pool}:${agora}`, `Estoque travado: ${quem[0].produto}`, `O ML repôs ${plano.tirar} un que ainda não chegaram. Anúncio ${gravado.texto}. Quando o ML encerrar a devolução como recebida, elas voltam sozinhas; se chegarem antes, toque em "Chegou" no Estoque.`, quem[0].orderId, quem[0].produto).catch(() => {});
      } else {
        falhas.push(`${quem[0].produto}: ${gravado.texto}`);
        await avisar(`falhou:${pool}:${new Date(agora).toISOString().slice(0, 13)}`, `Atenção: ajuste o estoque de ${quem[0].produto}`, `O ML repôs unidades que não chegaram e não consegui tirar: ${gravado.texto}`, quem[0].orderId, quem[0].produto).catch(() => {});
      }
    }
    for (const d of atribuidas) {
      if (JSON.stringify(d) !== JSON.stringify(devolucoes.get(d.id))) {
        devolucoes.set(d.id, d);
        await db.collection(COLECAO_DEVOLUCOES).doc(d.id).set(d);
      }
    }
    await ref.set({ quantidade: quantidadeFinal, lidaEm, sobras: r.sobras });
  }

  /**
   * 3) O ML já resolveu alguma devolução a caminho? DEPOIS dos estoques, de
   * propósito: o "Chegou" grava a quantidade de referência do anúncio, e a
   * etapa 2 não pode sobrescrevê-la com a leitura do começo da rodada.
   */
  let automaticas: string[] = [];
  if (opcoes.conferirNoML) {
    const claimDoRetorno = new Map(retSnap.docs
      .filter((d) => String(d.get("tipo") ?? "") === "devolucao" && String(d.get("claim_id") ?? ""))
      .map((d) => [d.id, String(d.get("claim_id"))]));
    try {
      automaticas = await conferirNoML(db, devolucoes, claimDoRetorno, falhas, agora);
    } catch (e) {
      falhas.push(`conferência das devoluções no ML: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`);
    }
  }

  await cfgRef.set({ ultimaRodada: Date.now(), anuncios: anuncios.size, falhas }, { merge: true });
  return { rodou: true, novas, retiradas, falhas, anuncios: anuncios.size, rearmados, automaticas };
}

type Banco = ReturnType<typeof getAdminDb>;

/**
 * A rodada inteira roda segurando o cadeado (55 s): depois de 30 s dela, não
 * começa outra leitura — o que sobrar fica pra próxima rodada.
 */
const PRAZO_DA_CONFERENCIA_MS = 30_000;
/** Entre duas devoluções com reclamação: lidas em sequência, o ML respondeu 429 (24/12/2026). */
const PAUSA_ENTRE_RECLAMACOES_MS = 1000;

/**
 * Lê no ML as devoluções a caminho (no máximo 6 por rodada, a mais tempo sem
 * leitura primeiro; cada uma no máximo a cada 30 min) e age pelo veredito.
 */
async function conferirNoML(db: Banco, devolucoes: Map<string, DevolucaoGravada>, claimDoRetorno: Map<string, string>, falhas: string[], inicioDaRodada: number): Promise<string[]> {
  const agora = Date.now();
  const candidatas = [...devolucoes.values()]
    .filter((d) => precisaConferir(d, agora))
    .sort((a, b) => (a.conferidaNoMLEm ?? 0) - (b.conferidaNoMLEm ?? 0))
    .slice(0, MAXIMO_POR_RODADA);
  if (!candidatas.length) return [];
  /**
   * Leitura no banco só do que falta: o envio do pedido, uma vez (fica
   * guardado na devolução), e o caso da aba Devoluções enquanto a devolução
   * não tem reclamação (é por ele que aparece uma reclamação aberta depois).
   */
  const lerDocs = async (col: string, ids: string[]): Promise<FirebaseFirestore.DocumentSnapshot[]> =>
    ids.length ? db.getAll(...[...new Set(ids)].map((id) => db.collection(col).doc(id))) : [];
  const [pedidos, casos] = await Promise.all([
    lerDocs("ml_orders", candidatas.filter((d) => !d.envioId).map((d) => d.orderId)),
    lerDocs(COLECAO_CASOS, candidatas.filter((d) => !d.claimId && !claimDoRetorno.get(d.orderId)).map((d) => d.orderId)),
  ]);
  const envioDe = new Map(pedidos.filter((s) => s.exists).map((s) => [s.id, String(s.get("shipping_id") ?? "")]));
  const claimDoCaso = new Map(casos.filter((s) => s.exists).map((s) => [s.id, String(s.get("claimId") ?? "")]));
  const headers = await cabecalhos();
  const feitas: string[] = [];
  let leuReclamacao = false;
  for (const d of candidatas) {
    if (Date.now() - inicioDaRodada > PRAZO_DA_CONFERENCIA_MS) break;
    const claimId = d.claimId || claimDoRetorno.get(d.orderId) || claimDoCaso.get(d.orderId) || "";
    const envioId = d.envioId || envioDe.get(d.orderId) || "";
    if (!claimId && !envioId) continue; // nada a perguntar ao ML
    if (claimId && leuReclamacao) await new Promise((r) => setTimeout(r, PAUSA_ENTRE_RECLAMACOES_MS));
    leuReclamacao = leuReclamacao || !!claimId;
    const estado = await lerDevolucaoNoML({ mlb: d.mlb, claimId: claimId || null, envioId: envioId || null }, headers);
    const feito = await aplicarVeredito(db, d, vereditoDaDevolucao(estado, Date.now()), resumoDoEstado(estado), { claimId, envioId }, falhas);
    devolucoes.set(d.id, feito.d);
    if (feito.texto) feitas.push(feito.texto);
  }
  return feitas;
}

/** O que cada veredito faz na devolução (e no anúncio, só no "chegou"). Grava e devolve a devolução nova. */
async function aplicarVeredito(
  db: Banco, antes: DevolucaoGravada, v: Veredito, detalhe: string, ids: { claimId: string; envioId: string }, falhas: string[],
): Promise<{ d: DevolucaoGravada; texto: string | null }> {
  const agora = Date.now();
  const ref = db.collection(COLECAO_DEVOLUCOES).doc(antes.id);
  const guardar = { ...(ids.claimId ? { claimId: ids.claimId } : {}), ...(ids.envioId ? { envioId: ids.envioId } : {}) };

  // Já voltou ao anúncio sozinha: só um problema registrado depois mexe — e desfaz.
  if (emObservacao(antes, agora)) {
    if (v.tipo !== "problema") {
      const d = { ...antes, conferidaNoMLEm: agora };
      await ref.set(d);
      return { d, texto: null };
    }
    const q = antes.conclusao?.quantidade ?? 0;
    /**
     * C volta pro que era: a conta da trava (C − (A − B + R)) fica negativa e a
     * próxima rodada tira as unidades do anúncio — o mesmo caminho de sempre.
     */
    const d: DevolucaoGravada = {
      ...antes, conferidaNoMLEm: agora, noML: { situacao: v.motivo, detalhe, em: agora },
      chegaram: Math.max(antes.chegaram - q, 0), encerrada: true, avariada: true,
      conclusao: { tipo: "problema", texto: `${v.motivo} depois do "Chegou" automático: as ${q} un saem do anúncio de novo`, em: agora },
      historico: [...antes.historico, `${quandoBR(agora)} · no ML: ${v.motivo}. As ${q} un que tinham voltado saem do anúncio na próxima rodada; o custo do produto entra no DRE como perda.`],
    };
    await ref.set(d);
    await marcarAvariadoNaChegada(d.orderId).catch(() => {});
    await avisarDaDevolucao(d, "problema", `Devolução com problema: ${d.produto}`, `${comMaiuscula(v.motivo)} depois de ela ter voltado ao anúncio. Tirei as ${q} un do anúncio de novo; o custo do produto entra no DRE como perda.`).catch(() => {});
    return { d, texto: `${d.produto}: problema depois do Chegou automático` };
  }

  /**
   * Leitura que falhou (ex.: o ML respondeu 429): a tela continua mostrando a
   * última leitura boa, o histórico não ganha linha e tenta de novo em 10 min.
   */
  if (v.tipo === "esperar" && v.semLeitura) {
    const d: DevolucaoGravada = { ...antes, conferidaNoMLEm: agora, leituraFalhou: true, noML: antes.noML ?? { situacao: v.motivo, detalhe, em: agora }, ...guardar };
    await ref.set(d);
    return { d, texto: null };
  }

  let d: DevolucaoGravada = { ...antes, conferidaNoMLEm: agora, noML: { situacao: v.motivo, detalhe, em: agora }, ...guardar };
  delete d.leituraFalhou;
  const anotar = (linha: string) => { d.historico = [...d.historico, `${quandoBR(agora)} · ${linha}`]; };
  const mudou = antes.noML?.situacao !== v.motivo;

  if (v.tipo === "esperar") {
    if (mudou) anotar(`no ML: ${v.motivo}`);
    await ref.set(d);
    return { d, texto: null };
  }

  if (v.tipo === "extraviado") {
    if (mudou) anotar(`no ML: ${v.motivo}`);
    const jaAvisou = (antes.avisos ?? []).includes("extraviado");
    if (!jaAvisou) d.avisos = [...(antes.avisos ?? []), "extraviado"];
    await ref.set(d);
    if (!jaAvisou) await avisarDaDevolucao(d, "extraviado", `Devolução extraviada? ${d.produto}`, `${comMaiuscula(v.motivo)}. Continua na lista de devoluções a caminho e não voltou ao anúncio — confira no Mercado Livre.`).catch(() => {});
    return { d, texto: `${d.produto}: ${v.motivo}` };
  }

  if (v.tipo === "nao_vai_chegar") {
    d = { ...d, encerrada: true, conclusao: { tipo: "nao_vai_chegar", texto: v.motivo, em: agora } };
    anotar(`no ML: ${v.motivo}. Saiu da lista; a trava continua segurando o anúncio se o ML repuser.`);
    await ref.set(d);
    await avisarDaDevolucao(d, "nao_vai_chegar", `Devolução não vai voltar: ${d.produto}`, `${comMaiuscula(v.motivo)}. Tirei da lista de devoluções a caminho; o anúncio continua sem essas unidades.`).catch(() => {});
    return { d, texto: `${d.produto}: ${v.motivo}` };
  }

  if (v.tipo === "problema") {
    d = { ...d, encerrada: true, avariada: true, conclusao: { tipo: "problema", texto: v.motivo, em: agora } };
    anotar(`no ML: ${v.motivo}. Não voltou ao anúncio; o custo do produto entra no DRE como perda.`);
    await ref.set(d);
    await marcarAvariadoNaChegada(d.orderId).catch(() => {});
    await avisarDaDevolucao(d, "problema", `Devolução com problema: ${d.produto}`, `${comMaiuscula(v.motivo)}. Não voltou ao anúncio e o custo do produto entra no DRE como perda. Se chegou boa, toque em "Chegou mesmo assim" no Estoque.`).catch(() => {});
    return { d, texto: `${d.produto}: ${v.motivo}` };
  }

  /**
   * "chegou": o mesmo "Chegou" do clique. Quando o ML diz quantas DESTE anúncio
   * voltam, as que você já marcou com "Chegou" fazem parte delas — sobe só a
   * diferença (senão a mesma unidade entraria duas vezes no anúncio).
   */
  const falta = aCaminho(antes);
  const quantidade = v.quantidade == null ? falta : Math.min(Math.max(v.quantidade - antes.chegaram, 0), falta);
  if (quantidade <= 0) {
    const motivo = `o ML encerrou a devolução com as ${antes.chegaram} un que você já marcou; as outras ${falta} un ficaram com o comprador`;
    d = { ...d, encerrada: true, conclusao: { tipo: "nao_vai_chegar", texto: motivo, em: agora } };
    anotar(`${motivo}. Saiu da lista; a trava continua segurando o anúncio se o ML repuser.`);
    await ref.set(d);
    await avisarDaDevolucao(d, "nao_vai_chegar", `Devolução não vai voltar: ${d.produto}`, `${comMaiuscula(motivo)}. Tirei da lista de devoluções a caminho.`).catch(() => {});
    return { d, texto: `${d.produto}: ${motivo}` };
  }
  const atual = await reservarChegada(db, antes);
  if (!atual) return { d: antes, texto: null }; // outro já registrou ou está registrando
  d = { ...atual, conferidaNoMLEm: agora, noML: { situacao: v.motivo, detalhe, em: agora }, ...guardar };
  delete d.leituraFalhou;
  const feito = await registrarNoAnuncio(d, quantidade, `devolução ${d.orderId}: ${v.motivo} (automático)`);
  if (!feito.ok) {
    d.noML = { situacao: `${v.motivo} — mas não consegui pôr de volta no anúncio; tento de novo`, detalhe, em: agora };
    if (antes.noML?.situacao !== d.noML.situacao) anotar(`o ML encerrou (${v.motivo}), mas não consegui pôr de volta no anúncio: ${feito.texto}`);
    falhas.push(`${d.produto}: o ML encerrou a devolução e não consegui pôr de volta no anúncio — ${feito.texto}`);
    const jaAvisou = (antes.avisos ?? []).includes("falhou");
    if (!jaAvisou) d.avisos = [...(antes.avisos ?? []), "falhou"];
    await ref.set(d);
    if (!jaAvisou) await avisarDaDevolucao(d, "falhou", `Atenção: devolução de ${d.produto} chegou`, `O ML encerrou a devolução como recebida, mas não consegui pôr de volta no anúncio: ${feito.texto}. Tento de novo a cada 30 min; se preferir, toque em "Chegou" no Estoque.`).catch(() => {});
    return { d, texto: null };
  }
  d = feito.d;
  const resto = aCaminho(d);
  if (resto > 0) d.encerrada = true;
  d.conclusao = { tipo: "chegou", texto: v.motivo, em: agora, quantidade };
  anotar(`o ML encerrou: ${v.motivo}. Chegaram ${quantidade} un (automático). ${feito.texto}${resto > 0 ? ` As outras ${resto} un ficaram com o comprador.` : ""}`);
  await ref.set(d);
  await avisarDaDevolucao(d, "chegou", `Devolução de volta no estoque: ${d.produto}`, `${quantidade} un voltaram ao anúncio. ${comMaiuscula(v.motivo)}. ${feito.texto}`).catch(() => {});
  return { d, texto: `${d.produto}: +${quantidade} un (${v.motivo})` };
}

/** Quanto vale a reserva de quem está pondo a chegada no anúncio (uma rodada cabe folgada). */
const RESERVA_DA_CHEGADA_MS = 60_000;

/**
 * Só um põe a chegada de cada devolução no anúncio: uma rodada que passou do
 * tempo do cadeado e outra rodada (ou o clique do dono) não somam a mesma
 * unidade duas vezes. null = alguém já registrou, ou está registrando agora.
 * Devolve a devolução como está no banco AGORA — é ela a base da conta (o que
 * outra rodada tirou ou pôs entra). A reserva sai quando a devolução é gravada
 * de novo (o `set` inteiro a apaga).
 */
async function reservarChegada(db: Banco, antes: DevolucaoGravada): Promise<DevolucaoGravada | null> {
  const ref = db.collection(COLECAO_DEVOLUCOES).doc(antes.id);
  return db.runTransaction(async (tx) => {
    const atual = (await tx.get(ref)).data() as DevolucaoGravada | undefined;
    const agora = Date.now();
    if (!atual || atual.chegaram !== antes.chegaram || !!atual.encerrada !== !!antes.encerrada) return null;
    if (Number(atual.registrandoAte ?? 0) > agora) return null;
    tx.set(ref, { registrandoAte: agora + RESERVA_DA_CHEGADA_MS }, { merge: true });
    const base: DevolucaoGravada = { ...atual };
    delete base.registrandoAte;
    return base;
  });
}

/**
 * O "Chegou" em si, sem a trava: registra C e ajusta o anúncio pelo que falta
 * (C − (A − B + R)). Devolve a devolução nova SEM gravar — quem chama grava.
 */
async function registrarNoAnuncio(d: DevolucaoGravada, quantidade: number, motivo: string): Promise<{ ok: true; d: DevolucaoGravada; texto: string } | { ok: false; texto: string }> {
  let nova: DevolucaoGravada;
  try { nova = registrarChegada(d, quantidade) as DevolucaoGravada; }
  catch (e) { return { ok: false, texto: e instanceof Error ? e.message : String(e) }; }
  const delta = faltaAjustar(nova);
  if (delta === 0) return { ok: true, d: nova, texto: "Chegada registrada. O anúncio já estava certo." };
  const anuncio = (await lerAnuncios([nova.mlb])).get(nova.mlb);
  if (!anuncio) return { ok: false, texto: "Não consegui ler o anúncio no ML. Nada foi mudado; tente de novo." };
  const novo = Math.max(anuncio.quantidade + delta, 0);
  const g = await gravarQuantidade(anuncio, novo, motivo);
  if (!g.ok) return { ok: false, texto: `Não mudei o anúncio: ${g.texto}` };
  const mudou = novo - anuncio.quantidade;
  if (mudou > 0) nova.posto += mudou; else nova.tirado += -mudou;
  await getAdminDb().collection(COLECAO_TRAVA).doc(anuncio.pool).set({ quantidade: novo, lidaEm: Date.now() }, { merge: true });
  return { ok: true, d: nova, texto: `Anúncio no ML: ${g.texto}.` };
}

export type RespostaDaChegada = { ok: boolean; texto: string };

/** "Chegou N" do dono. Roda a trava antes (sem ler o ML), pra decidir com a quantidade de agora. */
export async function chegouDevolucao(id: string, quantidade: number, por: string): Promise<RespostaDaChegada> {
  const r = await comTrava(async (): Promise<RespostaDaChegada> => {
    await rodar();
    const db = getAdminDb();
    const ref = db.collection(COLECAO_DEVOLUCOES).doc(id);
    const s = await ref.get();
    if (!s.exists) return { ok: false, texto: "Devolução não encontrada." };
    const lida = s.data() as DevolucaoGravada;
    const antes = await reservarChegada(db, lida);
    if (!antes) return { ok: false, texto: "Essa devolução está sendo registrada agora. Confira de novo em um minuto." };
    const feito = await registrarNoAnuncio(antes, quantidade, `chegou ${quantidade} un da devolução ${antes.orderId} (${por})`);
    if (!feito.ok) {
      await ref.set(antes); // tira a reserva: nada foi mudado
      return { ok: false, texto: feito.texto };
    }
    // O dono confirmou que chegou: o que o ML tinha concluído (problema, não vai chegar) deixa de valer.
    const d: DevolucaoGravada = { ...feito.d, historico: [...antes.historico, `${quandoBR(Date.now())} · ${por} confirmou: chegaram ${quantidade} un. ${feito.texto}`] };
    delete d.conclusao;
    delete d.avariada;
    delete d.registrandoAte;
    await ref.set(d);
    if (antes.avariada) await desfazerAvariaNaChegada(d.orderId).catch(() => {});
    return { ok: true, texto: feito.texto };
  });
  return r ?? { ok: false, texto: "A trava está rodando agora. Tente de novo em um minuto." };
}

/** "Não vai chegar": sai da lista; a trava continua tirando se o ML repuser. */
export async function encerrarDevolucao(id: string, por: string): Promise<RespostaDaChegada> {
  const ref = getAdminDb().collection(COLECAO_DEVOLUCOES).doc(id);
  const s = await ref.get();
  if (!s.exists) return { ok: false, texto: "Devolução não encontrada." };
  const d = s.data() as DevolucaoGravada;
  await ref.set({ ...d, encerrada: true, historico: [...d.historico, `${quandoBR(Date.now())} · ${por}: não vai chegar`] });
  return { ok: true, texto: "Tirei da lista. O estoque continua travado pra essas unidades." };
}

export async function listarDevolucoes(): Promise<{ devolucoes: DevolucaoGravada[]; ultimaRodada: number; anuncios: number; desde: number; falhas: string[] }> {
  const db = getAdminDb();
  const [snap, cfg] = await Promise.all([db.collection(COLECAO_DEVOLUCOES).get(), db.collection(COLECAO_TRAVA).doc(DOC_CONFIG).get()]);
  return {
    devolucoes: snap.docs.map((d) => d.data() as DevolucaoGravada).sort((a, b) => b.criadaEm - a.criadaEm),
    ultimaRodada: Number(cfg.get("ultimaRodada") ?? 0), anuncios: Number(cfg.get("anuncios") ?? 0), desde: Number(cfg.get("desde") ?? 0),
    falhas: (cfg.get("falhas") as string[] | undefined) ?? [],
  };
}

/**
 * Mudança que o PRÓPRIO DASH fez no anúncio (ex.: somar uma compra pela rota
 * estoque-anuncio): entra na quantidade de referência. Sem isto a trava veria
 * um aumento "sem explicação" e poderia entregá-lo a uma devolução, tirando
 * mercadoria boa do anúncio.
 */
export async function explicarMudancaNoAnuncio(mlb: string, delta: number): Promise<void> {
  if (!delta) return;
  const db = getAdminDb();
  const alvo = normMlb(mlb);
  const estados = await db.collection(COLECAO_TRAVA).get();
  const doc = estados.docs.find((d) => !d.id.startsWith("_") && d.id.split("+").includes(alvo));
  if (!doc) return; // anúncio ainda sem leitura: a primeira rodada só registra
  await db.runTransaction(async (tx) => {
    const s = await tx.get(doc.ref);
    tx.set(doc.ref, { quantidade: Math.max(Number(s.get("quantidade") ?? 0) + delta, 0) }, { merge: true });
  });
}
