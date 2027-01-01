import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { erro, foiRecusado, ok, recusar } from "@/lib/anuncio-novo/resposta";
import { avaliarFotos, escreverAnuncio, falhou, lerFotos, lerRefazer, pesquisarFicha } from "@/lib/anuncio-novo/tarefas-ia";
import { semPreco } from "@/lib/domain/anuncio/rascunho";

/**
 * O automático dos textos.
 *
 *   POST { id, tarefa: "ler_fotos" }              → olha as fotos e sugere os dados
 *   POST { id, tarefa: "avaliar_fotos" }          → diz quais fotos do anúncio no ar ficam
 *   POST { id, tarefa: "pesquisar" }              → acha na internet o que falta na ficha
 *   POST { id, tarefa: "escrever" }               → título, Modelo, descrição e roteiro
 *   POST { id, tarefa: "escrever", adiantar: true } → o mesmo, antes de a pessoa conferir os dados
 *   POST { id, tarefa: "escrever", refazer: {} }  → só uma parte, com um pedido
 *
 * Demora até uns dois minutos, e a pesquisa até quatro. O resultado é gravado no rascunho pelo servidor:
 * fechar a tela no meio não perde nada.
 */
export const maxDuration = 300;

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { id?: unknown; tarefa?: unknown; refazer?: unknown; adiantar?: unknown } | null;
  const id = String(corpo?.id ?? ""), db = getAdminDb();
  if (corpo?.tarefa !== "ler_fotos" && corpo?.tarefa !== "escrever" && corpo?.tarefa !== "pesquisar" && corpo?.tarefa !== "avaliar_fotos") return erro(400, "tarefa_invalida", "Não entendi o que era pra fazer.");
  const r = corpo.tarefa === "avaliar_fotos" ? await avaliarFotos(db, id, gate.email) : corpo.tarefa === "ler_fotos" ? await lerFotos(db, id, gate.email) : corpo.tarefa === "pesquisar" ? await pesquisarFicha(db, id, gate.email) : await escreverAnuncio(db, id, gate.email, lerRefazer(corpo.refazer), corpo.adiantar === true);
  if (foiRecusado(r)) return recusar(r);
  if (falhou(r)) return erro(422, r.codigo, r.falha);
  return ok({ anuncio: gate.pode("ver_financeiro") ? r : semPreco(r) });
}
