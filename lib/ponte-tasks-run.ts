import "server-only";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { Task } from "@/lib/domain/types";
import {
  camposDaTarefa,
  ehDaPessoa,
  mudancaDaPonte,
  podeRetirarPelaPonte,
  tarefaNovaDaPonte,
  type CamposDaPonte,
  type PedidoDaPonte,
} from "@/lib/domain/ponte-tasks";

/** Teto da lista de abertas — o mesmo espírito do LIMITE_TAREFAS da tela. */
const LIMITE = 300;

export type RespostaDaPonte = {
  /** As abertas dela, mais as que o pedido citou e continuam sendo dela. */
  tarefas: (CamposDaPonte & { id: string })[];
  /** Citadas no pedido que não existem mais aqui ou passaram pra outra pessoa. */
  ausentes: string[];
};

const semVazios = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Aplica o que veio do ZXP Tasks e devolve como a lista dela ficou aqui. */
export async function sincronizarPonteTasks(
  db: Firestore,
  pessoa: { email: string; nome: string },
  pedido: PedidoDaPonte,
  agora = Date.now(),
): Promise<RespostaDaPonte> {
  const col = db.collection("tarefas");

  for (const envio of pedido.enviar) {
    const ref = col.doc(envio.id);
    // Transação: alguém pode estar mexendo no mesmo card agora, e o rastro de
    // atividade é um array que se regrava inteiro.
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        if (envio.nova) tx.set(ref, semVazios(tarefaNovaDaPonte(envio, pessoa, agora)));
        return;
      }
      const atual = snap.data() as Task;
      // "Nova" que já existe é o outro aparelho dela que chegou antes: vale o que está aqui.
      if (envio.nova || !ehDaPessoa(atual, pessoa.email)) return;
      const mudanca = mudancaDaPonte(atual, envio.campos, pessoa.email, agora);
      if (!mudanca) return;
      tx.update(ref, Object.fromEntries(
        Object.entries(mudanca).map(([k, v]) => [k, v === undefined ? FieldValue.delete() : v]),
      ));
    });
  }

  const apagar = async (id: string, pode: (t: Task, email: string) => boolean) => {
    const ref = col.doc(id);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && pode(snap.data() as Task, pessoa.email)) tx.delete(ref);
    });
  };
  for (const id of pedido.excluir) await apagar(id, ehDaPessoa);
  for (const id of pedido.retirar) await apagar(id, podeRetirarPelaPonte);

  // Só as abertas: reler o histórico inteiro de concluídas a cada consulta
  // gastaria a cota do Firestore à toa. Igualdade + "in" usa o índice automático.
  const abertas = await col
    .where("assignedTo", "==", pessoa.email)
    .where("status", "in", ["todo", "doing"])
    .limit(LIMITE)
    .get();
  const porId = new Map<string, Task>(abertas.docs.map((d) => [d.id, d.data() as Task]));

  // As retiradas também: a que sobrou foi criada por outra pessoa, e o Tasks
  // precisa saber disso pra não trazê-la de volta quando alguém a reabrir.
  const citadas = [...new Set([...pedido.enviar.map((e) => e.id), ...pedido.conferir, ...pedido.retirar])]
    .filter((id) => !porId.has(id));
  const ausentes: string[] = [];
  if (citadas.length > 0) {
    for (const snap of await db.getAll(...citadas.map((id) => col.doc(id)))) {
      const t = snap.data() as Task | undefined;
      if (t && ehDaPessoa(t, pessoa.email)) porId.set(snap.id, t);
      else ausentes.push(snap.id);
    }
  }

  return { tarefas: [...porId].map(([id, t]) => ({ id, ...camposDaTarefa(t) })), ausentes };
}
