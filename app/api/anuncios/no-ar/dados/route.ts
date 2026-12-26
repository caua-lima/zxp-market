import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { procurarDados } from "@/lib/ml/dados-que-faltam";
import { FalhaNoAr } from "@/lib/ml/no-ar";

/**
 * Os dados que faltam na descrição de um anúncio que já está no ar. Só do dono.
 *
 *   POST { ids, irmaos, texto }  → procura no Mercado Livre e guarda o que achou. Só leitura lá.
 *
 * `irmaos` são os outros anúncios do mesmo produto, que a tela conhece pelo
 * Estoque: assim o servidor não lê o Estoque inteiro pra descobrir.
 */
export const maxDuration = 60;

const MAX_TEXTO = 50_000;
const codigos = (v: unknown, n: number) => [...new Set((Array.isArray(v) ? v : []).map(String))].filter((m) => /^MLB\d{1,15}$/.test(m)).slice(0, n);

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { ids?: unknown; irmaos?: unknown; texto?: unknown } | null;
  const mlbs = codigos(corpo?.ids, 10), texto = String(corpo?.texto ?? "").slice(0, MAX_TEXTO);
  if (!mlbs.length || !texto.trim()) return erro(400, "anuncio_invalido", "Não entendi qual é o anúncio.");
  try {
    return ok({ dados: await procurarDados(getAdminDb(), { mlbs, irmaos: codigos(corpo?.irmaos, 10), texto, por: gate.email, agora: Date.now() }) });
  } catch (e) {
    if (e instanceof FalhaNoAr) return erro(502, "ml_falhou", e.message);
    console.error("dados_que_faltam", e);
    return erro(500, "falhou", "Não consegui procurar os dados. Preencha o que souber ou tente de novo.");
  }
}
