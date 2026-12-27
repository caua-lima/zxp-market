import { describe, expect, it } from "vitest";
import { metasDeMargem } from "./meta-de-margem";

const meta = (mes: string, metaMargem: number | null, metaMargemBruta?: number | null) => ({ mes, metaMargem, metaMargemBruta });

describe("metasDeMargem", () => {
  it("bruta e líquida são metas separadas, cada uma com o seu padrão", () => {
    expect(metasDeMargem([], "2027-03")).toEqual({ liquida: 10, bruta: 15 });
    expect(metasDeMargem([meta("2027-03", 12, 18)], "2027-03")).toEqual({ liquida: 12, bruta: 18 });
  });
  it("meta cadastrada antes do campo existir usa 15% na bruta", () => {
    expect(metasDeMargem([meta("2027-03", 10)], "2027-03")).toEqual({ liquida: 10, bruta: 15 });
    expect(metasDeMargem([meta("2027-03", null, null)], "2027-03")).toEqual({ liquida: 10, bruta: 15 });
  });
  it("vale a do mês olhado; sem ela, a mais recente", () => {
    const metas = [meta("2027-03", 10, 20), meta("2027-02", 8, 14)];
    expect(metasDeMargem(metas, "2027-02").bruta).toBe(14);
    expect(metasDeMargem(metas, "2026-10").bruta).toBe(20);
  });
});
