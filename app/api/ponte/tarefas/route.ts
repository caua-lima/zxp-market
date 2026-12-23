import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { acessoPorEmail } from "@/lib/api-auth";
import { lerPedidoDaPonte } from "@/lib/domain/ponte-tasks";
import { getAdminDb } from "@/lib/firebase/admin";
import { sincronizarPonteTasks } from "@/lib/ponte-tasks-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Ponte com o ZXP Tasks (servidor pra servidor).
 *
 * Quem chama não é uma pessoa logada aqui: é o servidor do Tasks, com um segredo
 * que só os dois têm. DE QUEM são as tarefas não vem no pedido — está fixo em
 * `ZXP_PONTE_EMAIL`. Com o segredo vazado, o estrago possível é a lista de uma
 * pessoa, nunca a do time.
 */
function segredoConfere(recebido: string, esperado: string): boolean {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(recebido), h(esperado));
}

export async function POST(req: Request) {
  const segredo = process.env.ZXP_PONTE_SEGREDO;
  const email = (process.env.ZXP_PONTE_EMAIL ?? "").trim().toLowerCase();
  if (!segredo || segredo.length < 32 || !email) {
    return NextResponse.json({ error: "ponte_nao_configurada" }, { status: 501 });
  }
  const recebido = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!segredoConfere(recebido, segredo)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // O acesso continua mandando: tirou a pessoa do time, a ponte dela para junto.
  const pessoa = await acessoPorEmail(req, email, "ver_operacao");
  if (!pessoa) return NextResponse.json({ error: "email_sem_acesso" }, { status: 403 });

  const pedido = lerPedidoDaPonte(await req.json().catch(() => null));
  if (!pedido) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });

  return NextResponse.json(await sincronizarPonteTasks(getAdminDb(), pessoa, pedido));
}
