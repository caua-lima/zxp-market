import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { erro } from "@/lib/anuncio-novo/resposta";
import { FalhaDaCategoria, lerCategoria, sugerirCategorias } from "@/lib/ml/categorias";

/**
 *   GET ?q=varal de janela → as categorias que o ML sugere
 *   GET ?id=MLB1234        → o que ela exige (ficha, limite do título)
 *
 * Só leitura. O navegador guarda por um dia: a ficha de uma categoria quase
 * nunca muda, e ela é aberta toda vez que alguém entra no anúncio.
 */
export const maxDuration = 30;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const p = new URL(req.url).searchParams;
  const guardar = { headers: { "Cache-Control": "private, max-age=86400", Vary: "Authorization" } };
  try {
    const id = p.get("id");
    if (id) return NextResponse.json({ categoria: await lerCategoria(id) }, guardar);
    return NextResponse.json({ sugestoes: await sugerirCategorias(p.get("q") ?? "") }, guardar);
  } catch (e) {
    return erro(502, "categoria_falhou", e instanceof FalhaDaCategoria ? e.message : "Não consegui ler as categorias agora.");
  }
}
