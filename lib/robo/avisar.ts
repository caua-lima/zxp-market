import "server-only";
import { destinoDoAviso } from "@/lib/domain/destino-notificacao";
import type { SalePushPayload } from "@/lib/domain/notifications";
import type { Duvida } from "@/lib/domain/robo/saber";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { primeiroNome } from "./saber";

/** A pergunta chega no celular do dono, e a resposta volta no de quem perguntou. Um aviso por dúvida. */
const curto = (t: string) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > 160 ? `${s.slice(0, 157).trimEnd()}…` : s; };

async function avisar(type: "robot_question" | "robot_answer", d: Duvida, texto: { title: string; body: string }, audiencia: string[], agora: number): Promise<boolean> {
  if (!audiencia.length) return false;
  try {
    const dedupeKey = `${type}:${d.id}`, deepLink = destinoDoAviso(type);
    const payload: SalePushPayload = { eventId: dedupeKey, type, ...texto, tag: `robo-${d.id}`, deepLink, timestamp: new Date(agora).toISOString() };
    await criarEventoEPublicar(
      { type, severity: "info", entityType: "system", entityId: d.id, dedupeKey, ...texto, deepLink, financialState: "unavailable" },
      especDoPush(dedupeKey, type, payload, false, { audiencia, origem: "robo:duvida", atualizaEvento: false }),
      { audiencia },
    );
    return true;
  } catch (e) {
    // A dúvida já está guardada: aviso que falha não desfaz isso.
    console.error("[robo] não consegui avisar", type, e instanceof Error ? e.message : e);
    return false;
  }
}

/** Quem perguntou não recebe aviso da própria pergunta. */
export const avisarPergunta = (d: Duvida, para: readonly string[], agora = Date.now()) =>
  avisar("robot_question", d, { title: `${primeiroNome(d.de.nome) || "A equipe"} perguntou ao robô`, body: curto(d.campanha ? `${d.campanha.nome}: ${d.pergunta}` : d.pergunta) }, para.filter((e) => e !== d.de.email), agora);

export const avisarResposta = (d: Duvida, por: { email: string; nome: string }, agora = Date.now()) =>
  avisar("robot_answer", d, { title: `${primeiroNome(por.nome) || "O dono"} respondeu sua dúvida`, body: curto(d.resposta ?? "") }, d.de.email === por.email ? [] : [d.de.email], agora);
