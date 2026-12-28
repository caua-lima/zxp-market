import { describe, expect, it } from "vitest";
import type { AdsAlteracao } from "../types";
import { comAsAntigas, jaContada, lerColadas, mudancasDe, numeroBR, registrosDasColadas } from "./mudancas";

const em = (t: string) => Date.parse(`${t}-03:00`);
const reg = (o: Partial<AdsAlteracao> & { createdAt: number }): AdsAlteracao => ({ id: `adsauto_c1_${o.createdAt}_roas`, campaignId: "c1", campaignName: "Chá - Full", productId: "p1", productName: "Chá", tipo: "roas_alvo", valorAnterior: "12x", valorNovo: "13,5x", nota: "", createdBy: "automatico", origem: "automatico", ...o });

describe("as mudanças que contam", () => {
  it("lê o número como a tela escreve", () => { expect(["17,4x", "R$ 30/dia", "R$ 1.250/dia", "sem meta", undefined].map(numeroBR)).toEqual([17.4, 30, 1250, 0, 0]); });
  it("só ROAS e verba, com o antes e o depois, no dia de Brasília", () => {
    const m = mudancasDe([
      reg({ createdAt: em("2030-01-10T22:30:00") }), reg({ id: "v", createdAt: em("2030-01-08T12:00:00"), tipo: "orcamento", valorAnterior: "R$ 30/dia", valorNovo: "R$ 20/dia" }),
      reg({ id: "i", createdAt: em("2030-01-09T12:00:00"), tipo: "outro", valorAnterior: undefined, valorNovo: "R$ 30/dia · ROAS alvo 13x · ativa" }), reg({ id: "n", createdAt: em("2030-01-11T12:00:00"), valorAnterior: undefined }),
    ]);
    expect(m.map((x) => [x.dia, x.campo, x.de, x.para])).toEqual([["2030-01-08", "verba", 30, 20], ["2030-01-10", "roas", 12, 13.5]]);
  });
  it("subiu e corrigiu no mesmo dia: uma mudança só, do primeiro valor ao último", () => {
    const m = mudancasDe([reg({ createdAt: em("2030-01-10T17:45:00"), valorAnterior: "14,6x", valorNovo: "14,4x" }), reg({ createdAt: em("2030-01-10T17:44:00"), valorAnterior: "13x", valorNovo: "14,6x" })]);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ de: 13, para: 14.4 });
    expect(mudancasDe([reg({ createdAt: em("2030-01-10T10:00:00") }), reg({ createdAt: em("2030-01-10T11:00:00"), valorAnterior: "13,5x", valorNovo: "12x" })])).toEqual([]);
  });
});

describe("as de antes do Dash", () => {
  const nomes = { c1: "Chá - Full", c2: "Mel & Limão - Agências" };
  it("lê uma por linha e devolve o que não entendeu", () => {
    const { mudancas, naoEntendi } = lerColadas("23/01/2030 17:17 · Mel & Limão - Agências · verba · 30 → 20\n\n21/01/2030 09:05 · chá - full · ROAS · 12 → 14,4\n21/01/2030 · Chá - Full · ROAS · 12 → 14\n22/01/2030 10:00 · Outra · ROAS · 12 → 14", nomes);
    expect(mudancas).toEqual([
      { campanha: "c2", nome: "Mel & Limão - Agências", em: em("2030-01-23T17:17:00"), campo: "verba", de: 30, para: 20 }, { campanha: "c1", nome: "Chá - Full", em: em("2030-01-21T09:05:00"), campo: "roas", de: 12, para: 14.4 },
    ]);
    expect(naoEntendi).toHaveLength(2);
  });
  it("não repete a que o Dash já viu, nem a colada duas vezes", () => {
    const [m] = lerColadas("21/01/2030 09:05 · Chá - Full · ROAS · 12 → 13,5", nomes).mudancas, visto = reg({ createdAt: em("2030-01-21T09:05:42") });
    expect(registrosDasColadas([m], [visto])).toEqual([]);
    const [novo] = registrosDasColadas([m], [reg({ createdAt: em("2030-02-01T10:00:00") })]);
    expect(novo).toMatchObject({ id: `adsml_c1_${m.em}_roas`, productName: "Chá", tipo: "roas_alvo", valorAnterior: "12x", valorNovo: "13,5x", origem: "historico_ml" });
    expect(registrosDasColadas([m], [novo])).toEqual([]);
    expect(mudancasDe([novo])[0]).toMatchObject({ campanha: "c1", de: 12, para: 13.5 });
  });
  it("entram na lista da tela na ordem do tempo, no lugar do \"início\" que contava a mesma mudança", () => {
    const [m] = lerColadas("21/01/2030 09:05 · Chá - Full · ROAS · 12 → 13,5", nomes).mudancas, nova = reg({ createdAt: em("2030-02-01T10:00:00") }), inicio = reg({ id: "adsauto_c1_1_inicio", createdAt: em("2030-01-21T09:05:42"), tipo: "outro" });
    const lista = comAsAntigas([nova, inicio], [...mudancasDe([nova]), ...mudancasDe(registrosDasColadas([m], [nova, inicio]))]);
    expect(lista.map((e) => [e.id === nova.id, e.origem, e.productId])).toEqual([[true, "automatico", "p1"], [false, "historico_ml", "p1"]]);
    expect(comAsAntigas([nova, inicio], mudancasDe([nova]))).toEqual([nova, inicio]);
  });
  it("o \"início\" sem valor de antes some quando o histórico do ML conta a mesma mudança", () => {
    const inicio = { id: "adsauto_c1_1_inicio", campaignId: "c1", createdAt: em("2030-01-21T09:05:42") }, ml = { id: "adsml_c1_1_roas", campaignId: "c1", createdAt: em("2030-01-21T09:05:00"), origem: "historico_ml" as const };
    expect([jaContada(inicio, [ml]), jaContada(inicio, [{ ...ml, campaignId: "c2" }]), jaContada({ ...inicio, id: "x_roas" }, [ml])]).toEqual([true, false, false]);
  });
});
