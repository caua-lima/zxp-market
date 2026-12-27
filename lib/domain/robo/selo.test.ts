import { describe, expect, it } from "vitest";
import type { DecisaoAds } from "./regras-ads";
import { seloDoRobo } from "./selo";

const d = (x: Partial<DecisaoAds>): DecisaoAds => ({ id: "1", nome: "Caneca", acao: "subir_roas", grupo: "mexer", titulo: "Suba o ROAS", porque: "", regra: "Regra", de: null, para: null, olharDeNovo: null, avisos: [], ...x });

describe("o selo do robô nas tabelas de Ads", () => {
  it("mexer: vermelho quando é para segurar, verde quando é para soltar", () => {
    expect(seloDoRobo(d({}))).toEqual({ rotulo: "Mexer", tom: "ruim", texto: "Suba o ROAS" });
    expect(seloDoRobo(d({ acao: "subir_verba" })).tom).toBe("bom");
    expect(seloDoRobo(d({ acao: "baixar_roas" })).tom).toBe("bom");
  });
  it("não mexer mostra a regra, e sem leitura diz o que fazer", () => {
    expect(seloDoRobo(d({ acao: "deixar", grupo: "deixar", titulo: "Não mexa" }))).toEqual({ rotulo: "Não mexer", tom: "neutro", texto: "Regra" });
    expect(seloDoRobo(d({ acao: "esperar", grupo: "esperar" })).rotulo).toBe("Esperar");
    expect(seloDoRobo(null).texto).toBe("Escolha os últimos 5 dias para ver o que fazer.");
  });
});
