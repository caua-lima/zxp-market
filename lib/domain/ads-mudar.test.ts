import { describe, expect, it } from "vitest";
import { conferir, emTexto, lerMudancas, lerNumero, mudancaDaDecisao, recusaDoValor, saltoGrande, type CampanhaNoMl } from "./ads-mudar";
import type { DecisaoAds } from "./robo/regras-ads";

const pedido = { id: "11", nome: "Caneca - Full", campo: "roas", de: 16.9, para: 17.9 };
const noMl: CampanhaNoMl = { id: "11", nome: "Caneca - Full", roas: 16.9, verba: 30, status: "active", atualizadaEm: 1 };

describe("o que a pessoa escreve", () => {
  it("número do jeito brasileiro", () => {
    expect(["17,5", "17.5", " 30 ", "R$ 1.250,00", "1.000", "17,5x"].map(lerNumero)).toEqual([17.5, 17.5, 30, 1250, 1000, 17.5]);
    expect(["", "abc", "17,5,1", "-3", "1e3"].map(lerNumero)).toEqual([null, null, null, null, null]);
  });
  it("o que o Mercado Livre não aceita", () => {
    expect([1, 35].map((v) => recusaDoValor("roas", v))).toEqual([null, null]);
    expect(recusaDoValor("roas", 35.01)).toBe("O Mercado Livre só aceita ROAS de 1 a 35.");
    expect(recusaDoValor("roas", 0)).not.toBeNull();
    expect(recusaDoValor("verba", 0.5)).not.toBeNull();
    expect(recusaDoValor("verba", 3000)).toContain("até R$ 1.000 por dia");
    expect(recusaDoValor("roas", NaN)).not.toBeNull();
  });
  it("salto fora do costume pede confirmação", () => {
    expect(saltoGrande({ campo: "roas", de: 16.9, para: 17.9 })).toBeNull();
    expect(saltoGrande({ campo: "roas", de: 16.9, para: 7.9 })).not.toBeNull();
    expect(saltoGrande({ campo: "verba", de: 30, para: 45 })).toBeNull();
    expect(saltoGrande({ campo: "verba", de: 30, para: 300 })).toContain("mais que o dobro");
    expect(saltoGrande({ campo: "verba", de: 30, para: 10 })).toContain("menos da metade");
  });
});

describe("o pedido que chega", () => {
  it("certo passa, e um errado recusa todos", () => {
    expect(lerMudancas([pedido, { ...pedido, campo: "verba", de: 30, para: 40 }])).toMatchObject({ mudancas: [{ campo: "roas" }, { campo: "verba" }] });
    for (const ruim of [null, [], [{ ...pedido, id: "1/../2" }], [{ ...pedido, campo: "status" }], [{ ...pedido, para: "17" }], [{ ...pedido, de: -1 }], [pedido, pedido], [pedido, { ...pedido, id: "12", para: 99 }], Array.from({ length: 31 }, (_, i) => ({ ...pedido, id: String(i) }))]) expect(lerMudancas(ruim)).toHaveProperty("erro");
  });
  it("só muda se a campanha está como a pessoa viu", () => {
    const m = { ...pedido, campo: "roas" as const };
    expect(conferir(m, noMl)).toBe("aplicar");
    expect(conferir(m, { ...noMl, roas: 17.9 })).toBe("ja_estava");
    expect(conferir(m, { ...noMl, roas: 20 })).toEqual({ recusa: "Não mudei: alguém já mexeu nela. Agora está em 20,0." });
    expect(conferir(m, undefined)).toHaveProperty("recusa");
    expect(conferir(m, { ...noMl, status: "deleted" })).toHaveProperty("recusa");
  });
});

describe("a sugestão do robô vira mudança", () => {
  const d = (x: Partial<DecisaoAds>): DecisaoAds => ({ id: "11", nome: "Caneca - Full", acao: "subir_roas", grupo: "mexer", titulo: "", porque: "", regra: "", de: 16.9, para: 17.9, olharDeNovo: null, avisos: [], ...x });
  it("ROAS e verba, sim; o resto, não", () => {
    expect(mudancaDaDecisao(d({}))).toEqual(pedido);
    expect(emTexto(mudancaDaDecisao(d({ acao: "cortar_verba", de: 30, para: 20 }))!)).toBe("Verba: de R$ 30 por dia para R$ 20 por dia");
    for (const x of [{ acao: "tirar_promocao" as const }, { grupo: "esperar" as const }, { de: null }, { para: null }, { para: 40 }, { para: 16.9 }]) expect(mudancaDaDecisao(d(x))).toBeNull();
  });
});
