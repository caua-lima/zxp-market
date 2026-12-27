import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { lerMargemDoRobo } from "@/lib/robo/margem";

/** A margem de um dia contra os 7 antes, e quem puxou: GET ?dia=2026-03-20. Só Master. */
export const maxDuration = 60;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const dia = new URL(req.url).searchParams.get("dia") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(Date.parse(`${dia}T00:00:00Z`))) return erro(400, "dia_invalido", "Não entendi o dia.");
  const r = await lerMargemDoRobo(req, gate.tenantId, dia);
  return r.ok ? ok({ margem: r.margem }) : erro(502, "margem_sem_leitura", r.texto);
}
