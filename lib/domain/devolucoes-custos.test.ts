import { describe, expect, it } from "vitest";
import { classificar, resultadoDoCaso, resumir, somarDinheiro, type Pagamento } from "./devolucoes-custos";

// Valores REAIS lidos do Mercado Pago em 29/11/2026.
const enc = (nome: string, valor: number, devolvido = 0) => ({ nome, valor, devolvido });
const devolvida: Pagamento = { status: "refunded", valor: 45.4, reembolsos: [{ valor: 45.4, detalhe: "bpp_refunded" }],
  encargos: [enc("shp_cross_docking", 22.05), enc("mp_financing_1x_fee", 0.13, 0.13), enc("mp_processing_fee", 1.25, 1.25), enc("ml_sale_fee", 4.98, 4.98)] };
const naoEntregue: Pagamento = { status: "refunded", valor: 45.8, reembolsos: [{ valor: 45.8, detalhe: "bpp_refunded" }],
  encargos: [enc("shp_cross_docking", 34.76, 34.76), enc("mp_processing_fee", 0.05, 0.05), enc("ml_sale_fee", 6.37, 6.37)] };
const coberta: Pagamento = { status: "refunded", valor: 19.53, reembolsos: [{ valor: 19.53, detalhe: "bpp_covered" }],
  encargos: [enc("mp_processing_fee", 0.01), enc("ml_sale_fee", 1.65)] };
const parcial: Pagamento = { status: "approved", valor: 59.8, reembolsos: [{ valor: 29.9, detalhe: "partially_refunded" }],
  encargos: [enc("coupon_fee", 0.44, 0.22), enc("mp_financing_1x_fee", 0.07, 0.04), enc("mp_processing_fee", 1.64, 0.82), enc("ml_sale_fee", 6.61, 3.31)] };

describe("casos reais", () => {
  it("devolução: perde o frete de ida (22,05) e o de volta (31,50)", () => {
    const d = somarDinheiro([devolvida]);
    expect(classificar({ statusDoPedido: "cancelled", envio: "delivered", temEnvioDeVolta: true, dinheiro: d, reclamacao: { tipo: "mediations", status: "closed", resolucao: "item_returned" } })).toBe("devolucao");
    expect(resultadoDoCaso({ categoria: "devolucao", dinheiro: d, freteDeVolta: 31.5, cmv: 26, avariado: false, vendaContadaNoDre: false }))
      .toEqual({ custo: 53.55, custoDeFreteETarifa: 53.55, custoDoProduto: 0, custoDoReembolso: 0, ajusteNoDre: -53.55 });
    // Se voltar avariado, o produto também é perda.
    expect(resultadoDoCaso({ categoria: "devolucao", dinheiro: d, freteDeVolta: 31.5, cmv: 26, avariado: true, vendaContadaNoDre: false })).toMatchObject({ custo: 79.55, custoDoProduto: 26, ajusteNoDre: -79.55 });
  });

  it("não entregue: tudo voltou — 0 a 0", () => {
    const d = somarDinheiro([naoEntregue]);
    expect(classificar({ statusDoPedido: "cancelled", motivoCancelamento: "shipment_not_delivered", envio: "not_delivered", temEnvioDeVolta: false, dinheiro: d })).toBe("nao_entregue");
    expect(resultadoDoCaso({ categoria: "nao_entregue", dinheiro: d, freteDeVolta: 0, cmv: 18, avariado: false, vendaContadaNoDre: false }))
      .toEqual({ custo: 0, custoDeFreteETarifa: 0, custoDoProduto: 0, custoDoReembolso: 0, ajusteNoDre: 0 });
  });

  it("coberta pelo ML: o dinheiro fica (17,87), o produto não volta", () => {
    const d = somarDinheiro([coberta]);
    expect(d).toMatchObject({ cobertoPeloML: 19.53, reembolsadoDeVoce: 0, encargosRetidos: 1.66 });
    expect(classificar({ statusDoPedido: "cancelled", envio: "delivered", temEnvioDeVolta: false, dinheiro: d, reclamacao: { tipo: "mediations", status: "closed" } })).toBe("coberta_ml");
    expect(resultadoDoCaso({ categoria: "coberta_ml", dinheiro: d, freteDeVolta: 0, cmv: 13, avariado: false, vendaContadaNoDre: false }))
      .toEqual({ custo: 0, custoDeFreteETarifa: 0, custoDoProduto: 0, custoDoReembolso: 0, ajusteNoDre: 4.87 });
  });

  it("coberta pelo ML só custa se o que ficou não pagar o produto; pedido ainda no DRE também não custa", () => {
    const d = somarDinheiro([coberta]), caso = { categoria: "coberta_ml" as const, dinheiro: d, freteDeVolta: 0, avariado: false };
    expect(resultadoDoCaso({ ...caso, cmv: 20, vendaContadaNoDre: false })).toMatchObject({ custo: 2.13, custoDoProduto: 2.13, ajusteNoDre: -2.13 });
    expect(resultadoDoCaso({ ...caso, cmv: 13, vendaContadaNoDre: true })).toMatchObject({ custo: 0, ajusteNoDre: 0 });
  });

  it("reembolso cheio sem o produto voltar: perde o produto e as tarifas retidas, no DRE ou fora dele", () => {
    const d = somarDinheiro([devolvida]), caso = { categoria: "reembolso_sem_devolucao" as const, dinheiro: d, freteDeVolta: 0, cmv: 26, avariado: false };
    expect(resultadoDoCaso({ ...caso, vendaContadaNoDre: false })).toMatchObject({ custo: 48.05, custoDeFreteETarifa: 22.05, custoDoProduto: 26, ajusteNoDre: -48.05 });
    expect(resultadoDoCaso({ ...caso, vendaContadaNoDre: true })).toMatchObject({ custo: 48.05, ajusteNoDre: -39.04 });
  });

  it("reembolso parcial com a venda ainda no DRE: tira o devolvido menos as tarifas que voltaram", () => {
    const d = somarDinheiro([parcial]);
    expect(classificar({ statusDoPedido: "partially_refunded", envio: "delivered", temEnvioDeVolta: false, dinheiro: d, reclamacao: { tipo: "mediations", status: "closed" } })).toBe("reembolso_parcial");
    expect(resultadoDoCaso({ categoria: "reembolso_parcial", dinheiro: d, freteDeVolta: 0, cmv: 20, avariado: false, vendaContadaNoDre: true })).toMatchObject({ custo: 25.51, custoDoReembolso: 25.51, ajusteNoDre: -25.51 });
  });
});

describe("frete pago pelo comprador no reembolso", () => {
  // Pedido 2000019864107586 (29/11): venda 76,19, reembolso 83,18 (6,99 era frete do comprador); tarifas todas devolvidas.
  const p: Pagamento = { status: "refunded", valor: 76.19, reembolsos: [{ valor: 83.18, detalhe: "bpp_refunded" }],
    encargos: [enc("shp_cross_docking", 16.14, 16.14), enc("mp_processing_fee", 0.03, 0.03), enc("ml_sale_fee", 3.79, 3.79)] };
  it("o excedente não é perda: cancelamento fica 0 a 0", () => {
    const d = somarDinheiro([{ status: "cancelled", valor: 76.19, encargos: [], reembolsos: [] }, p]);
    expect(d.reembolsadoDeVoce).toBe(76.19);
    expect(resultadoDoCaso({ categoria: "cancelamento", dinheiro: d, freteDeVolta: 0, cmv: 47.78, avariado: false, vendaContadaNoDre: false }))
      .toEqual({ custo: 0, custoDeFreteETarifa: 0, custoDoProduto: 0, custoDoReembolso: 0, ajusteNoDre: 0 });
  });
});

describe("separações", () => {
  const zero = somarDinheiro([]);
  it("separação de pacote NÃO é cancelamento nem devolução", () => {
    expect(classificar({ statusDoPedido: "cancelled", motivoCancelamento: "pack_splitted", temEnvioDeVolta: false, dinheiro: zero })).toBeNull();
  });
  it("cancelada antes de sair é cancelamento, e custa zero", () => {
    expect(classificar({ statusDoPedido: "cancelled", envio: "cancelled", temEnvioDeVolta: false, dinheiro: zero })).toBe("cancelamento");
    expect(resultadoDoCaso({ categoria: "cancelamento", dinheiro: zero, freteDeVolta: 0, cmv: 13, avariado: false, vendaContadaNoDre: false }).ajusteNoDre).toBe(0);
  });
  it("venda normal não é caso; reclamação aberta fica em aberto", () => {
    expect(classificar({ statusDoPedido: "paid", envio: "delivered", temEnvioDeVolta: false, dinheiro: zero })).toBeNull();
    expect(classificar({ statusDoPedido: "paid", envio: "delivered", temEnvioDeVolta: false, dinheiro: zero, reclamacao: { tipo: "mediations", status: "opened" } })).toBe("em_aberto");
  });
  it("pagamento recusado não conta como dinheiro", () => {
    expect(somarDinheiro([{ status: "rejected", valor: 100, encargos: [], reembolsos: [] }]).vendido).toBe(0);
  });
});

describe("resumo do mês", () => {
  it("taxa de devolução sobre os entregues; cancelamento sobre os pedidos; Full separado", () => {
    const c = (categoria: "devolucao" | "cancelamento", canal: "full" | "agencias", custo = 0) =>
      ({ categoria, canal, unidades: 1, custo, ajusteNoDre: -custo, reembolsadoDeVoce: 0, cobertoPeloML: 0 });
    const r = resumir([c("devolucao", "full", 10), c("devolucao", "agencias", 5), c("cancelamento", "agencias")], { entregues: 100, pedidos: 200 });
    expect(r).toMatchObject({ devolucoes: 2, taxaDeDevolucao: 2, taxaDeCancelamento: 0.5, custoTotal: 15, ajusteNoDre: -15, full: { devolucoes: 1, custo: 10 }, agencias: { devolucoes: 1, custo: 5 } });
    expect(resumir([], { entregues: 0, pedidos: 0 })).toMatchObject({ taxaDeDevolucao: null, pagoPeloML: { casos: 0, valor: 0 } });
    expect(resumir([{ ...c("cancelamento", "full"), categoria: "coberta_ml", cobertoPeloML: 19.53 }], { entregues: 1, pedidos: 1 })).toMatchObject({ custoTotal: 0, pagoPeloML: { casos: 1, valor: 19.53 } });
  });
});
