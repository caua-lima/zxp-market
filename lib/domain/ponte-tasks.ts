import { appendAtividade, type Task, type TaskPriority, type TaskStatus } from "@/lib/domain/types";

/**
 * Ponte com o ZXP Tasks — a parte pura: o que entra, o que sai e o que muda.
 *
 * O ZXP Tasks é o app pessoal de UMA pessoa. O projeto que ela marcou lá e as
 * tarefas atribuídas a ela aqui são a mesma lista vista de dois lugares. Só isso
 * atravessa: tarefa de outra pessoa nunca sai por aqui, e nada que chegue por
 * aqui altera tarefa que não seja dela.
 *
 * O id é o mesmo dos dois lados. Não existe tabela de "de/para" pra
 * desencontrar, e repetir um envio não duplica nada.
 */

export type CamposDaPonte = {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** `null` = sem prazo. */
  dueDate: string | null;
};

export type EnvioDaPonte = {
  id: string;
  /** `true` = nunca esteve aqui. Uma edição de tarefa que sumiu NÃO a recria. */
  nova: boolean;
  campos: Partial<CamposDaPonte>;
};

export type PedidoDaPonte = {
  enviar: EnvioDaPonte[];
  /** Excluídas no Tasks: somem daqui também, tenha quem for criado. */
  excluir: string[];
  /** Levadas pra outro projeto lá: só saem daqui as que ela mesma criou. */
  retirar: string[];
  conferir: string[];
};

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const STATUS: readonly TaskStatus[] = ["todo", "doing", "done"];
const PRIORIDADES: readonly TaskPriority[] = ["baixa", "media", "alta", "critica"];
const TITULO_MAX = 300;
const DESCRICAO_MAX = 20_000;
/** Por chamada. O Tasks manda o resto na próxima. */
export const MAX_ITENS_DA_PONTE = 200;

function lerCampos(v: unknown): Partial<CamposDaPonte> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  const out: Partial<CamposDaPonte> = {};
  if (c.title !== undefined) {
    if (typeof c.title !== "string" || !c.title.trim()) return null;
    out.title = c.title.trim().slice(0, TITULO_MAX);
  }
  if (c.description !== undefined) {
    if (typeof c.description !== "string") return null;
    out.description = c.description.slice(0, DESCRICAO_MAX);
  }
  if (c.status !== undefined) {
    if (!STATUS.includes(c.status as TaskStatus)) return null;
    out.status = c.status as TaskStatus;
  }
  if (c.priority !== undefined) {
    if (!PRIORIDADES.includes(c.priority as TaskPriority)) return null;
    out.priority = c.priority as TaskPriority;
  }
  if (c.dueDate !== undefined) {
    if (c.dueDate !== null && !(typeof c.dueDate === "string" && DIA.test(c.dueDate))) return null;
    out.dueDate = c.dueDate as string | null;
  }
  return out;
}

function lerIds(v: unknown): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_ITENS_DA_PONTE) return null;
  return v.every((id) => typeof id === "string" && ID.test(id)) ? [...new Set(v as string[])] : null;
}

/** Corpo inteiro ou nada: um item torto recusa o pedido em vez de aplicar metade. */
export function lerPedidoDaPonte(corpo: unknown): PedidoDaPonte | null {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return null;
  const c = corpo as Record<string, unknown>;
  const excluir = lerIds(c.excluir);
  const retirar = lerIds(c.retirar);
  const conferir = lerIds(c.conferir);
  if (!excluir || !retirar || !conferir) return null;

  const brutos = c.enviar ?? [];
  if (!Array.isArray(brutos) || brutos.length > MAX_ITENS_DA_PONTE) return null;
  const enviar: EnvioDaPonte[] = [];
  for (const b of brutos) {
    const e = b as Record<string, unknown> | null;
    if (!e || typeof e.id !== "string" || !ID.test(e.id)) return null;
    const campos = lerCampos(e.campos);
    if (!campos || (e.nova === true && !campos.title)) return null;
    enviar.push({ id: e.id, nova: e.nova === true, campos });
  }
  return { enviar, excluir, retirar, conferir };
}

const mesmo = (a: string | undefined, b: string) => (a ?? "").toLowerCase() === b;
/** A lista dela: o que está atribuído a ela, tenha quem for criado. */
export const ehDaPessoa = (t: Pick<Task, "assignedTo">, email: string) => mesmo(t.assignedTo, email);
/**
 * Mudar de projeto no Tasks não é excluir: o que outra pessoa pediu continua aqui.
 * Já a exclusão vale pra qualquer tarefa atribuída a ela — a mesma permissão que
 * ela tem na tela (firestore.rules › tarefas).
 */
export const podeRetirarPelaPonte = (t: Task, email: string) => ehDaPessoa(t, email) && mesmo(t.createdBy, email);

export function camposDaTarefa(t: Task): CamposDaPonte {
  return {
    title: t.title,
    description: t.description ?? "",
    status: t.status,
    priority: t.priority ?? "media",
    dueDate: t.dueDate || null,
  };
}

export function tarefaNovaDaPonte(
  envio: EnvioDaPonte,
  pessoa: { email: string; nome: string },
  agora: number,
): Task {
  const c = envio.campos;
  const status = c.status ?? "todo";
  let atividade = appendAtividade(undefined, { tipo: "criada", por: pessoa.email, em: agora, detalhe: "pelo ZXP Tasks" });
  if (status === "done") atividade = appendAtividade(atividade, { tipo: "concluida", por: pessoa.email, em: agora });
  return {
    id: envio.id,
    title: c.title!,
    description: c.description?.trim() ? c.description : undefined,
    status,
    priority: c.priority ?? "media",
    dueDate: c.dueDate ?? undefined,
    assignedTo: pessoa.email,
    assignedToName: pessoa.nome,
    createdBy: pessoa.email,
    createdByName: pessoa.nome,
    createdAt: agora,
    updatedAt: agora,
    lastEditedBy: pessoa.email,
    atividade,
  };
}

/** Só o que de fato mudou; `null` quando não há nada a gravar. Campo `undefined` = apagar do documento. */
export function mudancaDaPonte(
  atual: Task,
  campos: Partial<CamposDaPonte>,
  email: string,
  agora: number,
): Partial<Task> | null {
  const antes = camposDaTarefa(atual);
  const mudou = (k: keyof CamposDaPonte) => campos[k] !== undefined && campos[k] !== antes[k];
  const out: Partial<Task> = {};
  if (mudou("title")) out.title = campos.title;
  if (mudou("description")) out.description = campos.description || undefined;
  if (mudou("priority")) out.priority = campos.priority;
  if (mudou("dueDate")) out.dueDate = campos.dueDate ?? undefined;
  if (mudou("status")) {
    out.status = campos.status;
    out.atividade = appendAtividade(atual.atividade, {
      tipo: campos.status === "done" ? "concluida" : "movida", por: email, em: agora, detalhe: "pelo ZXP Tasks",
    });
  }
  if (Object.keys(out).length === 0) return null;
  return { ...out, lastEditedBy: email, updatedAt: agora };
}
