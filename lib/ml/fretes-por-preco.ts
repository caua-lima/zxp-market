import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { juntarPontos, pontosDeFrete, type PedidoParaFrete, type PontoDeFrete } from "@/lib/domain/frete-real";
import { somarDias } from "@/lib/domain/periodos";

/**
 * O frete pago em cada preço, por anúncio, nos últimos 30 dias de pedidos.
 *
 * Fica guardado já resumido, um pedaço por dia: cada dia é lido uma vez só na vida, então
 * a conta diária é a de UM dia de pedidos, e não os 30 toda vez que alguém pergunta.
 */
const COLECAO = "robo_config", DOC = "fretes";
const DIAS = 30;
/** O frete do pedido novo ainda pode mudar no ML: o dia só entra depois de fechado. */
const ESPERA = 2;
const NA_MEMORIA = 60 * 60_000;

type PorAnuncio = Record<string, PontoDeFrete[]>;
type PorDia = Record<string, PorAnuncio>;
const cache = new Map<string, { em: number; hoje: string; mapa: PorAnuncio }>();

/** Texto, porque o Firestore não guarda lista dentro de lista. */
const lerGuardado = (v: unknown): PorDia => { try { const j = JSON.parse(String(v ?? "{}")); return j && typeof j === "object" ? (j as PorDia) : {}; } catch { return {}; } };

export async function fretesPorPreco(db: Firestore, chave: string, hoje: string, agora: number): Promise<PorAnuncio> {
  const tem = cache.get(chave);
  if (tem && tem.hoje === hoje && agora - tem.em < NA_MEMORIA) return tem.mapa;

  const ref = db.collection(COLECAO).doc(DOC), guardado = lerGuardado((await ref.get()).data()?.dias);
  const janela = Array.from({ length: DIAS }, (_, i) => somarDias(hoje, i - DIAS - ESPERA + 1)), faltam = janela.filter((d) => !guardado[d]);
  const dias: PorDia = Object.fromEntries(janela.filter((d) => guardado[d]).map((d) => [d, guardado[d]]));

  if (faltam.length) {
    // Os dias que faltam são quase sempre seguidos: uma busca só, do primeiro ao último.
    const snap = await db.collection("ml_orders").where("date_created", ">=", faltam[0]).where("date_created", "<=", `${faltam[faltam.length - 1]}~`).get();
    const porDia = new Map<string, PedidoParaFrete[]>(faltam.map((d) => [d, []]));
    for (const d of snap.docs) { const p = d.data(); porDia.get(String(p.date_created ?? "").slice(0, 10))?.push(p as PedidoParaFrete); }
    for (const [dia, pedidos] of porDia) dias[dia] = pontosDeFrete(pedidos);
    await ref.set({ dias: JSON.stringify(dias), em: agora }).catch(() => {});
  }

  const mlbs = [...new Set(Object.values(dias).flatMap((d) => Object.keys(d)))];
  const mapa = Object.fromEntries(mlbs.map((m) => [m, juntarPontos(Object.values(dias).map((d) => d[m]))]));
  cache.set(chave, { em: agora, hoje, mapa });
  return mapa;
}

export const esquecerFretes = () => cache.clear();
