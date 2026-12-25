import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getMlAccessToken } from "../token";
import { explicarMudancaNoAnuncio } from "@/lib/ml/trava-devolucao";
import { lerPedidosDeEstoque, quantidadeFinal } from "@/lib/domain/soma-no-anuncio";

const ML_API = "https://api.mercadolibre.com";
export const maxDuration = 60;
const MAX_ANUNCIOS = 40;

/**
 * Acertar a QUANTIDADE DISPONÍVEL de anúncios das agências no Mercado Livre.
 *
 * Nas agências, o "em casa" do Dash é o que o anúncio declara (estoqueForaDoFull):
 * cada venda desconta sozinha no ML. Acertar o número aqui é o que deixa o Dash
 * e o ML sincronizados dali em diante.
 *
 * `modo: "simular"` só lê e diz o que mudaria. `modo: "aplicar"` (só o owner)
 * faz o PUT, relê o anúncio e confere. Anúncio do Full é recusado — lá quem
 * manda no estoque é o centro de distribuição, não o vendedor. Anúncio com
 * variações também (cada variação tem o seu estoque; não chuta a divisão).
 *
 * Cada item traz `quantidade` (o número final) ou `somar` (compra que chegou:
 * a conta sai da leitura feita aqui, na hora de gravar) — ver
 * lib/domain/soma-no-anuncio.ts.
 */

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "editar_estoque" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { modo?: string; itens?: unknown; motivo?: string } | null;
  const modo = corpo?.modo === "aplicar" ? "aplicar" : "simular";
  if (modo === "aplicar" && gate.papel !== "owner") {
    return NextResponse.json({ error: "forbidden", details: "Só o dono altera estoque de anúncio no Mercado Livre." }, { status: 403 });
  }
  const itens = lerPedidosDeEstoque(corpo?.itens, MAX_ANUNCIOS);
  if (!itens.length) return NextResponse.json({ error: "sem_itens" }, { status: 400 });

  const token = await getMlAccessToken().catch(() => null);
  if (!token) return NextResponse.json({ error: "sem_token" }, { status: 400 });
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const ler = async (mlb: string) => {
    const r = await fetchML(`${ML_API}/items/${mlb}?attributes=id,title,available_quantity,status,shipping,variations`, { headers, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
    if (!r || !r.ok) return null;
    return (await r.json()) as { id: string; title?: string; available_quantity?: number; status?: string; shipping?: { logistic_type?: string }; variations?: unknown[] };
  };

  const resultado: { mlb: string; titulo: string; antes: number | null; depois: number | null; acao: "alterar" | "ja-esta" | "recusado"; motivo?: string; resultado?: "ok" | "erro"; erro?: string }[] = [];
  for (const it of itens) {
    const item = await ler(it.mlb);
    if (!item) { resultado.push({ mlb: it.mlb, titulo: "", antes: null, depois: null, acao: "recusado", motivo: "não consegui ler o anúncio no ML" }); continue; }
    // Sem a quantidade na resposta não há em cima do que somar: recusa em vez de contar como zero.
    if (item.available_quantity == null) { resultado.push({ mlb: it.mlb, titulo: String(item.title ?? ""), antes: null, depois: null, acao: "recusado", motivo: "o ML não informou a quantidade do anúncio" }); continue; }
    const antes = Number(item.available_quantity);
    const alvo = quantidadeFinal(it, antes);
    const base = { mlb: it.mlb, titulo: String(item.title ?? ""), antes, depois: alvo };
    if (String(item.shipping?.logistic_type ?? "") === "fulfillment") { resultado.push({ ...base, acao: "recusado", motivo: "anúncio do Full — o estoque é do centro de distribuição" }); continue; }
    if (Array.isArray(item.variations) && item.variations.length > 0) { resultado.push({ ...base, acao: "recusado", motivo: "anúncio com variações — acerte cada variação no ML" }); continue; }
    if (base.antes === alvo) { resultado.push({ ...base, acao: "ja-esta" }); continue; }
    if (modo === "simular") { resultado.push({ ...base, acao: "alterar" }); continue; }

    const put = await fetchML(`${ML_API}/items/${it.mlb}`, {
      method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ available_quantity: alvo }), cache: "no-store",
    }, { maxTentativas: 1 }).catch((e: unknown) => e);
    if (!(put instanceof Response) || !put.ok) {
      const det = put instanceof Response ? await put.text().catch(() => "") : "sem resposta";
      resultado.push({ ...base, acao: "alterar", resultado: "erro", erro: `o ML recusou: ${det.slice(0, 200)}` });
      continue;
    }
    const depois = await ler(it.mlb);
    const ok = depois != null && Number(depois.available_quantity) === alvo;
    // A trava de devolução precisa saber que este aumento foi feito aqui.
    if (ok) await explicarMudancaNoAnuncio(it.mlb, alvo - base.antes).catch((e) => console.error("trava-devolucao", e));
    resultado.push({ ...base, acao: "alterar", resultado: ok ? "ok" : "erro", ...(ok ? {} : { erro: `o ML aceitou, mas o anúncio mostra ${depois?.available_quantity ?? "?"}` }) });
    await getAdminDb().collection("auditLog").doc(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).set({
      acao: "editar", entidade: "anuncio", entidadeId: it.mlb, entidadeLabel: base.titulo.slice(0, 80),
      detalhe: `estoque no ML: ${base.antes} → ${alvo}${corpo?.motivo ? ` (${String(corpo.motivo).slice(0, 120)})` : ""}`,
      por: gate.email, em: Date.now(),
    }).catch(() => {});
  }
  return NextResponse.json({ modo, anuncios: resultado }, { headers: { "Cache-Control": "private, no-store" } });
}
