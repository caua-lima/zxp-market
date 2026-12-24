import { describe, expect, it } from "vitest";
import { lancarBaixasAutomaticas, type Avisador } from "./baixa-full-automatica";
import { idDaBaixa, idDoComplemento, type EnvioFullML } from "@/lib/domain/envios-full-ml";
import type { AvisoDaBaixa } from "@/lib/domain/baixa-full-automatica";
import { lerProduto, mapaPorMlb } from "./produtos-full";
import { bancoDeMemoria, type Doc } from "@/lib/test/banco-de-memoria";

/**
 * A baixa automática de ponta a ponta contra um Firestore EM MEMÓRIA
 * (lib/test/banco-de-memoria.ts). Dados fictícios. Nenhum aviso sai de
 * verdade: o avisador é de mentira.
 */
const AGORA = Date.parse("2026-12-24T15:00:00-03:00");
const MLB = "MLB4662183905";
const BASE = idDaBaixa("84644748", "ms-full");

/** O par do sabor: o Full e o "… Agências", mesmo grupo — com as 190 que chegaram da compra no livro das Agências. */
function estoqueInicial(emCasa = 190) {
  return {
    estoque: {
      "ms-full": { id: "ms-full", name: "Menta Stronger", mlbs: [MLB], grupo: "menta-stronger", canal: "full", custo: "13,18", qtdLocal: 0, custoMedio: 13.18, estoqueVersao: 3 },
      "ms-ag": { id: "ms-ag", name: "Menta Stronger Agências", mlbs: ["MLB9990001111"], grupo: "menta-stronger", canal: "agencias", custo: "13,18", qtdLocal: emCasa, custoMedio: 13.18, estoqueVersao: 3 },
    },
    estoque_movimentos: {
      compra: { id: "compra", productId: "ms-ag", tipo: "entrada", quantidade: emCasa, custoUnit: 13.18, estoqueAntes: 0, data: "2026-12-16", createdAt: 1 },
    },
  } as Record<string, Record<string, Doc>>;
}

const envio = (over: Partial<EnvioFullML> = {}, recebido = 180): EnvioFullML => ({
  id: "84644748", statusML: "closed_ok", subStatusML: "",
  coletaEm: "2026-12-21T18:00:00-03:00", editarAte: "2026-12-17T23:59:00-03:00", recebidoEm: "2026-12-22T09:00:00-03:00",
  declarado: 180, recebido, aVenda: recebido,
  produtos: [{ sku: "MentaStronger", inventoryId: "UEVB85403", itemId: MLB, titulo: "Menta Stronger", declarado: 180, recebido, aVenda: recebido, diferenca: recebido - 180 }],
  custo: null, atualizadoNoML: null, detalheLido: true, ...over,
});

async function rodar(banco: ReturnType<typeof bancoDeMemoria>, envios: EnvioFullML[], reservas = [{ productId: "ms-full", quantidade: 180, inboundId: "84644748", anuncioJaBaixado: true }]) {
  const avisos: { aviso: AvisoDaBaixa; severidade: string }[] = [];
  const avisar: Avisador = async (aviso, severidade) => { avisos.push({ aviso, severidade }); };
  const produtos = [...banco.col("estoque")].map(([id, d]) => lerProduto(id, d));
  const r = await lancarBaixasAutomaticas({ db: banco.db, envios, produtos, porMlb: mapaPorMlb(produtos), reservas, agora: AGORA, avisar });
  return { ...r, enviados: avisos };
}

describe("baixa automática no servidor (banco em memória, dados fictícios)", () => {
  it("o #84644748 finalizado: Agências → Full → saída de 180, recalcula e avisa uma vez", async () => {
    const banco = bancoDeMemoria(estoqueInicial());
    const r = await rodar(banco, [envio()]);

    const livro = banco.col("estoque_movimentos");
    expect(livro.get(BASE)).toMatchObject({ productId: "ms-full", tipo: "saida_full", quantidade: 180, data: "2026-12-21", revisao: 1, createdBy: "ml-sync", createdAt: AGORA });
    expect(livro.get(`tr-full-${BASE}-s`)).toMatchObject({ productId: "ms-ag", tipo: "ajuste", quantidade: -180, transferenciaCom: "ms-full" });
    expect(livro.get(`tr-full-${BASE}-e`)).toMatchObject({ productId: "ms-full", tipo: "entrada", quantidade: 180, transferenciaCom: "ms-ag" });
    expect([...banco.col("auditLog").keys()].sort()).toEqual([`mov_${BASE}_r1`, `mov_tr-full-${BASE}-e_r1`, `mov_tr-full-${BASE}-s_r1`]);

    // Recalculado do livro: em casa 190 − 180 = 10 nas Agências; o Full recebe e manda (0). A média não muda.
    const est = banco.col("estoque");
    expect(est.get("ms-ag")).toMatchObject({ qtdLocal: 10, custoMedio: 13.18, estoqueVersao: 4, custoDesatualizado: false });
    expect(est.get("ms-full")).toMatchObject({ qtdLocal: 0, custoMedio: 13.18, estoqueVersao: 4 });

    expect(r.lancadas).toEqual(["#84644748: 180 Menta Stronger"]);
    expect(r.avisos).toEqual([]);
    expect(r.enviados).toEqual([{ severidade: "success", aviso: expect.objectContaining({ titulo: "Baixa automática · envio #84644748", corpo: "180 Menta Stronger saíram do estoque de casa (coleta 21/12)." }) }]);
  });

  it("rodar de novo não lança nem avisa de novo — e custa uma leitura por produto", async () => {
    const banco = bancoDeMemoria(estoqueInicial());
    await rodar(banco, [envio()]);
    const antes = banco.leituras();
    const r = await rodar(banco, [envio()]);
    expect(r.lancadas).toEqual([]);
    expect(r.enviados).toEqual([]);
    expect(banco.leituras() - antes).toBe(1);
    expect([...banco.col("estoque_movimentos").keys()].length).toBe(4);
  });

  it("o botão da tela já deu a baixa: nada a fazer", async () => {
    const ini = estoqueInicial();
    ini.estoque_movimentos[BASE] = { id: BASE, productId: "ms-full", tipo: "saida_full", quantidade: 180, data: "2026-12-21", createdBy: "dono@exemplo.com" };
    const banco = bancoDeMemoria(ini);
    const r = await rodar(banco, [envio()]);
    expect(r.lancadas).toEqual([]);
    expect(banco.col("auditLog").size).toBe(0);
  });

  it("baixa à mão de 169 enquanto o ML recebia; finalizou com 178: complemento até as 180 enviadas", async () => {
    const ini = estoqueInicial();
    // A baixa à mão (169) com a transferência dela: em casa sobraram 21 nas Agências.
    ini.estoque["ms-ag"].qtdLocal = 21;
    ini.estoque_movimentos["tr-manual-s"] = { id: "tr-manual-s", productId: "ms-ag", tipo: "ajuste", quantidade: -169, data: "2026-12-21", transferenciaId: "x", transferenciaCom: "ms-full", createdAt: 2 };
    ini.estoque_movimentos["tr-manual-e"] = { id: "tr-manual-e", productId: "ms-full", tipo: "entrada", quantidade: 169, custoUnit: 13.18, data: "2026-12-21", transferenciaId: "x", transferenciaCom: "ms-ag", createdAt: 2 };
    ini.estoque_movimentos[BASE] = { id: BASE, productId: "ms-full", tipo: "saida_full", quantidade: 169, data: "2026-12-21", createdAt: 3 };
    const banco = bancoDeMemoria(ini);
    const r = await rodar(banco, [envio({}, 178)]);

    const comp = idDoComplemento("84644748", "ms-full", 180);
    expect(banco.col("estoque_movimentos").get(comp)).toMatchObject({ tipo: "saida_full", quantidade: 11 });
    expect(banco.col("estoque").get("ms-ag")).toMatchObject({ qtdLocal: 10 });
    expect(r.lancadas).toEqual(["#84644748: +11 Menta Stronger"]);
    expect(r.enviados[0].aviso.corpo).toBe("+11 Menta Stronger (complemento) saíram do estoque de casa (coleta 21/12). O ML registrou 178 de 180 Menta Stronger: confira o envio e cobre do ML o que faltar.");
  });

  it("falta estoque em casa: não lança nada e avisa que parou (com o que fazer)", async () => {
    const banco = bancoDeMemoria(estoqueInicial(100));
    const r = await rodar(banco, [envio()]);
    expect(banco.col("estoque_movimentos").has(BASE)).toBe(false);
    expect(banco.col("estoque").get("ms-ag")).toMatchObject({ qtdLocal: 100, estoqueVersao: 3 });
    expect(r.lancadas).toEqual([]);
    expect(r.avisos).toEqual(["#84644748: baixa automática parada — Só há 100 un em casa em “Menta Stronger Agências” — não dá pra transferir 180."]);
    expect(r.enviados).toEqual([{ severidade: "warning", aviso: expect.objectContaining({ chave: "full_baixa:84644748:ms-full:parada:em-casa" }) }]);
  });

  it("baixa que uma pessoa excluiu não volta sozinha", async () => {
    const ini = estoqueInicial();
    ini.auditLog = { [`mov_${BASE}_excluido`]: { acao: "excluir", entidadeId: BASE } };
    const banco = bancoDeMemoria(ini);
    const r = await rodar(banco, [envio()]);
    expect(banco.col("estoque_movimentos").has(BASE)).toBe(false);
    expect(r.lancadas).toEqual([]);
    expect(r.avisos[0]).toContain("foi excluída à mão");
    expect(r.enviados).toEqual([]);
  });

  it("sem reserva que tenha descido o anúncio: lança e avisa pra conferir o anúncio de agência (sem mexer no ML)", async () => {
    const banco = bancoDeMemoria(estoqueInicial());
    const r = await rodar(banco, [envio()], []);
    expect(r.lancadas).toEqual(["#84644748: 180 Menta Stronger"]);
    expect(r.enviados[0].aviso.corpo).toContain("Confira no ML o anúncio de agência: Menta Stronger Agências pode ainda ter 180 un dessas.");
  });

  it("envio coletado antes do corte, só agendado ou ainda recebendo pela metade: nenhuma leitura de baixa", async () => {
    const banco = bancoDeMemoria(estoqueInicial());
    const r = await rodar(banco, [
      envio({ id: "70000001", coletaEm: "2026-11-09T18:00:00-03:00" }),
      envio({ id: "70000002", statusML: "ready_to_ship", recebidoEm: null, coletaEm: "2026-12-30T18:00:00-03:00", editarAte: "2026-12-29T23:59:00-03:00" }, 0),
      envio({ id: "70000003", statusML: "working" }, 120),
    ]);
    expect(r).toEqual({ lancadas: [], avisos: [], enviados: [] });
    expect(banco.leituras()).toBe(0);
  });
});
