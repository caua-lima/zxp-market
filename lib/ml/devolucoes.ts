import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { sellerIdAtual } from "@/lib/ml/vendedor";
import { diaBRDe } from "@/lib/domain/periodo-br";
import { custoNaData, type CustoFaixa } from "@/lib/domain/types";
import {
  classificar, limitarAoVendido, resultadoDoCaso, resumir, somarDinheiro,
  type Categoria, type Dinheiro, type Pagamento, type Resumo,
} from "@/lib/domain/devolucoes-custos";

/**
 * O lado do servidor da aba Devoluções — regras em lib/domain/devolucoes-custos.ts.
 *
 * Casos = pedidos cancelados (menos separação de pacote), pedidos com
 * reembolso e pedidos com reclamação. Pra cada um que mexeu com dinheiro ou
 * saiu de casa, lê o pagamento no Mercado Pago (e o frete de volta, se houve
 * envio de devolução) e grava em `devolucoes_ml`. Caso já decidido e com mais
 * de 10 dias não é relido.
 */
export const COLECAO_CASOS = "devolucoes_ml";
const ML_API = "https://api.mercadolibre.com";
const MP_API = "https://api.mercadopago.com";
const SAIU = new Set(["shipped", "delivered", "not_delivered"]);
const RELER_APOS_MS = 6 * 3600 * 1000;
const FINAL_APOS_DIAS = 10;

export type Caso = {
  orderId: string;
  data: string;
  canal: "full" | "agencias";
  produto: string;
  unidades: number;
  categoria: Categoria;
  motivo: string;
  decisaoML: string;
  statusPedido: string;
  /** Status gravado no Dash quando o caso foi lido — é com ele que se sabe se o pedido mudou. */
  statusBase: string;
  dinheiro: Dinheiro;
  freteDeVolta: number;
  cmv: number;
  avariado: boolean;
  vendaContadaNoDre: boolean;
  claimId: string | null;
  claimAberta: boolean;
  lidoEm: number;
};

type ReclamacaoML = { id: number; type?: string; status?: string; resource?: string; resource_id?: number; reason_id?: string; date_created?: string; resolution?: { reason?: string } | null };
type Doc = FirebaseFirestore.DocumentData;

const ZERO: Dinheiro = { vendido: 0, reembolsadoDeVoce: 0, cobertoPeloML: 0, encargosRetidos: 0, encargosDevolvidos: 0, freteRetido: 0 };

/** Motivo da reclamação pelo prefixo do código do ML. */
function motivoDe(codigo: string): string {
  if (codigo.startsWith("PNR")) return "Não recebeu o produto";
  if (codigo.startsWith("PDD")) return "Problema com o produto";
  if (codigo.startsWith("CS")) return "Compra cancelada";
  return codigo || "";
}

async function lerReclamacoes(headers: Record<string, string>, desdeDia: string): Promise<ReclamacaoML[]> {
  const seller = await sellerIdAtual();
  const todas: ReclamacaoML[] = [];
  for (let offset = 0; offset < 500; offset += 50) {
    // O ML exige um filtro; sem ele a busca responde 400 (descoberto em 29/11/2026).
    const r = await fetchML(`${ML_API}/post-purchase/v1/claims/search?player_role=respondent&player_user_id=${seller}&sort=date_created:desc&range=date_created:after:${desdeDia}T00:00:00.000-03:00&limit=50&offset=${offset}`, { headers, cache: "no-store" });
    if (!r.ok) throw new Error(`reclamações: o ML respondeu ${r.status}`);
    const j = (await r.json()) as { data?: ReclamacaoML[]; paging?: { total?: number } };
    const lote = j.data ?? [];
    todas.push(...lote);
    if (lote.length < 50 || todas.length >= Number(j.paging?.total ?? 0)) break;
  }
  return todas;
}

async function lerPagamentos(headers: Record<string, string>, orderId: string): Promise<{ pagamentos: Pagamento[]; status: string } | null> {
  const r = await fetchML(`${ML_API}/orders/${orderId}`, { headers, cache: "no-store" });
  if (!r.ok) return null;
  const pedido = (await r.json()) as { status?: string; payments?: { id?: number }[] };
  const pagamentos: Pagamento[] = [];
  for (const p of (pedido.payments ?? []).slice(0, 4)) {
    const rp = await fetchML(`${MP_API}/v1/payments/${p.id}`, { headers, cache: "no-store" });
    if (!rp.ok) return null; // sem o dinheiro não há conta: tenta de novo depois
    const b = (await rp.json()) as {
      status?: string; transaction_amount?: number;
      charges_details?: { name?: string; amounts?: { original?: number; refunded?: number }; accounts?: { from?: string } }[];
      refunds?: { amount?: number; metadata?: { status_detail?: string | null; reason?: string } | null; status?: string }[];
    };
    pagamentos.push({
      status: String(b.status ?? ""),
      valor: Number(b.transaction_amount ?? 0),
      // Só o que sai do vendedor ("collector"); taxa paga pelo comprador não é custo seu.
      encargos: (b.charges_details ?? []).filter((c) => c.accounts?.from === "collector").map((c) => ({ nome: String(c.name ?? ""), valor: Number(c.amounts?.original ?? 0), devolvido: Number(c.amounts?.refunded ?? 0) })),
      reembolsos: (b.refunds ?? []).filter((x) => x.status == null || x.status === "approved").map((x) => ({ valor: Number(x.amount ?? 0), detalhe: String(x.metadata?.status_detail ?? x.metadata?.reason ?? "") })),
    });
  }
  return { pagamentos, status: String(pedido.status ?? "") };
}

/** Frete de volta: só quando existe envio de devolução (sem ele o ML devolve só uma cotação). */
async function lerDevolucao(headers: Record<string, string>, claimId: number): Promise<{ temEnvio: boolean; frete: number }> {
  const r = await fetchML(`${ML_API}/post-purchase/v2/claims/${claimId}/returns`, { headers, cache: "no-store" }, { maxTentativas: 1 }).catch(() => null);
  if (!r?.ok) return { temEnvio: false, frete: 0 };
  const j = (await r.json()) as { status?: string; shipments?: { type?: string; status?: string }[] };
  const temEnvio = j.status !== "cancelled" && (j.shipments ?? []).some((s) => String(s.type ?? "").startsWith("return") && !["cancelled", "pending"].includes(String(s.status ?? "")));
  if (!temEnvio) return { temEnvio: false, frete: 0 };
  const rc = await fetchML(`${ML_API}/post-purchase/v1/claims/${claimId}/charges/return-cost`, { headers, cache: "no-store" }, { maxTentativas: 1 }).catch(() => null);
  const custo = rc?.ok ? Number(((await rc.json()) as { amount?: number }).amount ?? 0) : 0;
  return { temEnvio: true, frete: custo };
}

async function mapaDeCusto() {
  const snap = await getAdminDb().collection("estoque").get();
  const porMlb = new Map<string, Doc>();
  for (const d of snap.docs) {
    const p = d.data();
    const lista: unknown[] = Array.isArray(p.mlbs) && p.mlbs.length ? p.mlbs : p.mlb ? [p.mlb] : [];
    for (const m of lista) { const n = String(m).toUpperCase().replace(/^(?!MLB)/, "MLB"); if (!porMlb.has(n)) porMlb.set(n, p); }
  }
  return (itens: { item_id?: string; quantity?: number }[], dia: string) => itens.reduce((s, it) => {
    const p = porMlb.get(String(it.item_id ?? "").toUpperCase());
    if (!p) return s;
    return s + custoNaData({ custoMedio: Number(p.custoMedio ?? p.custo ?? 0), custoMedioFaixas: p.custoMedioFaixas as CustoFaixa[] | undefined }, dia) * Number(it.quantity ?? 0);
  }, 0);
}

/** Pedidos do período (folga de um dia nas bordas; o dia BR decide). */
async function pedidosDoPeriodo(from: string, to: string): Promise<{ id: string; d: Doc; dia: string }[]> {
  const um = (s: string, n: number) => new Date(Date.parse(`${s}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const snap = await getAdminDb().collection("ml_orders").where("date_created", ">=", um(from, -1)).where("date_created", "<=", `${um(to, 1)}~`).get();
  return snap.docs.map((x) => ({ id: x.id, d: x.data(), dia: diaBRDe(String(x.get("date_created") ?? "")) })).filter((x) => x.dia >= from && x.dia <= to);
}

export type ResultadoSync = { lidos: number; pendentes: number; casos: number; avisos: string[] };

export async function sincronizarCasos(from: string, to: string, limite = 25): Promise<ResultadoSync> {
  const db = getAdminDb();
  const token = await getValidMlAccessToken();
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json", "x-format-new": "true" };
  const avisos: string[] = [];
  const [pedidos, reclamacoes, custo, gravados] = await Promise.all([
    pedidosDoPeriodo(from, to),
    lerReclamacoes(headers, from).catch((e) => { avisos.push(String(e instanceof Error ? e.message : e)); return [] as ReclamacaoML[]; }),
    mapaDeCusto(),
    db.collection(COLECAO_CASOS).where("data", ">=", from).where("data", "<=", to).get(),
  ]);

  const porEnvio = new Map<string, string>();
  for (const p of pedidos) if (p.d.shipping_id) porEnvio.set(String(p.d.shipping_id), p.id);
  const claimDo = new Map<string, ReclamacaoML>();
  for (const c of reclamacoes) {
    const alvo = c.resource === "shipment" ? porEnvio.get(String(c.resource_id)) : String(c.resource_id);
    // A mais recente manda (a lista vem da mais nova pra mais antiga).
    if (alvo && !claimDo.has(alvo)) claimDo.set(alvo, c);
  }

  const anterior = new Map(gravados.docs.map((x) => [x.id, x.data() as Caso]));
  // Avaria que a trava registrou na chegada antes de o caso existir (marcarAvariadoNaChegada).
  const avarias = ((await db.collection(COLECAO_CASOS).doc(DOC_AVARIAS).get()).data() ?? {}) as Record<string, unknown>;
  const agora = Date.now();
  const candidatos = pedidos.filter(({ id, d }) => {
    if (String(d.motivo_cancelamento ?? "") === "pack_splitted") return false;
    const st = String(d.status ?? "");
    return st === "cancelled" || st === "partially_refunded" || claimDo.has(id);
  });

  let lidos = 0;
  let pendentes = 0;
  let casos = 0;
  for (const { id, d, dia } of candidatos) {
    const antes = anterior.get(id);
    const claim = claimDo.get(id) ?? null;
    const envio = String(d.shipping_status ?? "");
    const preEnvio = String(d.status) === "cancelled" && !claim && !SAIU.has(envio);
    if (antes) {
      casos += 1;
      const final = !antes.claimAberta && agora - Date.parse(`${antes.data}T12:00:00Z`) > FINAL_APOS_DIAS * 86400000;
      const mudou = antes.statusBase !== String(d.status ?? "") || antes.claimId !== (claim ? String(claim.id) : antes.claimId);
      if (!mudou && (final || agora - antes.lidoEm < RELER_APOS_MS)) continue;
    }
    // Cancelado antes de sair: não precisa perguntar nada ao ML.
    if (!preEnvio && lidos >= limite) { pendentes += 1; continue; }

    let dinheiro = ZERO;
    let freteDeVolta = 0;
    let temEnvio = false;
    let statusPedido = String(d.status ?? "");
    if (!preEnvio) {
      lidos += 1;
      const pg = await lerPagamentos(headers, id).catch(() => null);
      if (!pg) { pendentes += 1; avisos.push(`não li o pagamento do pedido ${id}`); continue; }
      dinheiro = somarDinheiro(pg.pagamentos);
      statusPedido = pg.status || statusPedido;
      if (claim) { const dev = await lerDevolucao(headers, claim.id); temEnvio = dev.temEnvio; freteDeVolta = dev.frete; }
    }
    const categoria = classificar({
      statusDoPedido: statusPedido, motivoCancelamento: d.motivo_cancelamento ?? null, envio,
      reclamacao: claim ? { tipo: String(claim.type ?? ""), status: String(claim.status ?? ""), resolucao: claim.resolution?.reason ?? null } : null,
      temEnvioDeVolta: temEnvio, dinheiro,
    });
    const ref = db.collection(COLECAO_CASOS).doc(id);
    if (!categoria) { if (antes) await ref.delete(); continue; }
    const itens = (Array.isArray(d.items) ? d.items : []) as { item_id?: string; quantity?: number; title?: string }[];
    const caso: Caso = {
      orderId: id, data: dia,
      canal: String(d.logistic_type ?? "") === "fulfillment" ? "full" : "agencias",
      produto: itens.map((i) => i.title).filter(Boolean).join(", ").slice(0, 160),
      unidades: itens.reduce((s, i) => s + Number(i.quantity ?? 0), 0),
      categoria,
      motivo: claim ? motivoDe(String(claim.reason_id ?? "")) : String(d.motivo_cancelamento ?? ""),
      decisaoML: String(claim?.resolution?.reason ?? ""),
      statusPedido,
      statusBase: String(d.status ?? ""),
      dinheiro, freteDeVolta,
      cmv: Math.round(custo(itens, dia) * 100) / 100,
      avariado: antes?.avariado ?? Number(avarias[id] ?? 0) > 0,
      vendaContadaNoDre: !["cancelled", "invalid"].includes(String(d.status ?? "")),
      claimId: claim ? String(claim.id) : antes?.claimId ?? null,
      claimAberta: !!claim && claim.status !== "closed",
      lidoEm: agora,
    };
    await ref.set(caso);
    if (!antes) casos += 1;
  }
  await db.collection(COLECAO_CASOS).doc(`_sync_${from}_${to}`).set({ em: agora, pendentes, avisos: avisos.slice(0, 5) });
  return { lidos, pendentes, casos, avisos };
}

export type CasoComResultado = Caso & { custoDeFreteETarifa: number; custoDoProduto: number; ajusteNoDre: number };

export type RelatorioDeDevolucoes = { casos: CasoComResultado[]; resumo: Resumo; base: { pedidos: number; entregues: number; separacoes: number }; sync: { em: number; pendentes: number; avisos: string[] } | null };

export async function relatorioDeDevolucoes(from: string, to: string): Promise<RelatorioDeDevolucoes> {
  const db = getAdminDb();
  const [snap, pedidos, sync] = await Promise.all([
    db.collection(COLECAO_CASOS).where("data", ">=", from).where("data", "<=", to).get(),
    pedidosDoPeriodo(from, to),
    db.collection(COLECAO_CASOS).doc(`_sync_${from}_${to}`).get(),
  ]);
  const casos: CasoComResultado[] = snap.docs.map((x) => x.data() as Caso).map((c) => ({ ...c, dinheiro: limitarAoVendido(c.dinheiro) })).map((c) => ({
    ...c,
    ...resultadoDoCaso({ categoria: c.categoria, dinheiro: c.dinheiro, freteDeVolta: c.freteDeVolta, cmv: c.cmv, avariado: c.avariado, vendaContadaNoDre: c.vendaContadaNoDre }),
    reembolsadoDeVoce: c.dinheiro.reembolsadoDeVoce,
    cobertoPeloML: c.dinheiro.cobertoPeloML,
  })).sort((a, b) => b.data.localeCompare(a.data));

  // Base das taxas: separação de pacote não é pedido a mais.
  const validos = pedidos.filter((p) => String(p.d.motivo_cancelamento ?? "") !== "pack_splitted");
  const entregues = validos.filter((p) => String(p.d.shipping_status ?? "") === "delivered" || !!p.d.date_delivered).length;
  const resumo = resumir(casos.map((c) => ({ ...c, reembolsadoDeVoce: c.dinheiro.reembolsadoDeVoce, cobertoPeloML: c.dinheiro.cobertoPeloML })), { entregues, pedidos: validos.length });
  return {
    casos, resumo,
    base: { pedidos: validos.length, entregues, separacoes: pedidos.length - validos.length },
    sync: sync.exists ? (sync.data() as { em: number; pendentes: number; avisos: string[] }) : null,
  };
}

export async function marcarAvariado(orderId: string, avariado: boolean): Promise<boolean> {
  const ref = getAdminDb().collection(COLECAO_CASOS).doc(orderId);
  if (!(await ref.get()).exists) return false;
  await ref.set({ avariado }, { merge: true });
  return true;
}

/**
 * Pedidos que chegaram avariados antes de existir o caso na aba Devoluções:
 * um documento só, `{ [pedido]: quando }` (0 = desfeito). O caso nasce com a
 * avaria (sincronizarCasos) e, dali em diante, vale o que estiver nele.
 */
export const DOC_AVARIAS = "_avarias_na_chegada";

/**
 * A devolução chegou com problema (lib/ml/trava-devolucao.ts): o custo do
 * produto entra no DRE como perda. Caso já lido → marca nele; senão, fica
 * anotado pro caso nascer marcado.
 */
export async function marcarAvariadoNaChegada(orderId: string): Promise<"caso" | "anotado"> {
  const db = getAdminDb();
  await db.collection(COLECAO_CASOS).doc(DOC_AVARIAS).set({ [orderId]: Date.now() }, { merge: true });
  return (await marcarAvariado(orderId, true)) ? "caso" : "anotado";
}

/** O dono disse que chegou boa ("Chegou mesmo assim"): desfaz a avaria da chegada. */
export async function desfazerAvariaNaChegada(orderId: string): Promise<void> {
  const db = getAdminDb();
  await db.collection(COLECAO_CASOS).doc(DOC_AVARIAS).set({ [orderId]: 0 }, { merge: true });
  await marcarAvariado(orderId, false);
}
