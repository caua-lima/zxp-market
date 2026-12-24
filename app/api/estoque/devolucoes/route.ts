import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { chegouDevolucao, encerrarDevolucao, listarDevolucoes, rodarTravaDeDevolucao } from "@/lib/ml/trava-devolucao";

export const maxDuration = 60;

/**
 * Devoluções a caminho (trava de devolução, lib/ml/trava-devolucao.ts).
 *
 * GET: roda a trava (no máximo uma vez por minuto; ela também lê no ML as
 * devoluções a caminho) e devolve a lista, com a hora do servidor (`agora`)
 * pra a tela saber o que concluiu nos últimos dias.
 * POST { id, acao: "chegou", quantidade } | { id, acao: "encerrar" }: o clique
 * do dono. Fora dele, o estoque do anúncio só SOBE quando o ML encerra a
 * devolução como recebida (lib/domain/devolucao-no-ml.ts).
 */
const semCache = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_operacao" });
  if (gate instanceof NextResponse) return gate;
  let erro: string | null = null;
  const rodada = await rodarTravaDeDevolucao({ respeitarIntervalo: true }).catch((e) => { erro = String(e instanceof Error ? e.message : e).slice(0, 300); return null; });
  return NextResponse.json({ ...(await listarDevolucoes()), rodada, erro, agora: Date.now() }, { headers: semCache });
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "editar_estoque" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { id?: unknown; acao?: unknown; quantidade?: unknown } | null;
  const id = String(corpo?.id ?? "");
  if (!/^\d{6,25}_MLB\d{6,}$/.test(id)) return NextResponse.json({ error: "id_invalido" }, { status: 400 });
  if (corpo?.acao === "chegou") {
    const r = await chegouDevolucao(id, Number(corpo.quantidade), gate.email);
    return NextResponse.json(r, { status: r.ok ? 200 : 409, headers: semCache });
  }
  if (corpo?.acao === "encerrar") {
    const r = await encerrarDevolucao(id, gate.email);
    return NextResponse.json(r, { status: r.ok ? 200 : 409, headers: semCache });
  }
  return NextResponse.json({ error: "acao_invalida" }, { status: 400 });
}
