import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { marcarAvariado, relatorioDeDevolucoes, sincronizarCasos } from "@/lib/ml/devolucoes";

export const maxDuration = 60;

/**
 * Aba Devoluções e a linha de devoluções do DRE (lib/ml/devolucoes.ts).
 * GET ?from&to: o relatório do período. POST { acao: "sincronizar", from, to }
 * busca no ML (em lotes; repetir enquanto houver pendentes) ou
 * { acao: "avariado", orderId, avariado }. É dado financeiro.
 */
const semCache = { "Cache-Control": "private, no-store" };
const DATA = /^\d{4}-\d{2}-\d{2}$/;

function periodo(from: unknown, to: unknown): { from: string; to: string } | null {
  const a = String(from ?? "");
  const b = String(to ?? "");
  if (!DATA.test(a) || !DATA.test(b) || a > b) return null;
  // Até um ano: cada leitura varre os pedidos do período.
  return Date.parse(b) - Date.parse(a) > 370 * 86400000 ? null : { from: a, to: b };
}

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_financeiro" });
  if (gate instanceof NextResponse) return gate;
  const url = new URL(req.url);
  const p = periodo(url.searchParams.get("from"), url.searchParams.get("to"));
  if (!p) return NextResponse.json({ error: "periodo_invalido" }, { status: 400 });
  return NextResponse.json(await relatorioDeDevolucoes(p.from, p.to), { headers: semCache });
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_financeiro" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { acao?: unknown; from?: unknown; to?: unknown; orderId?: unknown; avariado?: unknown } | null;
  if (corpo?.acao === "sincronizar") {
    const p = periodo(corpo.from, corpo.to);
    if (!p) return NextResponse.json({ error: "periodo_invalido" }, { status: 400 });
    try {
      return NextResponse.json(await sincronizarCasos(p.from, p.to), { headers: semCache });
    } catch (e) {
      return NextResponse.json({ error: "falhou", details: String(e instanceof Error ? e.message : e).slice(0, 300) }, { status: 502 });
    }
  }
  if (corpo?.acao === "avariado") {
    const orderId = String(corpo.orderId ?? "");
    if (!/^\d{6,25}$/.test(orderId)) return NextResponse.json({ error: "id_invalido" }, { status: 400 });
    const ok = await marcarAvariado(orderId, corpo.avariado === true);
    return NextResponse.json({ ok }, { status: ok ? 200 : 404, headers: semCache });
  }
  return NextResponse.json({ error: "acao_invalida" }, { status: 400 });
}
