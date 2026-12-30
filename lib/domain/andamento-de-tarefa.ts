import { JANELA_DA_ATRIBUICAO_MS } from "@/lib/domain/atribuicao-de-tarefa";
import type { Task, TaskAtividade } from "@/lib/domain/types";

/**
 * O andamento de uma tarefa que alguém precisa saber (pedido do dono, 30/12/2026,
 * quando o Tarefas virou o lugar único do time):
 *
 *  - concluiu: quem criou é avisado;
 *  - travou, com o motivo: quem criou é avisado;
 *  - respondeu e liberou: quem executa é avisado.
 *
 * Tudo mora no RASTRO da tarefa (`atividade`), que o Colaborador já pode gravar
 * pelas regras do Firestore. Nenhum campo novo, nenhuma leitura a mais.
 *
 * Como na atribuição, o navegador só diz QUAL tarefa: quem recebe e o texto saem
 * do que está gravado, e o último evento tem que ser de quem pede, e recente.
 */

export const TEXTO_MAX = 300;

export type Travamento = { motivo: string; por: string; em: number };

/** O último evento que decide se a tarefa está parada. Mudar o dia ou a coluna não destrava. */
function ultimoQueDecide(atividade: TaskAtividade[] | undefined): TaskAtividade | null {
  if (!Array.isArray(atividade)) return null;
  for (let i = atividade.length - 1; i >= 0; i--) {
    const tipo = atividade[i]?.tipo;
    if (tipo === "travou" || tipo === "destravou" || tipo === "concluida" || tipo === "atribuida") return atividade[i];
  }
  return null;
}

/** A tarefa está travada agora? Concluir, responder ou passar pra outra pessoa destrava. */
export function travamentoDe(t: Pick<Task, "status" | "atividade">): Travamento | null {
  if (t.status === "done") return null;
  const e = ultimoQueDecide(t.atividade);
  return e?.tipo === "travou" ? { motivo: e.detalhe ?? "", por: e.por, em: e.em } : null;
}

/** A resposta que liberou a tarefa: quem executa precisa conseguir reler. */
export function respostaDe(t: Pick<Task, "atividade">): string | null {
  const e = ultimoQueDecide(t.atividade);
  return e?.tipo === "destravou" && e.detalhe ? e.detalhe : null;
}

export type TipoDeAndamento = "task_done" | "task_blocked" | "task_unblocked";

export type AvaliacaoDoAndamento =
  | { ok: true; tipo: TipoDeAndamento; destinatario: string; dedupeKey: string; titulo: string; texto: string }
  | { ok: false; motivo: "sem_evento" | "outra_pessoa" | "evento_antigo" | "sem_destinatario" | "proprio" };

const TIPO: Partial<Record<TaskAtividade["tipo"], TipoDeAndamento>> = {
  concluida: "task_done", travou: "task_blocked", destravou: "task_unblocked",
};
const limpo = (v: unknown) => String(v ?? "").trim().toLowerCase();

export function avaliarAndamento(tarefa: Partial<Task> & { id: string }, solicitante: string, agora: number): AvaliacaoDoAndamento {
  const evento = tarefa.atividade?.at(-1);
  const tipo = evento && TIPO[evento.tipo];
  // O rastro e a situação precisam contar a mesma história.
  if (!evento || !tipo || !Number.isFinite(evento.em) || (tipo === "task_done") !== (tarefa.status === "done")) return { ok: false, motivo: "sem_evento" };
  if (limpo(evento.por) !== limpo(solicitante)) return { ok: false, motivo: "outra_pessoa" };
  if (Math.abs(agora - evento.em) > JANELA_DA_ATRIBUICAO_MS) return { ok: false, motivo: "evento_antigo" };
  const destinatario = limpo(tipo === "task_unblocked" ? tarefa.assignedTo : tarefa.createdBy);
  if (!destinatario) return { ok: false, motivo: "sem_destinatario" };
  if (destinatario === limpo(solicitante)) return { ok: false, motivo: "proprio" };
  return {
    ok: true, tipo, destinatario, dedupeKey: `${tipo}:${tarefa.id}:${evento.em}`,
    titulo: String(tarefa.title ?? "").trim().slice(0, 120) || "Tarefa",
    texto: tipo === "task_done" ? "" : String(evento.detalhe ?? "").trim().slice(0, TEXTO_MAX),
  };
}

/** O que aparece no celular. `quem` é o primeiro nome. */
export function textoDoAndamento(a: Extract<AvaliacaoDoAndamento, { ok: true }>, quem: string): { title: string; body: string } {
  const resto = a.texto ? `: ${a.texto}` : "";
  if (a.tipo === "task_done") return { title: "Tarefa concluída", body: `${quem} concluiu "${a.titulo}"` };
  if (a.tipo === "task_blocked") return { title: "Tarefa travada", body: `${quem} travou em "${a.titulo}"${resto}` };
  // Sem nome: quem executa nunca fica sabendo quem criou a tarefa.
  return { title: "Sua tarefa foi liberada", body: `Resposta em "${a.titulo}"${resto}` };
}
