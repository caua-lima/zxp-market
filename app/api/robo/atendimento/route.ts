import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { lerAtendimentoDoRobo } from "@/lib/robo/atendimento";

/** Quantos clientes esperam resposta e quantas reclamações estão abertas: GET. Só Master. */
export const maxDuration = 30;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  try {
    return ok({ atendimento: await lerAtendimentoDoRobo(gate.tenantId) });
  } catch {
    return erro(502, "atendimento_sem_leitura", "Não consegui ler o atendimento agora. Olhe na aba Atendimento.");
  }
}
