import { describe, expect, it } from "vitest";
import {
  aCaminho, atribuirAumentos, aumentoSemExplicacao, ehCancelamentoAntesDoEnvio, ehRetornoACaminho, faltaAjustar,
  movimentoDesde, planejarRetirada, registrarChegada, type Devolucao, type PedidoDaTrava,
} from "./trava-devolucao";

const T = Date.parse("2026-11-23T16:00:00-03:00");
const iso = (ms: number) => new Date(ms).toISOString();
const pedido = (p: Partial<PedidoDaTrava>): PedidoDaTrava => ({
  orderId: "1", status: "paid", shippingStatus: "ready_to_ship", logisticType: "xd_drop_off",
  criadoEm: iso(T), itens: [{ mlb: "MLB5522858977", quantidade: 1 }], ...p,
});
const dev = (p: Partial<Devolucao> = {}): Devolucao => ({
  id: "A", orderId: "A", mlb: "MLB5522858977", unidades: 5, repostoPeloML: 0, tirado: 0, posto: 0, chegaram: 0,
  canceladaEm: T, criadaEm: T, ...p,
});

describe("o que é retorno a caminho", () => {
  it("o caso real: cancelada pelo ML como não entregue depois de enviada", () => {
    expect(ehRetornoACaminho(pedido({ status: "cancelled", motivoCancelamento: "shipment_not_delivered", shippingStatus: "not_delivered" }))).toBe(true);
  });
  it("devolução de venda entregue conta; venda normal entregue não", () => {
    expect(ehRetornoACaminho(pedido({ shippingStatus: "delivered" }), true)).toBe(true);
    expect(ehRetornoACaminho(pedido({ shippingStatus: "delivered" }), false)).toBe(false);
  });
  it("cancelada ANTES do envio, separação de pacote e Full não contam", () => {
    expect(ehRetornoACaminho(pedido({ status: "cancelled", shippingStatus: "cancelled" }))).toBe(false);
    expect(ehRetornoACaminho(pedido({ status: "cancelled", motivoCancelamento: "pack_splitted", shippingStatus: "shipped" }))).toBe(false);
    expect(ehRetornoACaminho(pedido({ status: "cancelled", shippingStatus: "shipped", logisticType: "fulfillment" }))).toBe(false);
    expect(ehCancelamentoAntesDoEnvio(pedido({ status: "cancelled", shippingStatus: "cancelled" }))).toBe(true);
  });
});

describe("o que explica a mudança de quantidade", () => {
  const mlbs = new Set(["MLB5522858977"]);
  it("venda nova explica queda; cancelamento antes do envio explica alta", () => {
    const m = movimentoDesde([
      pedido({ criadoEm: iso(T + 1000), itens: [{ mlb: "MLB5522858977", quantidade: 3 }] }),
      pedido({ orderId: "2", status: "cancelled", shippingStatus: "cancelled", criadoEm: iso(T - 86400000), canceladoEm: iso(T + 2000), itens: [{ mlb: "5522858977", quantidade: 2 }] }),
    ], mlbs, T, T + 10000);
    expect(m).toEqual({ vendidas: 3, liberadas: 2 });
    expect(aumentoSemExplicacao({ antes: 10, agora: 9, ...m })).toBe(0);
  });
  it("pedido recriado na separação de pacote não conta como venda (senão viraria alta falsa)", () => {
    expect(movimentoDesde([pedido({ criadoEm: iso(T + 1000), daSeparacao: true })], mlbs, T, T + 10000).vendidas).toBe(0);
  });
  it("alta sem explicação é o que sobra; vendas além do que havia não viram alta", () => {
    expect(aumentoSemExplicacao({ antes: 0, agora: 5, vendidas: 0, liberadas: 0 })).toBe(5);
    expect(aumentoSemExplicacao({ antes: 2, agora: 4, vendidas: 1, liberadas: 0 })).toBe(3);
    expect(aumentoSemExplicacao({ antes: 1, agora: 0, vendidas: 3, liberadas: 0 })).toBe(0);
  });
});

describe("atribuição, retirada e chegada", () => {
  it("o caso do dono: ML repõe 5, a trava tira 5; chegam 2, voltam só 2", () => {
    let d = atribuirAumentos([dev()], [], 5, T + 1000).devolucoes[0];
    expect(d.repostoPeloML).toBe(5);
    const plano = planejarRetirada([d], 5);
    expect(plano).toEqual({ novo: 0, tirar: 5, porDevolucao: { A: 5 } });
    d = { ...d, tirado: 5 };
    expect(faltaAjustar(d)).toBe(0);
    d = registrarChegada(d, 2);
    expect(faltaAjustar(d)).toBe(2);
    d = { ...d, posto: 2 };
    expect(faltaAjustar(d)).toBe(0);
    expect(aCaminho(d)).toBe(3);
  });

  it("sem aumento do ML não tira nada; no Chegou, põe o que chegou", () => {
    expect(planejarRetirada([dev()], 7).tirar).toBe(0);
    expect(faltaAjustar(registrarChegada(dev(), 2))).toBe(2);
  });

  it("ML repõe DEPOIS do Chegou: a trava tira o que ficou em dobro", () => {
    const depois = dev({ chegaram: 2, posto: 2 });
    const d = atribuirAumentos([depois], [], 5, T + 3600000).devolucoes[0];
    expect(faltaAjustar(d)).toBe(-5);
    expect(planejarRetirada([d], 7)).toMatchObject({ tirar: 5, novo: 2 });
  });

  it("nunca abaixo de zero: se parte já foi vendida, tira o que ainda está lá", () => {
    expect(planejarRetirada([dev({ repostoPeloML: 5 })], 3)).toEqual({ novo: 0, tirar: 3, porDevolucao: { A: 3 } });
  });

  it("não atribui mais que o tamanho da devolução; o resto fica de sobra", () => {
    const r = atribuirAumentos([dev({ unidades: 2 })], [], 10, T + 1000);
    expect(r.devolucoes[0].repostoPeloML).toBe(2);
    expect(r.sobras).toEqual([{ qtd: 8, em: T + 1000 }]);
  });

  it("aumento visto antes de a devolução aparecer é reaproveitado — só se foi perto do cancelamento", () => {
    const perto = atribuirAumentos([dev()], [{ qtd: 5, em: T - 600000 }], 0, T + 1000);
    expect(perto.devolucoes[0].repostoPeloML).toBe(5);
    const antigo = atribuirAumentos([dev()], [{ qtd: 5, em: T - 5 * 3600000 }], 0, T + 1000);
    expect(antigo.devolucoes[0].repostoPeloML).toBe(0);
  });

  it("devolução com mais de 30 dias não recebe aumento", () => {
    expect(atribuirAumentos([dev({ criadaEm: T - 40 * 86400000, canceladaEm: T - 40 * 86400000 })], [], 5, T).devolucoes[0].repostoPeloML).toBe(0);
  });

  it("chegada inválida é recusada", () => {
    expect(() => registrarChegada(dev(), 6)).toThrow("5 un a caminho");
    expect(() => registrarChegada(dev(), 0)).toThrow();
  });
});
