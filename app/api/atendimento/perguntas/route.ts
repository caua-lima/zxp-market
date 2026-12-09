import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { sellerIdAtual } from "@/lib/ml/vendedor";
import { lerPerguntaDaLoja, listarPerguntasAbertas, responderPergunta } from "@/lib/ml/atendimento";
import { SEM_CACHE, respostaDeErro } from "../resposta";

export const maxDuration = 30;

const ID = /^\d{1,20}$/;

/**
 * Perguntas de comprador — aba Atendimento.
 *
 *   GET                 as perguntas sem resposta (lidas na hora do ML)
 *   GET ?id=123         uma pergunta, em qualquer estado (o link da notificação)
 *   POST { id, texto }  responde pela API oficial (POST /answers)
 *
 * Só quem tem `atender_clientes` (lib/domain/capacidades): a pergunta tem o
 * texto do comprador, e a resposta sai PÚBLICA no anúncio, em nome da loja.
 */
export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "atender_clientes" });
  if (gate instanceof NextResponse) return gate;
  try {
    const seller = await sellerIdAtual();
    const id = new URL(req.url).searchParams.get("id");
    if (id !== null) {
      if (!ID.test(id)) return NextResponse.json({ error: "id_invalido" }, { status: 400, headers: SEM_CACHE });
      const pergunta = await lerPerguntaDaLoja(id, seller);
      if (!pergunta) return NextResponse.json({ error: "nao_encontrada", mensagem: "Pergunta não encontrada nesta conta (pode ter sido apagada pelo comprador)." }, { status: 404, headers: SEM_CACHE });
      return NextResponse.json({ pergunta }, { headers: SEM_CACHE });
    }
    const perguntas = await listarPerguntasAbertas(seller);
    return NextResponse.json({ perguntas, lidoEm: Date.now() }, { headers: SEM_CACHE });
  } catch (err) {
    return respostaDeErro(err);
  }
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "atender_clientes" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { id?: unknown; texto?: unknown } | null;
  const id = String(corpo?.id ?? "");
  if (!ID.test(id)) return NextResponse.json({ error: "id_invalido" }, { status: 400, headers: SEM_CACHE });
  try {
    const seller = await sellerIdAtual();
    const r = await responderPergunta(id, corpo?.texto, seller, gate.email);
    return NextResponse.json(r, { headers: SEM_CACHE });
  } catch (err) {
    return respostaDeErro(err);
  }
}
