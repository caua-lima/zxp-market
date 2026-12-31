import { describe, expect, it } from "vitest";
import type { AdsAlteracao } from "../types";
import { lerValor, ultimasMexidas } from "./mexidas";

const e = (x: Partial<AdsAlteracao> & { em: string }): AdsAlteracao => {
  const createdAt = Date.parse(x.em);
  return { id: `adsauto_7_${createdAt}_roas`, campaignId: "7", campaignName: "Caneca", productId: "p", productName: "Caneca", nota: "", createdBy: "automatico", origem: "automatico", createdAt, tipo: "roas_alvo", ...x };
};

describe("a última mudança de verdade", () => {
  it("lê o valor como ele é gravado", () => {
    expect(lerValor("17,4x")).toBe(17.4);
    expect(lerValor("R$ 30/dia")).toBe(30);
    expect(lerValor("R$ 1.030,50/dia")).toBe(1030.5);
    expect(lerValor("sem meta")).toBeNull();
    expect(lerValor(undefined)).toBeNull();
  });

  it("ROAS e verba têm datas separadas, no dia de Brasília", () => {
    const r = ultimasMexidas([
      e({ em: "2026-03-10T12:00:00Z", valorAnterior: "14x", valorNovo: "15x" }),
      // 01:30 UTC ainda é o dia 12 em Brasília.
      e({ em: "2026-03-13T01:30:00Z", valorAnterior: "15x", valorNovo: "15,5x" }),
      e({ em: "2026-03-15T12:00:00Z", tipo: "orcamento", valorAnterior: "R$ 30/dia", valorNovo: "R$ 20/dia" }),
      e({ em: "2026-03-18T12:00:00Z", campaignId: "outra" }),
    ], "7");
    expect(r).toEqual({ roas: { dia: "2026-03-12", hora: 22.5, de: 15, para: 15.5 }, verba: { dia: "2026-03-15", hora: 9, de: 30, para: 20 } });
  });

  it("campanha nova, reativada ou com outra estratégia zera a contagem do ROAS", () => {
    const em = "2026-03-10T12:00:00Z", t = Date.parse(em);
    expect(ultimasMexidas([e({ em, tipo: "outro", id: `adsauto_7_${t}_inicio`, valorNovo: "R$ 30/dia · ROAS alvo 13x · ativa" })], "7").roas).toEqual({ dia: "2026-03-10", hora: 9, de: null, para: null });
    expect(ultimasMexidas([e({ em, tipo: "outro", id: `adsauto_7_${t}_estrategia` })], "7").roas?.dia).toBe("2026-03-10");
    expect(ultimasMexidas([e({ em, tipo: "status", valorAnterior: "pausada", valorNovo: "ativa" })], "7").roas?.dia).toBe("2026-03-10");
  });

  it("pausar, trocar o nome, mexer em anúncio e a madrugada do ML não contam", () => {
    const t = Date.parse("2026-03-10T06:20:00Z");
    expect(ultimasMexidas([
      e({ em: "2026-03-10T12:00:00Z", tipo: "status", valorAnterior: "ativa", valorNovo: "pausada" }),
      e({ em: "2026-03-10T12:00:00Z", tipo: "outro", id: "adsauto_7_1_nome" }),
      e({ em: "2026-03-10T12:00:00Z", tipo: "outro", id: "adsauto_7_1_config" }),
      e({ em: "2026-03-10T06:20:00Z", tipo: "outro", id: `adsauto_7_${t}_inicio` }),
    ], "7")).toEqual({ roas: null, verba: null });
  });
});
