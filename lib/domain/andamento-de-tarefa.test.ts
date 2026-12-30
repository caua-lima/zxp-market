import { describe, expect, it } from "vitest";
import { avaliarAndamento, respostaDe, textoDoAndamento, travamentoDe } from "./andamento-de-tarefa";
import { JANELA_DA_ATRIBUICAO_MS } from "./atribuicao-de-tarefa";
import type { Task, TaskAtividade } from "./types";

const AGORA = 1_800_000_000_000, CHEFE = "chefe@zxp.com", ELA = "equipe@zxp.com";
const ev = (tipo: TaskAtividade["tipo"], por: string, detalhe?: string, em = AGORA - 1000): TaskAtividade => ({ tipo, por, em, detalhe });
const tarefa = (atividade: TaskAtividade[], over: Partial<Task> = {}) => ({
  id: "t1", title: "Contar as caixas", status: "todo" as const, assignedTo: ELA, createdBy: CHEFE, atividade, ...over,
});

describe("travamentoDe", () => {
  it("travou: mostra o motivo; mudar de coluna ou de dia não destrava", () => {
    expect(travamentoDe(tarefa([ev("travou", ELA, "falta fita")]))?.motivo).toBe("falta fita");
    expect(travamentoDe(tarefa([ev("travou", ELA, "falta fita"), ev("movida", ELA)]))?.motivo).toBe("falta fita");
  });
  it("responder, concluir ou passar pra outra pessoa destrava", () => {
    for (const tipo of ["destravou", "concluida", "atribuida"] as const) {
      expect(travamentoDe(tarefa([ev("travou", ELA, "x"), ev(tipo, CHEFE)]))).toBeNull();
    }
    expect(travamentoDe(tarefa([ev("travou", ELA, "x")], { status: "done" }))).toBeNull();
    expect(travamentoDe(tarefa([]))).toBeNull();
  });
  it("a resposta fica visível até a tarefa travar de novo", () => {
    const t = [ev("travou", ELA, "x"), ev("destravou", CHEFE, "pega no armário")];
    expect(respostaDe(tarefa(t))).toBe("pega no armário");
    expect(respostaDe(tarefa([...t, ev("travou", ELA, "acabou")]))).toBeNull();
  });
});

describe("avaliarAndamento", () => {
  it("concluir e travar avisam quem criou; liberar avisa quem executa", () => {
    expect(avaliarAndamento(tarefa([ev("concluida", ELA)], { status: "done" }), ELA, AGORA)).toMatchObject({ ok: true, tipo: "task_done", destinatario: CHEFE });
    expect(avaliarAndamento(tarefa([ev("travou", ELA, "falta fita")]), ELA, AGORA)).toMatchObject({ ok: true, tipo: "task_blocked", destinatario: CHEFE, texto: "falta fita" });
    expect(avaliarAndamento(tarefa([ev("destravou", CHEFE, "ok")]), CHEFE, AGORA)).toMatchObject({ ok: true, tipo: "task_unblocked", destinatario: ELA });
  });
  it("não avisa a própria pessoa", () => {
    expect(avaliarAndamento(tarefa([ev("concluida", CHEFE)], { status: "done" }), CHEFE, AGORA)).toEqual({ ok: false, motivo: "proprio" });
    expect(avaliarAndamento(tarefa([ev("destravou", ELA)]), ELA, AGORA)).toEqual({ ok: false, motivo: "proprio" });
  });
  it("recusa evento de outra pessoa, antigo ou que não combina com a situação", () => {
    expect(avaliarAndamento(tarefa([ev("travou", ELA)]), "intruso@zxp.com", AGORA)).toEqual({ ok: false, motivo: "outra_pessoa" });
    expect(avaliarAndamento(tarefa([ev("travou", ELA, "x", AGORA - JANELA_DA_ATRIBUICAO_MS - 1)]), ELA, AGORA)).toEqual({ ok: false, motivo: "evento_antigo" });
    expect(avaliarAndamento(tarefa([ev("concluida", ELA)]), ELA, AGORA)).toEqual({ ok: false, motivo: "sem_evento" });
    expect(avaliarAndamento(tarefa([ev("movida", ELA)]), ELA, AGORA)).toEqual({ ok: false, motivo: "sem_evento" });
    expect(avaliarAndamento(tarefa([ev("travou", ELA)], { createdBy: undefined }), ELA, AGORA)).toEqual({ ok: false, motivo: "sem_destinatario" });
  });
  it("repetir a chamada é a mesma chave", () => {
    const t = tarefa([ev("travou", ELA)]);
    const a = avaliarAndamento(t, ELA, AGORA), b = avaliarAndamento(t, ELA, AGORA + 5000);
    expect(a.ok && b.ok && a.dedupeKey === b.dedupeKey).toBe(true);
  });
  it("a resposta que chega pra quem executa não diz de quem veio", () => {
    const a = avaliarAndamento(tarefa([ev("destravou", CHEFE, "pode seguir")]), CHEFE, AGORA);
    const texto = a.ok ? JSON.stringify(textoDoAndamento(a, "Chefia")) : "Chefia";
    expect(texto).not.toContain("Chefia");
    expect(texto).toContain("pode seguir");
  });
  it("o texto diz quem, o quê e o motivo", () => {
    const a = avaliarAndamento(tarefa([ev("travou", ELA, "falta fita")]), ELA, AGORA);
    expect(a.ok && textoDoAndamento(a, "Ana")).toEqual({ title: "Tarefa travada", body: 'Ana travou em "Contar as caixas": falta fita' });
  });
});
