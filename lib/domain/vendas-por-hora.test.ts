import { describe, expect, it } from "vitest";
import { melhorHora, somarHoras, vendasPorHora } from "./vendas-por-hora";

describe("vendas por hora", () => {
  const horas = vendasPorHora([
    { em: "2026-03-08T23:13:00.000-04:00", valor: 10, compra: "a" }, // 00:13 do dia 9 em Brasília
    { em: "2026-03-09T13:59:00.000-04:00", valor: 20.1, compra: "p" },
    { em: "2026-03-09T14:01:00.000-04:00", valor: 5.2, compra: "p" },
    { em: "sem data", valor: 99, compra: "x" },
  ]);
  it("usa o relógio de Brasília, e a venda da meia-noite cai na hora 0", () => {
    expect(horas[0]).toEqual({ valor: 10, vendas: 1 });
    expect(horas).toHaveLength(24);
  });
  it("a compra com dois pedidos é uma venda só, e nenhum real se perde", () => {
    expect([horas[14], horas[15]]).toEqual([{ valor: 20.1, vendas: 1 }, { valor: 5.2, vendas: 0 }]);
    expect(horas.reduce((s, h) => s + h.valor, 0)).toBeCloseTo(35.3);
  });
  it("o balcão soma na hora dele", () => {
    expect(somarHoras(horas, vendasPorHora([{ em: "2026-03-09T00:30:00-03:00", valor: 7, compra: "b" }]))[0]).toEqual({ valor: 17, vendas: 2 });
  });
  it("aponta a melhor hora, e dia sem venda não tem nenhuma", () => {
    expect(melhorHora(horas)).toEqual({ hora: 14, valor: 20.1 });
    expect(melhorHora(vendasPorHora([]))).toBeNull();
  });
});
