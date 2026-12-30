import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { buscarRascunho } from "@/lib/anuncio-novo/banco";
import { erro, foiRecusado, ok, recusar } from "@/lib/anuncio-novo/resposta";
import { conferirAnuncio } from "@/lib/domain/anuncio/conferencia";
import { canaisQueFaltam } from "@/lib/domain/anuncio/rascunho";
import { FalhaDaCategoria, lerCategoria } from "@/lib/ml/categorias";
import { conferirNoML, publicarNoML } from "@/lib/ml/publicar-anuncio";

/**
 * O último passo, e só do dono.
 *
 *   POST { id, modo: "conferir" }  → o validador do ML diz se aceitaria. Não cria nada.
 *   POST { id, modo: "publicar", conferi: true, mesmoAssim? } → cria PAUSADO.
 *
 * `conferi` é a caixa "olhei as imagens e o produto é igual ao real": a IA pode
 * desenhar uma peça a mais, e quem responde pelo anúncio é o dono.
 */
export const maxDuration = 120;

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { id?: unknown; modo?: unknown; conferi?: unknown; mesmoAssim?: unknown } | null;
  if (corpo?.modo !== "conferir" && corpo?.modo !== "publicar") return erro(400, "modo_invalido", "Não entendi o que era pra fazer.");
  const db = getAdminDb(), r = await buscarRascunho(db, String(corpo.id ?? ""));
  if (!r) return recusar({ recusa: "nao_existe" });
  if (r.refaz) return recusar({ recusa: "e_refaz" });
  if (r.situacao === "publicado" || (r.canais.length > 0 && !canaisQueFaltam(r).length)) return recusar({ recusa: "ja_publicado" });
  if (!r.categoria) return erro(422, "falta_algo", "Escolha a categoria na Ficha.");

  let categoria;
  try { categoria = await lerCategoria(r.categoria.id); }
  catch (e) { return erro(502, "categoria_falhou", e instanceof FalhaDaCategoria ? e.message : "O Mercado Livre não respondeu. Tente de novo."); }
  if (!categoria.aceitaAnuncio) return erro(422, "categoria_fechada", "O Mercado Livre não aceita anúncio direto nesta categoria. Escolha outra na Ficha.");
  if (!conferirAnuncio(r, categoria.ficha).podePublicar) return erro(422, "falta_algo", "Ainda falta algo. Veja os passos que têm algo a fazer.");

  if (corpo.modo === "conferir") return ok({ canais: await conferirNoML(db, r, categoria) });
  if (corpo.conferi !== true) return erro(422, "falta_conferir", "Confirme que olhou as imagens e que o produto é igual ao real.");
  const saida = await publicarNoML(db, r.id, categoria, gate.email, corpo.mesmoAssim === true);
  return foiRecusado(saida) ? recusar(saida) : ok(saida);
}
