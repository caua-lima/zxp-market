import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { apagarChave, estadoDaIA, guardarChave, mudarLimite, pareceChave } from "@/lib/ia/chave";
import { testarChave } from "@/lib/ia/openai";

/**
 * Ligar o ChatGPT: a chave da OpenAI e o limite de gasto do mês. Só o dono.
 *
 * A chave entra e não sai mais: a resposta traz só os quatro últimos
 * caracteres. Ela é testada na OpenAI antes de guardar (listar modelos, que não
 * gasta crédito), pra um erro de colagem aparecer agora e não no meio de um
 * anúncio.
 */
export const maxDuration = 30;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  return ok({ ia: await estadoDaIA(getAdminDb(), Date.now()) });
}

export async function PUT(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), corpo = (await req.json().catch(() => null)) as { chave?: unknown; limiteUsd?: unknown } | null;
  if (corpo?.chave !== undefined) {
    if (!pareceChave(corpo.chave)) return erro(400, "chave_invalida", 'Isto não parece uma chave da OpenAI. Ela começa com "sk-" e é bem comprida.');
    const teste = await testarChave(corpo.chave);
    if (!teste.ok) return erro(400, "chave_recusada", teste.erro.texto);
    await guardarChave(db, corpo.chave, gate.email, Date.now());
  }
  if (corpo?.limiteUsd !== undefined) await mudarLimite(db, corpo.limiteUsd);
  return ok({ ia: await estadoDaIA(db, Date.now()) });
}

export async function DELETE(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb();
  await apagarChave(db);
  return ok({ ia: await estadoDaIA(db, Date.now()) });
}
