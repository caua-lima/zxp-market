import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { avaliarAndamento, textoDoAndamento } from "@/lib/domain/andamento-de-tarefa";
import { buildTaskDeepLink, type SalePushPayload } from "@/lib/domain/notifications";
import type { Task } from "@/lib/domain/types";
import { caminhoDoTime } from "@/lib/empresas";
import { getAdminDb } from "@/lib/firebase/admin";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { consumirLimiteDaChave } from "@/lib/notification-limites";
import { recebeTarefa } from "@/lib/recebe-tarefa";

const ID_DE_TAREFA = /^[A-Za-z0-9_-]{1,128}$/;
const LIMITE = { max: 30, janelaMs: 10 * 60_000 };

/**
 * Concluiu, travou ou foi liberada: avisa a outra ponta da tarefa.
 *
 * Sem capacidade exigida de propósito: quem mais chama é a equipe, que não vê a
 * operação. O que protege é o rastro GRAVADO (lib/domain/andamento-de-tarefa): só
 * sai aviso se o último evento da tarefa é desta pessoa e é de agora, e as regras
 * do Firestore só deixam escrever nele quem participa da tarefa.
 */
export async function POST(req: Request) {
  const gate = await requireAccess(req);
  if (gate instanceof NextResponse) return gate;
  const body = await req.json().catch(() => null) as { taskId?: unknown } | null;
  const taskId = typeof body?.taskId === "string" ? body.taskId.trim() : "";
  if (!ID_DE_TAREFA.test(taskId)) return NextResponse.json({ ok: false, error: "invalid_payload" }, { status: 400 });

  const db = getAdminDb();
  const limite = await consumirLimiteDaChave(db, `tarefa-andamento:${gate.email}`, LIMITE);
  if (!limite.permitido) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limite.esperarSegundos) } });
  }

  const snap = await db.collection("tarefas").doc(taskId).get();
  if (!snap.exists) return NextResponse.json({ ok: false, error: "task_not_found" }, { status: 404 });
  const tarefa = { ...(snap.data() as Task), id: taskId };
  const a = avaliarAndamento(tarefa, gate.email, Date.now());
  if (!a.ok) {
    return a.motivo === "proprio" || a.motivo === "sem_destinatario"
      ? NextResponse.json({ ok: true, skipped: a.motivo })
      : NextResponse.json({ ok: false, error: "progress_not_confirmed", motivo: a.motivo }, { status: 403 });
  }
  const recebe = await recebeTarefa(a.destinatario);
  if (recebe !== "sim") return NextResponse.json({ ok: true, skipped: recebe });

  // O nome já está na tarefa quase sempre; só vai ao banco quando quem agiu não é nenhuma das pontas.
  const eu = gate.email.toLowerCase();
  const nome = (tarefa.assignedTo?.toLowerCase() === eu && tarefa.assignedToName)
    || (tarefa.createdBy?.toLowerCase() === eu && tarefa.createdByName)
    || String((await db.collection(caminhoDoTime()).doc(eu).get()).data()?.displayName ?? "")
    || eu;
  const { title, body: texto } = textoDoAndamento(a, nome.split(/[ @]/)[0]);
  const deepLink = buildTaskDeepLink(taskId);
  const payload: SalePushPayload = {
    eventId: a.dedupeKey, type: a.tipo, title, body: texto, tag: `task-${taskId}`, deepLink, timestamp: new Date().toISOString(),
  };
  const { eventId, enviados } = await criarEventoEPublicar({
    type: a.tipo, severity: a.tipo === "task_blocked" ? "warning" : a.tipo === "task_done" ? "success" : "info",
    entityType: "task", entityId: taskId, dedupeKey: a.dedupeKey, title, body: texto, deepLink, financialState: "unavailable",
  }, especDoPush(a.dedupeKey, a.tipo, payload, false, {
    audiencia: [a.destinatario], origem: "tarefa:andamento", atualizaEvento: false,
  }), { audiencia: [a.destinatario] });
  return NextResponse.json({ ok: true, eventId, enviados });
}
