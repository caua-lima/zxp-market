import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { buscarRascunho } from "@/lib/anuncio-novo/banco";
import { erro, foiRecusado, ok, recusar } from "@/lib/anuncio-novo/resposta";
import { falhou, gerarImagem } from "@/lib/anuncio-novo/tarefas-ia";
import { tipoDaImagem } from "@/lib/domain/anuncio/imagens";
import { semPreco } from "@/lib/domain/anuncio/rascunho";

/**
 * Uma imagem por chamada: POST { id, n, ajuste? }.
 *
 * As sete saem em paralelo, cada uma na sua função (o limite é 300 s por
 * função, e uma imagem leva até dois minutos). O anúncio volta inteiro também
 * na falha: o motivo fica escrito na posição da imagem.
 */
export const maxDuration = 300;

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { id?: unknown; n?: unknown; ajuste?: unknown } | null;
  const id = String(corpo?.id ?? ""), tipo = tipoDaImagem(Number(corpo?.n)), db = getAdminDb();
  if (!tipo) return erro(400, "imagem_invalida", "Esta imagem não existe.");
  const ajuste = String(corpo?.ajuste ?? "").replace(/\s+/g, " ").trim().slice(0, 600);

  const saida = await gerarImagem(db, id, tipo.n, gate.email, ajuste || undefined);
  if (foiRecusado(saida)) return recusar(saida);
  const r = await buscarRascunho(db, id);
  if (!r) return recusar({ recusa: "nao_existe" });
  const anuncio = gate.pode("ver_financeiro") ? r : semPreco(r);
  return falhou(saida) ? erro(422, saida.codigo, saida.falha, { anuncio }) : ok({ anuncio });
}
