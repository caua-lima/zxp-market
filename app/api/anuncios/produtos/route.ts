import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { ok } from "@/lib/anuncio-novo/resposta";
import { lerProdutoDoEstoque } from "@/lib/domain/anuncio/do-estoque";

/**
 * Os produtos do Estoque pra equipe escolher o que anunciar: nome, SKU e lado.
 * Custo e imposto não saem daqui. O painel do dono já tem a lista carregada e
 * não chama esta rota; ela serve a página da equipe.
 */
export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const s = await getAdminDb().collection("estoque").select("name", "sku", "canal", "grupo", "mlb", "mlbs", "ativo").get();
  return ok({ produtos: s.docs.flatMap((d) => lerProdutoDoEstoque(d.id, d.data()) ?? []) });
}
