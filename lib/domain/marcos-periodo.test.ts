import { describe, expect, it } from "vitest";
import { DEGRAUS_FATURAMENTO } from "./marcos";
import { FRESCOR_MARCOS_MS, planejarDegraus, type EstadoDoPeriodo } from "./marcos-periodo";

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const plano = (valorAtual: number, estado: EstadoDoPeriodo | null, over: { global?: number | null; agora?: number } = {}) =>
  planejarDegraus({
    degraus: DEGRAUS_FATURAMENTO, valorAtual, estado,
    ultimaAvaliacaoGlobal: over.global === undefined ? null : over.global,
    agora: over.agora ?? T0, frescorMs: FRESCOR_MARCOS_MS,
  });

describe("planejarDegraus — marcos do período (N03)", () => {
  it("R$ 14.990 → R$ 15.010 com avaliação recente: UM aviso, com push", () => {
    const p = plano(15_010, { maiorDegrau: 10_000, ultimoValor: 14_990, avaliadoEm: T0 - 5 * MIN });
    expect(p).toMatchObject({ degrau: 15_000, comPush: true, cruzados: 1, motivo: "recente" });
    expect(p.proximoEstado.maiorDegrau).toBe(15_000);
  });

  it("R$ 15.010 → R$ 14.900 → R$ 15.100 no mesmo mês: não comemora o mesmo degrau duas vezes", () => {
    const e1 = plano(15_010, { maiorDegrau: 10_000, ultimoValor: 14_990, avaliadoEm: T0 - 5 * MIN }).proximoEstado;
    const queda = plano(14_900, e1, { agora: T0 + 5 * MIN });
    expect(queda.degrau).toBeNull();
    expect(queda.proximoEstado.maiorDegrau).toBe(15_000);
    const volta = plano(15_100, queda.proximoEstado, { agora: T0 + 10 * MIN });
    expect(volta.degrau).toBeNull();
  });

  it("bootstrap em R$ 32 mil sem estado nenhum: registra só o maior, SEM push", () => {
    const p = plano(32_000, null);
    expect(p).toMatchObject({ degrau: 30_000, comPush: false, motivo: "bootstrap", cruzados: 6 });
    expect(p.proximoEstado.maiorDegrau).toBe(30_000);
  });

  it("R$ 14 mil → R$ 26 mil numa atualização recente: consolida no maior (25 mil), um push só", () => {
    const p = plano(26_000, { maiorDegrau: 10_000, ultimoValor: 14_000, avaliadoEm: T0 - 10 * MIN });
    expect(p).toMatchObject({ degrau: 25_000, comPush: true, cruzados: 3 });
  });

  it("última avaliação há 5 dias (painel fechado, worker parado): vira histórico, sem festa retroativa", () => {
    const p = plano(20_000, { maiorDegrau: 10_000, ultimoValor: 11_000, avaliadoEm: T0 - 5 * 24 * 60 * MIN });
    expect(p).toMatchObject({ degrau: 20_000, comPush: false, motivo: "atrasado" });
  });

  it("dia/mês que acabou de começar, com avaliação recente de outro período: o cruzamento é recente", () => {
    const p = plano(6_000, null, { global: T0 - 4 * MIN });
    expect(p).toMatchObject({ degrau: 5_000, comPush: true });
  });

  it("período novo, mas a última avaliação de tudo foi há horas: histórico, sem push", () => {
    expect(plano(6_000, null, { global: T0 - 3 * 60 * MIN })).toMatchObject({ degrau: 5_000, comPush: false, motivo: "atrasado" });
  });

  it("nada novo: nada a avisar, mas o estado registra a avaliação", () => {
    const p = plano(12_000, { maiorDegrau: 10_000, ultimoValor: 11_000, avaliadoEm: T0 - MIN });
    expect(p.degrau).toBeNull();
    expect(p.proximoEstado).toEqual({ maiorDegrau: 10_000, ultimoValor: 12_000, avaliadoEm: T0 });
  });

  it("valor inválido ou zero não cria nem apaga degrau", () => {
    const p = plano(Number.NaN, { maiorDegrau: 10_000, ultimoValor: 11_000, avaliadoEm: T0 - MIN });
    expect(p.degrau).toBeNull();
    expect(p.proximoEstado.maiorDegrau).toBe(10_000);
  });
});
