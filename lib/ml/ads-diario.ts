import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { diaBRDe } from "@/lib/domain/periodo-br";
import { blocosQueFaltam, comTarifas, DIAS_DO_ML, emBlocos, FOLGA_DO_ML, mesesDe, montarDia, precisaLer, semTarifa, type DiaDasCampanhas, type DiaDoAds } from "@/lib/domain/robo/diario";
import { diasEntre } from "@/lib/domain/robo/regras-ads";
import type { AnuncioSnapshot } from "@/lib/domain/snapshot-diff";
import { log } from "@/lib/log";
import { leitorDoAdsPorDia } from "./ads";
import { getValidMlAccessToken } from "./getToken";
import { completarFretesFaltantes, fetchOrdersLive, lerCustosGravados } from "./orders";
import { indexarProdutos, itensVendidos, lerBaixas, lucroAntesDoAds } from "./vendas-por-anuncio";

/**
 * Lê e guarda o diário do Ads (lib/domain/robo/diario.ts), um documento por mês:
 *
 *   ads_diario/2026-10 → { dias: { "2026-10-01": "<o dia em JSON>" }, nomes: { campanha: nome } }
 *
 * Em JSON porque como mapa o Firestore criaria milhares de índices que ninguém usa. Um dia
 * fechado é lido uma vez e relido poucas (RELEITURAS): três meses de história custam quatro
 * leituras de banco, e manter em dia custa uma dúzia de chamadas por dia.
 */
export const COLECAO_DIARIO = "ads_diario";
type Mes = { dias?: Record<string, string>; nomes?: Record<string, string> };
export type Diario = { dias: Record<string, DiaDoAds>; nomes: Record<string, string> };

const lerDia = (json: unknown): DiaDoAds | null => { try { return typeof json === "string" ? (JSON.parse(json) as DiaDoAds) : null; } catch { return null; } };

export async function lerDiario(db: Firestore, de: string, ate: string): Promise<Diario> {
  const snaps = await db.getAll(...mesesDe(de, ate).map((m) => db.collection(COLECAO_DIARIO).doc(m)));
  const saida: Diario = { dias: {}, nomes: {} };
  for (const s of snaps) {
    const mes = (s.data() ?? {}) as Mes;
    Object.assign(saida.nomes, mes.nomes ?? {});
    for (const [dia, json] of Object.entries(mes.dias ?? {})) { const d = dia >= de && dia <= ate ? lerDia(json) : null; if (d) saida.dias[dia] = d; }
  }
  return saida;
}

/** Junta os dias novos nos meses deles. Transação: duas telas completando ao mesmo tempo não se apagam. */
async function guardar(db: Firestore, dias: Record<string, DiaDoAds>, nomes: Record<string, string>) {
  for (const mes of new Set(Object.keys(dias).map((d) => d.slice(0, 7)))) {
    const ref = db.collection(COLECAO_DIARIO).doc(mes);
    await db.runTransaction(async (tx) => {
      const antes = ((await tx.get(ref)).data() ?? {}) as Mes;
      const novos = Object.fromEntries(Object.entries(dias).filter(([d]) => d.startsWith(mes)).map(([d, v]) => [d, JSON.stringify(v)]));
      tx.set(ref, { dias: { ...antes.dias, ...novos }, nomes: { ...antes.nomes, ...nomes } });
    });
  }
}

export type Falha = { dia: string; motivo: string };
type Leitor = (dia: string) => Promise<DiaDasCampanhas>;
type Contexto = { db: Firestore; token: string; lerAds: Leitor; produtos: ReturnType<typeof indexarProdutos>; hoje: string; agora: number };

/** O Ads de um dia. `null` = o ML não guarda mais este dia; falha passageira sobe como erro. */
async function adsDoDia(dia: string, x: Contexto): Promise<DiaDasCampanhas | null> {
  const antigo = diasEntre(dia, x.hoje) > DIAS_DO_ML - FOLGA_DO_ML;
  try {
    const r = await x.lerAds(dia);
    // Fora do prazo ele pode responder tudo zerado em vez de recusar: isso não é um dia sem gasto.
    return antigo && r.campanhas.every((c) => !c.cost && !c.prints) && r.anuncios.every((a) => !a.cost) ? null : r;
  } catch (e) {
    if (antigo && /ml_ads_http_4(?!29)/.test(String(e))) return null;
    throw e;
  }
}

type Bloco = { dias: Record<string, DiaDoAds>; nomes: Record<string, string>; falhas: Falha[] };
const semPedidos = (dias: readonly string[]): Bloco => ({ dias: {}, nomes: {}, falhas: dias.map((dia) => ({ dia, motivo: "o Mercado Livre não devolveu os pedidos" })) });

/** Dias que já estão no diário e só não têm a tarifa: bastam os pedidos. */
async function lerTarifas(dias: string[], guardados: Readonly<Record<string, DiaDoAds>>, token: string): Promise<Bloco> {
  const pedidos = await fetchOrdersLive(token, `${dias[0]}T00:00:00.000-03:00`, `${dias.at(-1)}T23:59:59.999-03:00`);
  if (!pedidos) return semPedidos(dias);
  const vendidos = itensVendidos(pedidos, new Map(), new Map(), new Set(), new Set());
  return { dias: Object.fromEntries(dias.map((dia) => [dia, comTarifas(guardados[dia], vendidos.filter((v) => v.dia === dia).map((v) => ({ mlb: v.mlb, receita: v.receita, tarifa: v.taxaML - v.cupom })))])), nomes: {}, falhas: [] };
}

async function lerBloco(dias: string[], x: Contexto): Promise<Bloco> {
  const de = dias[0], ate = dias.at(-1)!, inicio = `${de}T00:00:00.000-03:00`, fim = `${ate}T23:59:59.999-03:00`;
  const [pedidos, baixas, fotos, ads] = await Promise.all([
    fetchOrdersLive(x.token, inicio, fim),
    lerBaixas(x.db, `${de}T00:00:00.000Z`, `${ate}T23:59:59.999Z`, inicio, fim),
    x.db.getAll(...dias.map((d) => x.db.collection("snapshots_diarios").doc(d))),
    Promise.all(dias.map((d) => adsDoDia(d, x).then((r) => ({ ok: true as const, r }), (e) => ({ ok: false as const, motivo: String(e).slice(0, 160) })))),
  ]);
  if (!pedidos) return semPedidos(dias);

  // Frete e cupom moram nos pedidos gravados. O que faltar é perguntado ao ML: frete zero infla a margem.
  const { frete, cupom } = await lerCustosGravados(x.db, pedidos.map((o) => String(o.order_id ?? "")));
  for (const o of pedidos) {
    const id = String(o.order_id);
    if (o.cupom_vendedor == null && cupom.has(id)) o.cupom_vendedor = cupom.get(id);
    if (o.shipping_cost == null && frete.has(id)) o.shipping_cost = frete.get(id);
  }
  const deVerdade = pedidos.filter((o) => String(o.status) !== "cancelled");
  await completarFretesFaltantes(x.token, deVerdade, 40);

  const { porMlb, porSku } = x.produtos, vendidos = itensVendidos(pedidos, porMlb, porSku, baixas.cancelIds, baixas.devolIds);
  const semFrete = new Map<string, number>();
  for (const o of deVerdade) if (o.shipping_cost == null && String(o.shipping_id ?? "").trim()) { const d = diaBRDe(String(o.date_created)); semFrete.set(d, (semFrete.get(d) ?? 0) + 1); }

  const saida: Record<string, DiaDoAds> = {}, nomes: Record<string, string> = {}, falhas: Falha[] = [];
  dias.forEach((dia, i) => {
    const a = ads[i];
    if (!a.ok) { falhas.push({ dia, motivo: a.motivo }); return; }
    for (const c of a.r?.campanhas ?? []) if (c.nome) nomes[c.id] = c.nome.trim();
    saida[dia] = montarDia({
      em: x.agora, ads: a.r, fotos: (fotos[i].data()?.anuncios as AnuncioSnapshot[] | undefined) ?? [], semFrete: semFrete.get(dia),
      vendas: vendidos.filter((v) => v.dia === dia).map((v) => ({ mlb: v.mlb, produtoId: v.produtoId, receita: v.receita, unidades: v.unidades, lucro: lucroAntesDoAds(v), tarifa: v.taxaML - v.cupom })),
    });
  });
  return { dias: saida, nomes, falhas };
}

/** Quantas sequências de dias são lidas ao mesmo tempo. Mais que isto e o ML começa a recusar. */
const JUNTOS = 2;

/** Lê o que falta desde `de`, do mais novo para o mais antigo, até acabar ou até `prazoMs`. */
export async function completarDiario(db: Firestore, { de, hoje, prazoMs = 40_000, agora = Date.now() }: { de: string; hoje: string; prazoMs?: number; agora?: number }): Promise<{ lidos: number; faltam: number; falhas: Falha[] }> {
  const comeco = Date.now(), { dias: guardados } = await lerDiario(db, de, hoje), inteiros = blocosQueFaltam(de, hoje, guardados);
  const soTarifa = emBlocos(de, hoje, (dia) => semTarifa(guardados[dia]) && !precisaLer(dia, hoje, guardados[dia])), total = [...inteiros, ...soTarifa].flat().length;
  if (!total) return { lidos: 0, faltam: 0, falhas: [] };

  const token = await getValidMlAccessToken(), falhas: Falha[] = [], ler: (() => Promise<Bloco>)[] = [];
  if (inteiros.length) {
    const [lerAds, estoque] = await Promise.all([leitorDoAdsPorDia(), db.collection("estoque").get()]), x: Contexto = { db, token, lerAds, produtos: indexarProdutos(estoque.docs), hoje, agora };
    ler.push(...inteiros.map((b) => () => lerBloco(b, x)));
  }
  ler.push(...soTarifa.map((b) => () => lerTarifas(b, guardados, token)));
  let lidos = 0;
  while (ler.length && Date.now() - comeco < prazoMs) {
    const prontos = await Promise.all(ler.splice(0, JUNTOS).map((f) => f()));
    for (const p of prontos) {
      if (Object.keys(p.dias).length) await guardar(db, p.dias, p.nomes);
      lidos += Object.keys(p.dias).length; falhas.push(...p.falhas);
    }
  }
  if (falhas.length) log.error("robo", { mensagem: "o diário do Ads não leu alguns dias", erro: `${falhas.length} dias: ${falhas[0].motivo}` });
  return { lidos, faltam: total - lidos, falhas };
}
