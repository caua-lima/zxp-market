import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { erro } from "@/lib/anuncio-novo/resposta";
import { gtinValido } from "@/lib/domain/anuncio/ficha";
import { fichasParaAnuncioNovo } from "@/lib/ml/dados-que-faltam";
import { FalhaNoAr } from "@/lib/ml/no-ar";

/**
 *   GET ?nome=varal de janela&dominio=MLB-DRYING_RACKS&gtin= → as fichas dos produtos iguais e parecidos
 *
 * Só leitura. A tela tira as sugestões delas (`ficha-de-parecidos.ts`) e anota no
 * rascunho que já procurou: são até quatro chamadas ao Mercado Livre, uma vez por
 * produto. O navegador guarda por um dia.
 */
export const maxDuration = 30;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const p = new URL(req.url).searchParams, dominio = p.get("dominio") ?? "", gtin = p.get("gtin") ?? "";
  const nome = (p.get("nome") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (nome.length < 3) return erro(400, "sem_nome", "Escreva o nome do produto antes.");
  try {
    const fontes = await fichasParaAnuncioNovo({ nome, dominio: /^MLB-[A-Z0-9_]{2,80}$/.test(dominio) ? dominio : "", gtin: gtinValido(gtin) ? gtin.replace(/\D/g, "") : "" });
    return NextResponse.json({ fontes }, { headers: { "Cache-Control": "private, max-age=86400", Vary: "Authorization" } });
  } catch (e) {
    return erro(502, "ml_falhou", e instanceof FalhaNoAr ? e.message : "O Mercado Livre não respondeu. Tente de novo em instantes.");
  }
}
