import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { getAdminDb } from "@/lib/firebase/admin";
import { log } from "@/lib/log";
import { completarDiario, lerDiario } from "@/lib/ml/ads-diario";
import { COMECO_DO_DIARIO, historicoDoRobo } from "@/lib/robo/historico";

/**
 * O que cada mudança de campanha fez, desde setembro (lib/robo/historico.ts). Só Master:
 * mostra margem e lucro.
 *
 *   GET                  → o resultado pronto, e quantos dias faltam ler
 *   GET ?cru=1           → o diário como está guardado, para conferir a conta à mão
 *   POST                 → lê no Mercado Livre os dias que faltam, um pedaço por vez
 */
export const maxDuration = 120;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), hoje = hojeNaOperacao();
  try { return ok(new URL(req.url).searchParams.get("cru") === "1" ? await lerDiario(db, COMECO_DO_DIARIO, hoje) : await historicoDoRobo(db, { hoje })); } catch (e) {
    log.error("robo", { mensagem: "não montou o histórico das campanhas", erro: e });
    return erro(502, "historico_sem_leitura", "Não consegui ler o histórico agora. Tente de novo em um minuto.");
  }
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), hoje = hojeNaOperacao();
  try {
    const r = await completarDiario(db, { de: COMECO_DO_DIARIO, hoje });
    // Refaz só no último pedaço: no meio, o resultado mudaria a cada volta.
    return ok({ lidos: r.lidos, ...(r.lidos && !r.faltam ? await historicoDoRobo(db, { hoje, refazer: true }) : { faltam: r.faltam }) });
  } catch (e) {
    log.error("robo", { mensagem: "o diário do Ads parou", erro: e });
    return erro(502, "diario_sem_leitura", "Não consegui ler o histórico no Mercado Livre agora. Tente de novo em um minuto.");
  }
}
