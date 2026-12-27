import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { decidirPromocoes, textoDasPromocoes } from "@/lib/domain/robo/promocoes";
import { lerPromocoesDoRobo } from "@/lib/robo/promocoes";

/**
 * Entrar ou não numa promoção: GET ?q=palavras do produto&canal=full&preco=19.90.
 * Sem `q`, olha todos os anúncios. Só Master: mostra custo e margem.
 */
export const maxDuration = 60;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const v = new URL(req.url).searchParams, q = (v.get("q") ?? "").trim().slice(0, 80), canal = v.get("canal"), preco = v.has("preco") ? Number(v.get("preco")) : null;
  if (preco != null && !(preco > 0 && preco < 100_000)) return erro(400, "preco_invalido", "Não entendi o preço.");
  if (preco != null && !q) return erro(400, "sem_produto", "Diga de qual produto é esse preço.");
  const r = await lerPromocoesDoRobo(gate.tenantId, { q, canal: canal === "full" || canal === "agencias" ? canal : null, preco, forcar: v.has("forcar") });
  if (!r.ok) return erro(502, "promocoes_sem_leitura", r.texto);
  const fichas = decidirPromocoes(r.anuncios);
  return ok({ texto: textoDasPromocoes(fichas, preco), fichas });
}
