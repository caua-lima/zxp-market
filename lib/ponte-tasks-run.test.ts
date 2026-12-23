import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/domain/types";
import { lerPedidoDaPonte } from "@/lib/domain/ponte-tasks";
import { firestoreDeMemoria } from "@/lib/test/firestore-de-memoria";
import { sincronizarPonteTasks } from "./ponte-tasks-run";

const EU = { email: "dono@zxp.com", nome: "Dono" };
const vazio = { enviar: [], excluir: [], retirar: [], conferir: [] };
const tarefa = (over: Partial<Task>): Task => ({
  id: "t", title: "Tarefa", status: "todo", assignedTo: EU.email, createdBy: EU.email, ...over,
});

describe("ponte com o ZXP Tasks", () => {
  it("tarefa nova nasce atribuída e criada por ela, e volta na lista", async () => {
    const { db, docs } = firestoreDeMemoria();
    const r = await sincronizarPonteTasks(db, EU, {
      ...vazio,
      enviar: [{ id: "a", nova: true, campos: { title: "Etiquetas", description: "", status: "todo", priority: "alta", dueDate: null } }],
    }, 1000);
    expect(docs.get("a")).toMatchObject({
      title: "Etiquetas", assignedTo: EU.email, createdBy: EU.email, assignedToName: "Dono", createdAt: 1000,
      atividade: [{ tipo: "criada", por: EU.email, detalhe: "pelo ZXP Tasks" }],
    });
    expect(r.tarefas).toEqual([{ id: "a", title: "Etiquetas", description: "", status: "todo", priority: "alta", dueDate: null }]);
  });

  it("edição mexe só no que mudou e preserva o resto do card", async () => {
    const { db, docs } = firestoreDeMemoria({
      a: tarefa({ id: "a", title: "Velho", description: "fica", dueDate: "2026-12-30", createdBy: "gabriela@zxp.com" }),
    });
    await sincronizarPonteTasks(db, EU, { ...vazio, enviar: [{ id: "a", nova: false, campos: { status: "done", dueDate: null } }] }, 5);
    const d = docs.get("a")!;
    expect(d).toMatchObject({ title: "Velho", description: "fica", status: "done", createdBy: "gabriela@zxp.com", lastEditedBy: EU.email, updatedAt: 5 });
    expect("dueDate" in d).toBe(false);
    expect((d.atividade as unknown[]).at(-1)).toMatchObject({ tipo: "concluida", por: EU.email });
  });

  it("NUNCA lê nem altera a tarefa de outra pessoa", async () => {
    const dela = tarefa({ id: "g", title: "Da Gabriela", assignedTo: "gabriela@zxp.com", createdBy: "gabriela@zxp.com" });
    const pedi = tarefa({ id: "p", title: "Pedi pro Vitor", assignedTo: "vitor@zxp.com" });
    const { db, docs } = firestoreDeMemoria({ g: dela, p: pedi });
    const r = await sincronizarPonteTasks(db, EU, {
      enviar: [{ id: "g", nova: false, campos: { title: "invadida" } }, { id: "p", nova: true, campos: { title: "invadida" } }],
      excluir: ["g", "p"], retirar: ["g", "p"], conferir: ["g", "p"],
    });
    expect(docs.get("g")).toEqual(dela);
    expect(docs.get("p")).toEqual(pedi);
    expect(r).toEqual({ tarefas: [], ausentes: ["g", "p"] });
    expect(JSON.stringify(r)).not.toContain("Gabriela");
  });

  it("excluir no Tasks exclui aqui, mesmo o que outra pessoa pediu pra ela", async () => {
    const { db, docs } = firestoreDeMemoria({
      minha: tarefa({ id: "minha" }), pedida: tarefa({ id: "pedida", createdBy: "gabriela@zxp.com" }),
      dela: tarefa({ id: "dela", assignedTo: "gabriela@zxp.com", createdBy: "gabriela@zxp.com" }),
    });
    const r = await sincronizarPonteTasks(db, EU, { ...vazio, excluir: ["minha", "pedida", "dela", "nem-existe"] });
    expect([...docs.keys()]).toEqual(["dela"]);
    expect(r).toEqual({ tarefas: [], ausentes: [] });
  });

  it("levar pra outro projeto tira daqui só o que ela criou", async () => {
    const { db, docs } = firestoreDeMemoria({
      minha: tarefa({ id: "minha" }), pedida: tarefa({ id: "pedida", createdBy: "gabriela@zxp.com", status: "done" }),
    });
    const r = await sincronizarPonteTasks(db, EU, { ...vazio, retirar: ["minha", "pedida", "nem-existe"] });
    expect([...docs.keys()]).toEqual(["pedida"]);
    // Mesmo concluída, avisa que continua aqui.
    expect(r.tarefas.map((t) => t.id)).toEqual(["pedida"]);
    expect(r.ausentes).toEqual(["minha", "nem-existe"]);
  });

  it("editar uma que foi apagada aqui não a ressuscita: avisa que sumiu", async () => {
    const { db, docs } = firestoreDeMemoria();
    const r = await sincronizarPonteTasks(db, EU, { ...vazio, enviar: [{ id: "x", nova: false, campos: { title: "oi" } }] });
    expect(docs.size).toBe(0);
    expect(r.ausentes).toEqual(["x"]);
  });

  it("o mesmo envio repetido (retry, segundo aparelho) não duplica nem desfaz o que mudou aqui", async () => {
    const { db, docs } = firestoreDeMemoria();
    const envio = { id: "a", nova: true, campos: { title: "Original" } };
    await sincronizarPonteTasks(db, EU, { ...vazio, enviar: [envio] });
    docs.get("a")!.title = "Mudou no Market";
    const r = await sincronizarPonteTasks(db, EU, { ...vazio, enviar: [envio] });
    expect(docs.size).toBe(1);
    expect(r.tarefas[0].title).toBe("Mudou no Market");
  });

  it("não lê o histórico de concluídas a cada consulta", async () => {
    const concluidas = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [`c${i}`, tarefa({ id: `c${i}`, status: "done" })]),
    );
    const { db, leituras } = firestoreDeMemoria({ ...concluidas, a: tarefa({ id: "a" }) });
    const r = await sincronizarPonteTasks(db, EU, { ...vazio, conferir: ["a", "c1"] });
    expect(r.tarefas.map((t) => t.id)).toEqual(["a", "c1"]);
    expect(leituras()).toBe(2);
  });
});

describe("lerPedidoDaPonte", () => {
  it("aceita o pedido vazio e o completo", () => {
    expect(lerPedidoDaPonte({})).toEqual(vazio);
    expect(lerPedidoDaPonte({ enviar: [{ id: "a", nova: true, campos: { title: " Oi ", dueDate: "2026-12-24" } }] })?.enviar[0].campos)
      .toEqual({ title: "Oi", dueDate: "2026-12-24" });
  });
  it.each([
    [null], [[]], ["x"],
    [{ excluir: ["a/b"] }], [{ retirar: [null] }], [{ conferir: [1] }], [{ enviar: "x" }],
    [{ conferir: Array.from({ length: 201 }, (_, i) => `i${i}`) }],
    [{ enviar: [{ id: "a", nova: true, campos: {} }] }],
    [{ enviar: [{ id: "a", nova: false, campos: { status: "feito" } }] }],
    [{ enviar: [{ id: "a", nova: false, campos: { priority: "high" } }] }],
    [{ enviar: [{ id: "a", nova: false, campos: { dueDate: "24/12/2026" } }] }],
    [{ enviar: [{ id: "a", nova: false, campos: { title: "  " } }] }],
  ])("recusa %j", (corpo) => expect(lerPedidoDaPonte(corpo)).toBeNull());

  it("ignora campo que não é da ponte (responsável, autoria)", () => {
    const p = lerPedidoDaPonte({ enviar: [{ id: "a", nova: false, campos: { title: "x", assignedTo: "outro@zxp.com", createdBy: "eu" } }] });
    expect(p?.enviar[0].campos).toEqual({ title: "x" });
  });
});
