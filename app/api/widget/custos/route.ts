import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { comTenant } from "@/lib/firebase/contexto-tenant";
import { acessoDoWidget } from "@/lib/widget-acesso";
import { requireAccess } from "@/lib/api-auth";
import { metaMargemAtual } from "@/lib/ml/notificar-venda";
import { codigosDeFamilia } from "@/lib/ml/codigos-de-familia";
import { custoNaData, impostoNaData, type CustoFaixa, type ImpostoFaixa } from "@/lib/domain/types";
import { freteRealPorAnuncio, type FreteReal, type PedidoParaFrete } from "@/lib/domain/frete-real";

/**
 * Custo e imposto VIGENTES HOJE por anúncio (MLB), pra extensão do Chrome
 * mostrar a margem de cada promoção dentro da página de promoções do ML
 * (extensao-vigia-full/promocoes.js). Mesmo código secreto da vigia, sem
 * sessão.
 *
 * Custo = custoNaData (a mesma faixa de vigência que o Dashboard, a DRE e o
 * lucro por anúncio usam); imposto = impostoNaData. Produto sem custo
 * cadastrado volta com custo 0 — a extensão diz "sem custo no Estoque" em vez
 * de mostrar margem de 100%.
 */
/**
 * Frete real por anúncio (lib/domain/frete-real.ts): a página de promoções do
 * ML desconta, nos anúncios com frete grátis oferecido, um envio maior do que o
 * vendedor paga (Sertanejo: 16,45 na página, 9,15 nos pedidos). A extensão usa
 * este número no lugar do da página quando a diferença é grande.
 *
 * Lê 30 dias de pedidos — muitas leituras pra cada chamada da extensão (de 10
 * em 10 min) —, então fica em memória por 6 h, por empresa.
 */
const DIAS_FRETE = 30;
const VALIDADE_FRETE_MS = 6 * 3600 * 1000;
const cacheFrete = new Map<string, { em: number; mapa: Record<string, FreteReal> }>();

async function freteReal(db: FirebaseFirestore.Firestore, chave: string, grupos: string[][]): Promise<Record<string, FreteReal>> {
  const hit = cacheFrete.get(chave);
  if (hit && Date.now() - hit.em < VALIDADE_FRETE_MS) return hit.mapa;
  const desde = new Date(Date.now() - DIAS_FRETE * 86400000).toISOString().slice(0, 10);
  const snap = await db.collection("ml_orders").where("date_created", ">=", desde).get();
  const mapa = freteRealPorAnuncio(snap.docs.map((d) => d.data() as PedidoParaFrete), grupos);
  cacheFrete.set(chave, { em: Date.now(), mapa });
  return mapa;
}

const nao = () => NextResponse.json({ error: "nao_autorizado" }, { status: 401, headers: { "Cache-Control": "no-store" } });
const normMlb = (s: unknown) => {
  const up = String(s ?? "").trim().toUpperCase();
  return up ? (up.startsWith("MLB") ? up : `MLB${up}`) : "";
};

export async function GET(req: Request) {
  /**
   * Código da vigia (extensão) OU sessão de quem vê o financeiro (custo é
   * dado financeiro). A sessão serve pra conferir a margem sem gerar outro
   * código — gerar revoga os antigos.
   */
  const t = new URL(req.url).searchParams.get("t");
  let dono: { tenantId: string | null } | null = t ? await acessoDoWidget(t) : null;
  if (!t) {
    const gate = await requireAccess(req, { capacidade: "ver_financeiro" });
    if (gate instanceof NextResponse) return gate;
    dono = { tenantId: gate.tenantId ?? null };
  }
  if (!dono) return nao();
  const corpo = await (dono.tenantId ? (f: () => Promise<unknown>) => comTenant(dono.tenantId!, f) : (f: () => Promise<unknown>) => f())(async () => {
    const db = getAdminDb();
    const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
    const [snap, meta] = await Promise.all([db.collection("estoque").get(), metaMargemAtual(db)]);
    const itens: Record<string, { nome: string; sku: string; custo: number; impostoPct: number; freteReal?: number; fretePedidos?: number }> = {};
    const grupos: string[][] = [];
    for (const d of snap.docs) {
      const p = d.data();
      if (p.ativo === false) continue;
      const prod = {
        custoMedio: Number(p.custoMedio ?? p.custo ?? 0),
        custoMedioFaixas: Array.isArray(p.custoMedioFaixas) ? (p.custoMedioFaixas as CustoFaixa[]) : undefined,
        imposto: p.imposto ?? 0,
        impostoFaixas: Array.isArray(p.impostoFaixas) ? (p.impostoFaixas as ImpostoFaixa[]) : undefined,
      };
      const lista: unknown[] = Array.isArray(p.mlbs) && p.mlbs.length ? p.mlbs : p.mlb ? [p.mlb] : [];
      grupos.push(lista.map(normMlb).filter(Boolean));
      for (const m of lista) {
        const mlb = normMlb(m);
        if (!mlb || itens[mlb]) continue; // o primeiro cadastro ativo do MLB manda
        itens[mlb] = {
          nome: String(p.name ?? ""), sku: String(p.sku ?? ""),
          custo: Math.round(custoNaData(prod, hoje) * 10000) / 10000,
          impostoPct: impostoNaData(prod, hoje),
        };
      }
    }
    // Frete real: falhou, a extensão segue com o número da página do ML.
    const fretes = await freteReal(db, dono!.tenantId ?? "raiz", grupos).catch(() => ({} as Record<string, FreteReal>));
    for (const [mlb, f] of Object.entries(fretes)) {
      if (itens[mlb]) itens[mlb] = { ...itens[mlb], freteReal: f.frete, fretePedidos: f.pedidos };
    }
    // Linha agrupada de variações na página de promoções mostra o código da família, não o MLB.
    const familias = await codigosDeFamilia(Object.keys(itens));
    for (const [mlb, familia] of Object.entries(familias)) if (itens[mlb] && !itens[familia]) itens[familia] = itens[mlb];
    return { itens, metaMargem: meta ?? 10, em: Date.now() };
  });
  return NextResponse.json(corpo, { headers: { "Cache-Control": "no-store" } });
}
