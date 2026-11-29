import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { fetchShippingCost } from "@/lib/ml/orders";
import { cupomDoPagamento, type EncargoDoPagamento } from "@/lib/domain/cupom-vendedor";

/**
 * Os dois custos que não vêm no pedido: o frete do vendedor (API de envios) e
 * o cupom cobrado dele (Mercado Pago). Gravados em `ml_orders` assim que a
 * venda chega — sem isto a venda recente aparecia na aba Pedidos com o frete
 * zerado até a próxima sincronização.
 */

const ML_API = "https://api.mercadolibre.com";
const MP_API = "https://api.mercadopago.com";
/** A mesma versão da regra de frete que o sync grava (lib/ml/sync.ts). */
const REGRA_DO_FRETE = 2;

type Pagamento = { id?: number | string; status?: string };

/** `null` = não deu pra ler (tentar de novo depois); zero = lido, sem cupom. */
export async function lerCupomNoMP(token: string, pagamentos: readonly Pagamento[]): Promise<number | null> {
  const ids = pagamentos.filter((p) => p.status !== "rejected" && p.status !== "cancelled").map((p) => String(p.id ?? "")).filter(Boolean);
  if (!ids.length) return null;
  let soma = 0;
  for (const id of ids) {
    const r = await fetchML(`${MP_API}/v1/payments/${id}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
    if (!r?.ok) return null;
    soma += cupomDoPagamento(((await r.json()) as { charges_details?: EncargoDoPagamento[] }).charges_details);
  }
  return Math.round(soma * 100) / 100;
}

/**
 * Completa no documento do pedido o frete e o cupom que ainda faltam.
 * `pedido` é o retrato do ML quando quem chama já o tem; senão é buscado.
 * Devolve o que gravou.
 */
export async function completarCustosDoPedido(
  token: string,
  orderId: string,
  pedido?: Record<string, unknown> | null,
): Promise<Record<string, number>> {
  const ref = getAdminDb().collection("ml_orders").doc(orderId);
  const snap = await ref.get();
  if (!snap.exists) return {};
  const faltaCupom = typeof snap.get("cupom_vendedor") !== "number";
  const envio = String(snap.get("shipping_id") ?? "").trim();
  const faltaFrete = typeof snap.get("shipping_cost") !== "number" && !!envio;
  const gravar: Record<string, number> = {};

  if (faltaFrete) {
    const frete = await fetchShippingCost(token, envio);
    if (frete != null) { gravar.shipping_cost = frete; gravar.freteRegra = REGRA_DO_FRETE; }
  }
  if (faltaCupom) {
    let o = pedido ?? null;
    if (!o) {
      const r = await fetchML(`${ML_API}/orders/${orderId}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
      o = r?.ok ? ((await r.json()) as Record<string, unknown>) : null;
    }
    const cupom = o ? await lerCupomNoMP(token, (o.payments as Pagamento[] | undefined) ?? []) : null;
    if (cupom != null) gravar.cupom_vendedor = cupom;
  }
  if (Object.keys(gravar).length) await ref.set(gravar, { merge: true });
  return gravar;
}

/** Em lote, com pouca concorrência e teto de tempo. */
export async function completarCustosEmLote(token: string, ids: readonly string[], orcamentoMs = 25_000): Promise<{ feitos: number; gravados: Map<string, Record<string, number>> }> {
  const inicio = Date.now();
  const gravados = new Map<string, Record<string, number>>();
  let i = 0;
  let feitos = 0;
  await Promise.all(Array.from({ length: Math.min(5, ids.length) }, async () => {
    while (i < ids.length && Date.now() - inicio < orcamentoMs) {
      const id = ids[i++];
      const g = await completarCustosDoPedido(token, id).catch(() => ({} as Record<string, number>));
      if (Object.keys(g).length) { gravados.set(id, g); feitos++; }
    }
  }));
  return { feitos, gravados };
}
