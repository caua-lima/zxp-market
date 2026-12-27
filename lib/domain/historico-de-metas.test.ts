import { describe, expect, it } from "vitest";
import { anosDoHistorico, eixoRedondo, fraseDaSituacao, maiorValor, mesCurto, mesesParaBuscar, montarHistorico, reaisCurto, resumirAno } from "./historico-de-metas";
import type { GoalEntry } from "./types";

const meta = (mes: string, m1: number, p: Partial<GoalEntry> = {}): GoalEntry => ({ id: `g${mes}`, mes, meta1: m1, meta2: null, meta3: null, metaMargem: 10, metaDiaria: null, meta2Diaria: null, meta3Diaria: null, metaLucro: null, ...p });
const res = (faturamento: number, margem: number | null = 12) => ({ faturamento, lucro: margem == null ? null : faturamento * 0.1, margem });
const hoje = { mes: "2027-03", dia: 10, diasNoMes: 31 };
const entradas = [meta("2027-12", 900), meta("2027-04", 400), meta("2027-03", 310, { meta2: 400, meta3: 500 }), meta("2027-02", 200, { meta2: 250 }), meta("2027-01", 100), meta("2026-12", 100)];
const resultados = { "2027-03": res(100), "2027-02": res(260, 8), "2027-01": res(90), "2026-12": res(100) };
const meses = montarHistorico(entradas, resultados, hoje);
const de = (m: string) => meses.find((x) => x.mes === m)!;

describe("montarHistorico", () => {
  it("em ordem de calendário, com a situação de cada mês", () => {
    expect(meses.map((m) => [m.mes, m.situacao])).toEqual([["2026-12", "bateu"], ["2027-01", "abaixo"], ["2027-02", "bateu"], ["2027-03", "andamento"], ["2027-04", "futuro"], ["2027-12", "futuro"]]);
  });
  it("conta quantas metas bateu, o percentual e a diferença contra a Meta 1", () => {
    expect(de("2027-02")).toMatchObject({ batidas: 2, pct: 130, diferenca: 60, margemNaMeta: false });
    expect(de("2027-01")).toMatchObject({ batidas: 0, pct: 90, diferenca: -10, margemNaMeta: true });
    expect(de("2026-12").batidas).toBe(1);
  });
  it("projeta só o mês em andamento, e ele já pode ter batido", () => {
    expect(de("2027-03").projecao).toBe(310);
    expect(de("2027-02").projecao).toBeNull();
    expect(montarHistorico([meta("2027-03", 50)], resultados, hoje)[0].situacao).toBe("bateu");
    expect(montarHistorico([meta("2027-03", 500)], resultados, { ...hoje, dia: 31 })[0].projecao).toBeNull();
  });
  it("carregando, falhou e sem permissão de ver margem são coisas diferentes", () => {
    const [a] = montarHistorico([meta("2027-02", 200)], {}, hoje), [b] = montarHistorico([meta("2027-02", 200)], { "2027-02": null }, hoje);
    expect([a.situacao, b.situacao]).toEqual(["carregando", "sem_dado"]);
    expect(montarHistorico([meta("2027-02", 200)], { "2027-02": res(250, null) }, hoje)[0]).toMatchObject({ situacao: "bateu", margemNaMeta: null });
  });
  it("mês com meta duplicada aparece uma vez, com a mais recente", () => {
    const l = montarHistorico([meta("2027-02", 300, { id: "nova" }), meta("2027-02", 200, { id: "velha" })], resultados, hoje);
    expect(l.map((m) => m.id)).toEqual(["nova"]);
  });
});

describe("o ano", () => {
  const de2027 = meses.filter((m) => m.mes.startsWith("2027"));
  it("resume os meses fechados sem contar o que está em andamento nem o plano", () => {
    expect(resumirAno(de2027, hoje.mes)).toMatchObject({ fechados: 2, bateram: 1, realizado: 450, planejado: 610, melhor: { mes: "2027-02", pct: 130 }, margemMedida: 2, margemNaMeta: 1, planoDoAno: 1910, planoMaximo: 2150 });
  });
  it("ano só com plano não inventa resultado", () => {
    expect(resumirAno(montarHistorico([meta("2028-01", 100)], {}, hoje), hoje.mes)).toMatchObject({ fechados: 0, realizado: 0, planejado: 0, melhor: null, planoDoAno: 100 });
  });
  it("separa por ano e só consulta mês que já começou, o atual primeiro", () => {
    expect(anosDoHistorico(meses)).toEqual(["2026", "2027"]);
    expect(mesesParaBuscar(entradas, hoje.mes)).toEqual(["2027-03", "2027-02", "2027-01", "2026-12"]);
  });
});

describe("o desenho", () => {
  it("eixo redondo e nunca menor que o maior valor", () => {
    expect(eixoRedondo(47_000)).toEqual({ topo: 50_000, marcas: [0, 10_000, 20_000, 30_000, 40_000, 50_000] });
    expect(eixoRedondo(400_000).topo).toBe(400_000);
    expect(eixoRedondo(0)).toEqual({ topo: 1, marcas: [0] });
    for (const v of [3, 99, 1234, 316_000, 2.4e6]) expect(eixoRedondo(v).topo).toBeGreaterThanOrEqual(v);
    expect(maiorValor(meses)).toBe(900);
  });
  it("texto curto e frase da situação", () => {
    expect([reaisCurto(40_000), reaisCurto(2.4e6), reaisCurto(800)]).toEqual(["R$ 40 mil", "R$ 2,4 mi", "R$ 800"]);
    expect([mesCurto("2027-03"), fraseDaSituacao(de("2027-02")), fraseDaSituacao(de("2027-01")), fraseDaSituacao(de("2026-12"))]).toEqual(["mar", "Bateu a Meta 2", "Não bateu", "Bateu a meta"]);
  });
});
