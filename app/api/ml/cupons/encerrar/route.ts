import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";

export const maxDuration = 30;

const ML_API = "https://api.mercadolibre.com";
const CONSULTA = "promotion_type=SELLER_COUPON_CAMPAIGN&app_version=v2";

/**
 * Encerra um cupom do vendedor no Mercado Livre. Só administrador, e só quando
 * o código E o nome batem com o que o ML responde na hora: um código trocado
 * não derruba outra campanha. POST { campanha: "C-MLB…", nome }.
 */
export async function POST(req: Request) {
  const gate = await requireAccess(req, { adminOnly: true });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { campanha?: unknown; nome?: unknown } | null;
  const campanha = String(corpo?.campanha ?? "");
  const nome = String(corpo?.nome ?? "").trim();
  if (!/^C-ML[A-Z]\d{3,15}$/.test(campanha) || !nome) return NextResponse.json({ error: "dados_invalidos" }, { status: 400 });

  const token = await getValidMlAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "sem_token" }, { status: 400 });
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const url = `${ML_API}/seller-promotions/promotions/${campanha}?${CONSULTA}`;
  const ler = async () => {
    const r = await fetchML(url, { headers, cache: "no-store" }, { maxTentativas: 2 });
    return { http: r.status, corpo: (await r.json().catch(() => null)) as { type?: string; name?: string; status?: string; used_coupons?: number; remaining_budget?: number } | null };
  };

  const antes = await ler();
  if (antes.corpo?.type !== "SELLER_COUPON_CAMPAIGN" || antes.corpo.name !== nome) {
    return NextResponse.json({ error: "campanha_nao_confere", antes }, { status: 409 });
  }
  const r = await fetchML(url, { method: "DELETE", headers, cache: "no-store" }, { maxTentativas: 1 });
  const resposta = (await r.text().catch(() => "")).slice(0, 600);
  const depois = await ler();
  await getAdminDb().collection("auditLog").doc(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "editar", entidade: "anuncio", entidadeId: campanha, entidadeLabel: nome.slice(0, 80),
    detalhe: `encerrar cupom do vendedor: ML respondeu ${r.status}; situação depois: ${depois.corpo?.status ?? depois.http}`,
    por: gate.email.toLowerCase(), em: Date.now(),
  }).catch(() => {});
  return NextResponse.json({ ok: r.ok, http: r.status, resposta, antes, depois }, { status: r.ok ? 200 : 502, headers: { "Cache-Control": "private, no-store" } });
}
