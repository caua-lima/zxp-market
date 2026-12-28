import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { hojeNaOperacao, somarDias } from "@/lib/domain/periodos";
import { blocosQueFaltam } from "@/lib/domain/robo/diario";
import { ehDia } from "@/lib/domain/robo/saber";
import type { AdsAlteracao } from "@/lib/domain/types";
import { getAdminDb } from "@/lib/firebase/admin";
import { log } from "@/lib/log";
import { completarDiario, lerDiario } from "@/lib/ml/ads-diario";

/**
 * O diário do Ads desde setembro (lib/domain/robo/diario.ts), para medir o que cada mudança
 * de campanha fez. Só Master: mostra margem e lucro.
 *
 *   GET  → os dias guardados e as mudanças registradas
 *   POST → lê no Mercado Livre os dias que faltam, um pedaço por vez
 */
export const maxDuration = 120;

/** Até onde o diário vai para trás. */
const COMECO = "2026-09-01";
const comecoDe = (v: unknown) => (ehDia(v) && v > COMECO ? v : COMECO);

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const de = comecoDe(new URL(req.url).searchParams.get("de")), hoje = hojeNaOperacao(), db = getAdminDb();
  const [diario, alteracoes] = await Promise.all([lerDiario(db, de, hoje), db.collection("ads_alteracoes").where("createdAt", ">=", Date.parse(`${de}T00:00:00-03:00`)).get()]);
  return ok({ hoje, faltam: blocosQueFaltam(de, hoje, diario.dias).flat().length, ...diario, alteracoes: alteracoes.docs.map((d) => ({ ...(d.data() as AdsAlteracao), id: d.id })) });
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { de?: unknown } | null;
  try {
    return ok(await completarDiario(getAdminDb(), { de: comecoDe(corpo?.de ?? somarDias(hojeNaOperacao(), -120)), hoje: hojeNaOperacao() }));
  } catch (e) {
    log.error("robo", { mensagem: "o diário do Ads parou", erro: e });
    return erro(502, "diario_sem_leitura", "Não consegui ler o histórico no Mercado Livre agora. Tente de novo em um minuto.");
  }
}
