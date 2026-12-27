import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { lerAdsDoRobo } from "@/lib/robo/ads";

/**
 * A ficha das campanhas nos últimos 5 dias, para o robô decidir (lib/domain/robo/regras-ads.ts).
 * Só Master: mostra margem e lucro por campanha.
 */
export const maxDuration = 60;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const r = await lerAdsDoRobo(req, gate.tenantId, { forcar: new URL(req.url).searchParams.has("forcar") });
  return r.ok ? ok({ ads: r.ads }) : erro(502, "ads_sem_leitura", r.texto);
}
