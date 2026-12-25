import { describe, expect, it } from "vitest";
import { estoquesDeAgencia, lerPedidosDeEstoque, quantidadeFinal } from "./soma-no-anuncio";

describe("lerPedidosDeEstoque", () => {
  it("aceita quantidade final ou soma", () => {
    expect(lerPedidosDeEstoque([{ mlb: "mlb1", somar: 440 }, { mlb: "2", quantidade: 0 }], 40)).toEqual([{ mlb: "MLB1", somar: 440 }, { mlb: "MLB2", quantidade: 0 }]);
  });
  it("descarta o ambíguo, o inválido e o repetido", () => {
    expect(lerPedidosDeEstoque([
      { mlb: "MLB1", somar: 5, quantidade: 5 }, { mlb: "MLB2" }, { mlb: "", somar: 5 }, { mlb: "MLB3", somar: 0 }, { mlb: "MLB3", somar: -4 },
      { mlb: "MLB3", somar: 1.5 }, { mlb: "MLB4", quantidade: "x" }, { mlb: "MLB5", somar: 3 }, { mlb: "MLB5", somar: 3 }, null,
    ], 40)).toEqual([{ mlb: "MLB5", somar: 3 }]);
  });
  it("respeita o máximo e o que não é lista", () => {
    expect(lerPedidosDeEstoque([{ mlb: "1", somar: 1 }, { mlb: "2", somar: 1 }], 1)).toHaveLength(1);
    expect(lerPedidosDeEstoque(undefined, 40)).toEqual([]);
  });
});

describe("quantidadeFinal", () => {
  it("soma em cima do que está no anúncio agora", () => {
    expect(quantidadeFinal({ mlb: "MLB1", somar: 440 }, 6)).toBe(446);
    expect(quantidadeFinal({ mlb: "MLB1", somar: 440 }, 4)).toBe(444);
  });
  it("quantidade final ignora o que está lá", () => {
    expect(quantidadeFinal({ mlb: "MLB1", quantidade: 10 }, 6)).toBe(10);
  });
});

describe("estoquesDeAgencia", () => {
  it("sincronizados são um estoque; o kit é outro; Full fica de fora", () => {
    const par = "MLB2+MLB3";
    expect(estoquesDeAgencia([
      { mlb: "MLB1", available: 4, logistic: "xd_drop_off" }, { mlb: "MLB2", available: 21, logistic: "xd_drop_off", poolProprio: par },
      { mlb: "MLB3", available: 21, logistic: "xd_drop_off", poolProprio: par }, { mlb: "MLB4", available: 90, logistic: "fulfillment" },
    ])).toEqual([{ mlb: "MLB1", juntos: [], disponivel: 4 }, { mlb: "MLB2", juntos: ["MLB3"], disponivel: 21 }]);
  });
});
