import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { completarCustosEmLote } from "@/lib/ml/custos-do-pedido";
import { inicioDaBusca } from "@/lib/ml/orders";

export const maxDuration = 60;

/**
 * Preenche o cupom (e o frete que faltar) dos pedidos JÁ gravados, em lotes:
 * repetir enquanto `restantes` > 0. POST { from, to }.
 */
export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_financeiro" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { from?: unknown; to?: unknown } | null;
  const from = String(corpo?.from ?? "");
  const to = String(corpo?.to ?? "");
  const DATA = /^\d{4}-\d{2}-\d{2}$/;
  if (!DATA.test(from) || !DATA.test(to) || from > to) return NextResponse.json({ error: "periodo_invalido" }, { status: 400 });

  const snap = await getAdminDb().collection("ml_orders")
    .where("date_created", ">=", inicioDaBusca(from, from)).where("date_created", "<=", `${to}T23:59:59.999-03:00`).get();
  const faltando = snap.docs
    .filter((d) => typeof d.get("cupom_vendedor") !== "number" && !/cancel|invalid/.test(String(d.get("status") ?? "")))
    .map((d) => d.id);
  const token = await getValidMlAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "sem_token" }, { status: 400 });
  const r = await completarCustosEmLote(token, faltando.slice(0, 150), 40_000);
  let cupons = 0;
  let comCupom = 0;
  for (const g of r.gravados.values()) if (g.cupom_vendedor > 0) { cupons += g.cupom_vendedor; comCupom++; }
  return NextResponse.json(
    { pedidos: snap.size, faltavam: faltando.length, gravados: r.feitos, comCupom, somaCupons: Math.round(cupons * 100) / 100, restantes: faltando.length - r.feitos },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
