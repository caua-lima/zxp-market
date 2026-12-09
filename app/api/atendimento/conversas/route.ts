import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { sellerIdAtual } from "@/lib/ml/vendedor";
import { lerConversaDaLoja, listarConversasAguardando, responderConversa } from "@/lib/ml/atendimento";
import { idDeEnvioValido } from "@/lib/domain/atendimento";
import { SEM_CACHE, respostaDeErro } from "../resposta";

export const maxDuration = 30;

const PACK = /^\d{1,24}$/;

/**
 * Mensagens pós-venda — aba Atendimento.
 *
 *   GET                              as conversas não respondidas
 *   GET ?pack=123                    uma conversa inteira (sem marcar lida no ML)
 *   POST { pack, texto, idEnvio }    responde pela API oficial de mensagens
 *
 * `idEnvio` é gerado pela tela a cada rascunho: o mesmo toque repetido leva o
 * mesmo id e não manda a mensagem duas vezes (lib/domain/atendimento, decidirTrava).
 */
export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "atender_clientes" });
  if (gate instanceof NextResponse) return gate;
  try {
    const seller = await sellerIdAtual();
    const pack = new URL(req.url).searchParams.get("pack");
    if (pack !== null) {
      if (!PACK.test(pack)) return NextResponse.json({ error: "id_invalido" }, { status: 400, headers: SEM_CACHE });
      const conversa = await lerConversaDaLoja(pack, seller);
      return NextResponse.json({ conversa }, { headers: SEM_CACHE });
    }
    const r = await listarConversasAguardando(seller);
    return NextResponse.json({ ...r, lidoEm: Date.now() }, { headers: SEM_CACHE });
  } catch (err) {
    return respostaDeErro(err);
  }
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "atender_clientes" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { pack?: unknown; texto?: unknown; idEnvio?: unknown } | null;
  const pack = String(corpo?.pack ?? "");
  if (!PACK.test(pack)) return NextResponse.json({ error: "id_invalido" }, { status: 400, headers: SEM_CACHE });
  if (!idDeEnvioValido(corpo?.idEnvio)) return NextResponse.json({ error: "id_envio_invalido" }, { status: 400, headers: SEM_CACHE });
  try {
    const seller = await sellerIdAtual();
    const r = await responderConversa(pack, corpo?.texto, corpo.idEnvio, seller, gate.email);
    return NextResponse.json(r, { headers: SEM_CACHE });
  } catch (err) {
    return respostaDeErro(err);
  }
}
