import { describe, expect, it } from "vitest";
import { acharPrecoMinimo, arredondarPreco, conferirMargem, descontoQueCabe, fazerConta, precoParaSobrar, type CustosDoCanal } from "./preco";

const c = (extra: Partial<CustosDoCanal> = {}): CustosDoCanal => ({ canal: "agencias", comissao: 14, comissaoPct: 14, comissaoFixa: 0, frete: 6, custo: 40, impostoPct: 6, produto: "Garrafa", ...extra });

describe("quanto sobra", () => {
  it("é a mesma conta dos Pedidos", () => {
    expect(fazerConta(100, c())).toMatchObject({ imposto: 6, lucro: 34, margem: 34 });
  });
  it("avisa abaixo de 10%, prejuízo, falta de custo e falta de frete", () => {
    const cod = (venda: number, extra?: Partial<CustosDoCanal>) => conferirMargem(venda, [c(extra)]).map((a) => a.codigo);
    expect(cod(100)).toEqual([]);
    expect(cod(100, { custo: 66 })).toEqual(["margem_baixa_agencias"]);
    expect(cod(100, { custo: 90 })).toEqual(["margem_prejuizo_agencias"]);
    expect(cod(100, { custo: null })).toEqual(["margem_sem_custo_agencias"]);
    expect(cod(100, { frete: null })).toEqual(["margem_sem_frete_agencias"]);
    expect(conferirMargem(100, [c({ custo: 66 })])[0].texto).toBe("Agências: sobram R$ 8,00 (8%). A sua regra é no mínimo 10%.");
  });
});

describe("preço pra sobrar a margem", () => {
  it("devolve o preço exato, ou nada quando é impossível", () => {
    const p = precoParaSobrar(10, c())!; // (40 + 6) / (1 - 0,30)
    expect(p).toBe(65.72);
    expect(fazerConta(p, c({ comissao: p * 0.14 })).margem).toBeCloseTo(10, 1);
    expect(precoParaSobrar(80, c())).toBeNull();
    expect(precoParaSobrar(10, c({ custo: null }))).toBeNull();
  });
  it("arredonda pra cima em ,90", () => {
    expect([34.27, 34.9, 34.95, 78.99].map(arredondarPreco)).toEqual([34.9, 34.9, 35.9, 79.9]);
  });
  it("passou de R$ 79, refaz com o frete de lá", async () => {
    const perguntas: number[] = [];
    const custosEm = (barato: number, caro: number, custo: number) => async (preco: number) => { perguntas.push(preco); return c({ custo, frete: preco >= 79 ? caro : barato }); };
    expect(await acharPrecoMinimo(10, custosEm(6, 20, 40))).toBe(65.9);
    expect(perguntas).toEqual([78.99, 65.72]);
    // (52 + 6) / 0,7 = 82,86 passa de 79; com o frete de lá: (52 + 20) / 0,7 = 102,86
    expect(await acharPrecoMinimo(10, custosEm(6, 20, 52))).toBe(102.9);
  });
});

describe("50% de margem, com promoção depois", () => {
  it("acha o preço de 50% e até onde a promoção pode ir", async () => {
    const v = (await acharPrecoMinimo(50, async () => c()))!; // (40 + 6) / (1 - 0,70)
    expect(v).toBe(153.9);
    expect(fazerConta(v, c({ comissao: v * 0.14 })).margem).toBeGreaterThanOrEqual(50);
    const d = descontoQueCabe(v, [c()])!, naPromocao = v * (1 - d / 100);
    expect(fazerConta(naPromocao, c({ comissao: naPromocao * 0.14 })).margem).toBeGreaterThanOrEqual(15);
    expect(descontoQueCabe(v, [c(), c({ canal: "full", frete: 30 })])!).toBeLessThan(d);
  });
  it("sem custo não inventa", () => { expect(descontoQueCabe(100, [c({ custo: null })])).toBeNull(); expect(descontoQueCabe(100, [])).toBeNull(); });
});
