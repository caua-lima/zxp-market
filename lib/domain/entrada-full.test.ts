import { describe, expect, it } from "vitest";
import { decidirAviso, enviosAAcompanhar, estadoNovo, juntarLeituras, type EstadoDoAviso } from "./entrada-full";
import { situacaoDoEnvio, type EnvioFullML } from "./envios-full-ml";
import { contemFinanceiro } from "./notificacao-publico";

const AGORA = Date.parse("2026-11-29T18:00:00-03:00");

function envio(over: Partial<EnvioFullML> = {}, recebidos: [number, number][] = [[0, 0], [0, 0]]): EnvioFullML {
  const produtos = [["MentaLimão", "AAA1", 220], ["PuraFolha", "BBB2", 260]].map(([sku, inv, dec], i) => ({
    sku: String(sku), inventoryId: String(inv), itemId: `MLB${i}`, titulo: "", declarado: Number(dec),
    recebido: recebidos[i][0], aVenda: recebidos[i][1], diferenca: 0,
  }));
  return {
    id: "80517703", statusML: "received", subStatusML: "open", coletaEm: "2026-11-25T18:00:00-03:00",
    editarAte: "2026-11-24T23:59:00-03:00", recebidoEm: "2026-11-25T22:37:00-03:00", declarado: 480,
    recebido: 0, aVenda: 0, produtos, custo: null, atualizadoNoML: null, detalheLido: true, ...over,
  };
}
const rodar = (e: EnvioFullML, estado: EstadoDoAviso, finalizado = false) => decidirAviso(juntarLeituras(e, []), estado, finalizado, AGORA);

describe("aviso de entrada no Full", () => {
  it("chegou ao centro sem nenhuma unidade processada: não avisa", () => {
    const r = rodar(envio(), estadoNovo("80517703"));
    expect(r.aviso).toBeNull();
    expect(r.estado.vistoSemEntrada).toBe(true);
    expect(r.estado.iniciadoEm).toBeNull();
  });

  it("primeira entrada avisa uma vez, com quem estava zerado na frente", () => {
    const estado = { ...estadoNovo("80517703"), vistoSemEntrada: true, estoqueAntes: { AAA1: 12, BBB2: 0 } };
    const e = envio({}, [[100, 100], [50, 50]]);
    const r = rodar(e, estado);
    expect(r.aviso?.chave).toBe("full_entrada:80517703:inicio");
    expect(r.aviso?.titulo).toContain("começou a processar");
    expect(r.aviso?.corpo).toContain("150 de 480 un");
    expect(r.aviso?.corpo).toContain("PuraFolha (estava zerado), MentaLimão");
    expect(r.aviso?.corpo).toContain("ative as promoções");
    expect(rodar(e, r.estado).aviso).toBeNull();
  });

  it("produto liberado depois gera segundo aviso, só com o novo", () => {
    const inicio = rodar(envio({}, [[100, 100], [0, 0]]), estadoNovo("80517703"));
    expect(inicio.aviso?.corpo).not.toContain("PuraFolha");
    const r = rodar(envio({}, [[220, 220], [50, 50]]), inicio.estado);
    expect(r.aviso?.chave).toBe("full_entrada:80517703:liberou:BBB2");
    expect(r.aviso?.corpo).toContain("PuraFolha");
    expect(r.aviso?.corpo).not.toContain("MentaLimão");
  });

  it("recebido mas nada à venda: avisa o início e promete o próximo", () => {
    const r = rodar(envio({}, [[10, 0], [0, 0]]), estadoNovo("80517703"));
    expect(r.aviso?.corpo).toContain("Nada à venda ainda");
  });

  it("envio que já tinha terminado quando foi visto pela primeira vez fica calado", () => {
    const r = rodar(envio({ statusML: "closed_ok" }, [[220, 220], [260, 260]]), estadoNovo("80517703"), true);
    expect(r.aviso).toBeNull();
    expect(r.estado.concluido).toBe(true);
  });

  it("a API oficial sozinha (computador desligado) dispara o aviso", () => {
    const leitura = juntarLeituras(envio(), [
      { inboundId: "80517703", inventoryId: "BBB2", disponivel: 30, retido: 2 },
      { inboundId: "999", inventoryId: "AAA1", disponivel: 99, retido: 0 },
    ]);
    expect(leitura).toMatchObject({ recebido: 32, disponivel: 30 });
    expect(decidirAviso(leitura, estadoNovo("80517703"), false, AGORA).aviso?.corpo).toContain("PuraFolha");
  });

  it("painel e API contam a mesma unidade: vale o maior, não a soma", () => {
    const leitura = juntarLeituras(envio({}, [[40, 40], [0, 0]]), [{ inboundId: "80517703", inventoryId: "AAA1", disponivel: 30, retido: 0 }]);
    expect(leitura).toMatchObject({ recebido: 40, disponivel: 40 });
  });

  it("o texto do push não leva valor em dinheiro", () => {
    const r = rodar(envio({}, [[100, 100], [50, 50]]), estadoNovo("80517703"));
    expect(contemFinanceiro(`${r.aviso?.titulo} ${r.aviso?.corpo}`)).toBe(false);
  });

  it("acompanha o que está a caminho ou entrando; cancelado, antigo e concluído ficam fora", () => {
    const lista = [
      envio({ id: "1" }),
      envio({ id: "2", statusML: "cancelled" }),
      envio({ id: "3", statusML: "closed_ok" }),
      envio({ id: "4", coletaEm: "2026-09-01T18:00:00-03:00", recebidoEm: null }),
      envio({ id: "5" }),
      envio({ id: "6", statusML: "working", recebidoEm: null, coletaEm: "2026-12-01T18:00:00-03:00", editarAte: "2026-11-28T23:59:00-03:00" }),
    ];
    const estados = new Map([["5", { ...estadoNovo("5"), concluido: true }]]);
    expect(enviosAAcompanhar(lista, estados, situacaoDoEnvio, AGORA).map((e) => e.id)).toEqual(["1", "6"]);
  });
});
