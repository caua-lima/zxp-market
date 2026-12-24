import { describe, expect, it } from "vitest";
import { calcularMetaDiaria, degrausDoDia, idealAteHoje, lerEscada, type EntradaMetaDiaria } from "./meta-diaria";

function entrada(over: Partial<EntradaMetaDiaria> = {}): EntradaMetaDiaria {
  return {
    metaAtiva: 22000,
    faturamentoMes: 19125.91,
    faturamentoHoje: 1218.86,
    diasRestantes: 8,
    diasNoMes: 31,
    ...over,
  };
}

describe("calcularMetaDiaria — persegue a meta VIGENTE", () => {
  it("o caso real: Meta 3 em 22k não anuncia meta batida", () => {
    // Bug corrigido: com meta1 (já batida) o alvo dava 0 e a tela mostrava
    // "meta do mês batida" com 100%, enquanto a Meta 3 estava em 87%.
    const { diaria } = calcularMetaDiaria(entrada());
    const ateOntem = 19125.91 - 1218.86;
    expect(diaria).toBeCloseTo((22000 - ateOntem) / 8, 2);
    expect(diaria).toBeGreaterThan(0);
  });

  it("meta MENOR já batida daria zero — é a diferença que o bug escondia", () => {
    const comMeta1 = calcularMetaDiaria(entrada({ metaAtiva: 15000 }));
    const comMeta3 = calcularMetaDiaria(entrada({ metaAtiva: 22000 }));
    expect(comMeta1.diaria).toBe(0);
    expect(comMeta3.diaria).toBeGreaterThan(0);
  });

  it("meta do mês de fato batida devolve 0, não negativo", () => {
    const { diaria } = calcularMetaDiaria(entrada({ metaAtiva: 10000, faturamentoMes: 19000 }));
    expect(diaria).toBe(0);
  });
});

describe("calcularMetaDiaria — usa o acumulado até ONTEM", () => {
  it("venda de hoje não reduz o alvo de hoje", () => {
    // Se usasse o acumulado com hoje, o alvo cairia a cada venda e o
    // ponteiro nunca sairia do lugar.
    const semVenda = calcularMetaDiaria(entrada({ faturamentoMes: 17907.05, faturamentoHoje: 0 }));
    const comVenda = calcularMetaDiaria(entrada({ faturamentoMes: 19125.91, faturamentoHoje: 1218.86 }));
    expect(comVenda.diaria).toBeCloseTo(semVenda.diaria!, 2);
  });

  it("faturamento de hoje maior que o do mês não vira acumulado negativo", () => {
    const { diaria } = calcularMetaDiaria(entrada({ faturamentoMes: 100, faturamentoHoje: 500 }));
    expect(diaria).toBeCloseTo(22000 / 8, 2);
  });
});

describe("calcularMetaDiaria — meta plana e períodos fora do mês", () => {
  it("a plana é a meta ÷ dias do mês", () => {
    expect(calcularMetaDiaria(entrada()).plana).toBeCloseTo(22000 / 31, 4);
  });

  it("a plana também segue a meta ativa, não a primeira", () => {
    expect(calcularMetaDiaria(entrada({ metaAtiva: 22000 })).plana).toBeCloseTo(22000 / 31, 4);
    expect(calcularMetaDiaria(entrada({ metaAtiva: 15000 })).plana).toBeCloseTo(15000 / 31, 4);
  });

  it("período que não é o mês atual cai na plana", () => {
    const r = calcularMetaDiaria(entrada({ diasRestantes: null }));
    expect(r.diaria).toBeCloseTo(r.plana!, 4);
  });

  it("último dia do mês concentra tudo que falta", () => {
    const r = calcularMetaDiaria(entrada({ diasRestantes: 1, faturamentoMes: 20000, faturamentoHoje: 0 }));
    expect(r.diaria).toBeCloseTo(2000, 2);
  });
});

describe("calcularMetaDiaria — sem meta", () => {
  it("meta zero ou negativa não inventa alvo", () => {
    expect(calcularMetaDiaria(entrada({ metaAtiva: 0 })).diaria).toBeNull();
    expect(calcularMetaDiaria(entrada({ metaAtiva: -5 })).diaria).toBeNull();
  });

  it("mês sem dias não divide por zero", () => {
    expect(calcularMetaDiaria(entrada({ diasNoMes: 0 })).diaria).toBeNull();
  });
});

describe("idealAteHoje — o ritmo esperado até agora", () => {
  it("o caso real do painel: 22k em 31 dias, dia 24", () => {
    expect(idealAteHoje(22000, 24, 31)).toBeCloseTo(17032.26, 2);
  });

  it("segue a meta ativa: Meta 3 dá um ideal maior que a Meta 1", () => {
    expect(idealAteHoje(22000, 24, 31)).toBeGreaterThan(idealAteHoje(15000, 24, 31));
  });

  it("no último dia o ideal é a meta inteira", () => {
    expect(idealAteHoje(22000, 31, 31)).toBeCloseTo(22000, 2);
  });

  it("dia além do mês não passa da meta", () => {
    expect(idealAteHoje(22000, 45, 31)).toBeCloseTo(22000, 2);
  });

  it("sem meta é zero, sem divisão por zero", () => {
    expect(idealAteHoje(0, 24, 31)).toBe(0);
    expect(idealAteHoje(22000, 24, 0)).toBe(0);
  });
});

// Exemplo fictício: metas do mês 60/70/80 mil, 40 mil até ontem, 12 dias faltando.
// Alvos de hoje: 20.000/12, 30.000/12 e 40.000/12 = 1.666,67 · 2.500 · 3.333,33.
describe("escada do dia — Meta 1, 2 e 3 de hoje", () => {
  const base = { metas: [60000, 70000, 80000], faturamentoMes: 40000, faturamentoHoje: 0, diasRestantes: 12, diasNoMes: 31 };

  it("cada meta do mês vira um alvo de hoje, com a mesma conta", () => {
    const d = degrausDoDia(base);
    expect(d.map((x) => x.num)).toEqual([1, 2, 3]);
    expect(d[0].alvo).toBeCloseTo(1666.67, 2);
    expect(d[1].alvo).toBeCloseTo(2500, 2);
    expect(d[2].alvo).toBeCloseTo(3333.33, 2);
    expect(d[1].plana).toBeCloseTo(70000 / 31, 6);
  });

  it("os alvos ficam parados o dia todo: vender hoje não muda nenhum deles", () => {
    const cedo = degrausDoDia(base);
    const tarde = degrausDoDia({ ...base, faturamentoMes: 42000, faturamentoHoje: 2000 });
    expect(tarde.map((x) => x.alvo)).toEqual(cedo.map((x) => x.alvo));
  });

  it("bater o alvo da Meta 1 de hoje passa pro da Meta 2, contando o total do dia", () => {
    const d = degrausDoDia(base);
    const antes = lerEscada(d, 1000)!;
    expect(antes).toMatchObject({ batidos: 0, todos: false, mesBatido: false });
    expect(antes.degrau.num).toBe(1);

    const depois = lerEscada(d, 1700)!;
    expect(depois.degrau.num).toBe(2);
    expect(depois.batidos).toBe(1);
    expect(depois.pct).toBeCloseTo(68, 6); // 1.700 de 2.500: não recomeça do zero
    expect(depois.falta).toBeCloseTo(800, 6);
  });

  it("no valor exato do alvo o degrau conta como batido", () => {
    const d = degrausDoDia({ ...base, metas: [70000, 80000], diasRestantes: 10 });
    expect(lerEscada(d, 3000)!.degrau.num).toBe(2); // 30.000 ÷ 10 = 3.000
  });

  it("uma venda grande pode pular dois degraus de uma vez", () => {
    expect(lerEscada(degrausDoDia(base), 2600)).toMatchObject({ batidos: 2, degrau: { num: 3 } });
  });

  it("bateu os três: fica no último, com tudo batido", () => {
    const l = lerEscada(degrausDoDia(base), 3500)!;
    expect(l).toMatchObject({ batidos: 3, todos: true, mesBatido: false, falta: 0, degrau: { num: 3 } });
    expect(l.pct).toBeCloseTo(105, 0);
  });

  it("degrau que o mês passou antes de hoje começa batido, com alvo 0", () => {
    const d = degrausDoDia({ ...base, faturamentoMes: 65000 });
    expect(d[0].alvo).toBe(0);
    expect(lerEscada(d, 0)).toMatchObject({ batidos: 1, degrau: { num: 2 } });
  });

  it("mês inteiro batido antes de hoje: sem alvo, sem dividir por zero", () => {
    const l = lerEscada(degrausDoDia({ ...base, faturamentoMes: 90000 }), 0)!;
    expect(l).toMatchObject({ batidos: 3, todos: true, mesBatido: true, pct: 100, falta: 0 });
  });

  it("meta não configurada fica de fora, e a numeração segue a das metas que existem", () => {
    const d = degrausDoDia({ ...base, metas: [60000, null, 80000] });
    expect(d.map((x) => [x.num, x.metaDoMes])).toEqual([[1, 60000], [2, 80000]]);
    expect(degrausDoDia({ ...base, metas: [0, null, undefined] })).toEqual([]);
    expect(lerEscada([], 100)).toBeNull();
  });

  it("período que não é o mês atual: cada degrau é o ritmo plano", () => {
    const d = degrausDoDia({ ...base, diasRestantes: null });
    expect(d[0].alvo).toBeCloseTo(60000 / 31, 6);
  });
});
