import { describe, expect, it } from "vitest";
import { decidirCriacaoDaFila, instanteEmMs } from "./reparo-outbox";

const H = 3600_000;
const DIA = 24 * H;
const T0 = 1_800_000_000_000;
const base = { filaExiste: false, temLapide: false, instanteDoFato: null, validadeMs: 6 * H, agora: T0 };

describe("decidirCriacaoDaFila (N01)", () => {
  it("fila que já existe nunca é recriada", () => {
    expect(decidirCriacaoDaFila({ ...base, filaExiste: true, temLapide: true })).toEqual({ acao: "existia" });
  });

  it("com lápide da limpeza, não recria — mesmo que o fato fosse recente", () => {
    expect(decidirCriacaoDaFila({ ...base, temLapide: true, instanteDoFato: T0 - 1000 })).toEqual({ acao: "lapide" });
  });

  it("evento de 15 dias atrás sem fila e sem lápide (legado limpo antes do conserto): vencido, não reenvia", () => {
    const d = decidirCriacaoDaFila({ ...base, instanteDoFato: T0 - 15 * DIA });
    expect(d.acao).toBe("vencido");
  });

  it("falha inicial recuperável: evento de 10 min sem fila → cria com a base NO FATO, não em agora", () => {
    const fato = T0 - 10 * 60_000;
    expect(decidirCriacaoDaFila({ ...base, instanteDoFato: fato })).toEqual({ acao: "criar", base: fato });
  });

  it("retry não rejuvenesce: fato de 5h59 ainda cria; de 6h01 já não", () => {
    expect(decidirCriacaoDaFila({ ...base, instanteDoFato: T0 - (6 * H - 60_000) }).acao).toBe("criar");
    expect(decidirCriacaoDaFila({ ...base, instanteDoFato: T0 - (6 * H + 60_000) }).acao).toBe("vencido");
  });

  it("sem instante do fato (resumo, evento novo), a base é agora — o comportamento de sempre", () => {
    expect(decidirCriacaoDaFila(base)).toEqual({ acao: "criar", base: T0 });
  });

  it("fechamento agendado conta a validade a partir de entregarApos", () => {
    expect(decidirCriacaoDaFila({ ...base, instanteDoFato: T0 - 7 * H, entregarApos: T0 + 60_000 }).acao).toBe("criar");
  });

  it("fato no futuro (relógio torto) não ganha prazo extra", () => {
    expect(decidirCriacaoDaFila({ ...base, instanteDoFato: T0 + DIA })).toEqual({ acao: "criar", base: T0 });
  });
});

describe("instanteEmMs", () => {
  it("aceita número e Timestamp; recusa lixo", () => {
    expect(instanteEmMs(T0)).toBe(T0);
    expect(instanteEmMs({ toMillis: () => T0 })).toBe(T0);
    expect(instanteEmMs(undefined)).toBeNull();
    expect(instanteEmMs("ontem")).toBeNull();
    expect(instanteEmMs(0)).toBeNull();
  });
});
