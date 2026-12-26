import { describe, expect, it } from "vitest";
import { temBloqueio } from "./achado";
import { conferirTitulo, limparTitulo, ordenarOpcoes } from "./titulo";

const codigos = (a: { codigo: string }[]) => a.map((x) => x.codigo);

describe("título", () => {
  const bom = "Varal De Janela Portátil Sacada Varanda Alumínio 5 Varetas";
  it("título dentro da regra não tem achado", () => { expect(conferirTitulo(bom)).toEqual([]); });
  it("bloqueia vazio, longo e palavra que o ML modera", () => {
    expect(codigos(conferirTitulo(""))).toEqual(["titulo_vazio"]);
    expect(codigos(conferirTitulo(`${bom} Dobrável`))).toContain("titulo_longo");
    for (const ruim of ["Varal De Janela Com Frete Grátis Sacada Varanda", "Varal De Janela Em Promoção Sacada Varanda Casa", "Varal De Janela Últimas Unidades Em Estoque Sacada", "Varal De Janela 12x Sem Juros Sacada Varanda"]) {
      expect(temBloqueio(conferirTitulo(ruim)), ruim).toBe(true);
    }
  });
  it("o limite é o da categoria", () => {
    expect(temBloqueio(conferirTitulo(bom, { limite: 50 }))).toBe(true);
    expect(temBloqueio(conferirTitulo(`${bom} Dobrável Compacto`, { limite: 120 }))).toBe(false);
  });
  it("avisa condição, símbolo, repetição, caixa alta e título curto", () => {
    expect(codigos(conferirTitulo("Varal De Janela Novo Portátil Sacada Varanda Casa"))).toEqual(["titulo_condicao"]);
    expect(codigos(conferirTitulo("Varal de janela - portátil, sacada e varanda, alumínio"))).toEqual(["titulo_simbolo"]);
    expect(codigos(conferirTitulo("Varal De Janela Roupa Sacada Varanda Roupas Alumínio"))).toEqual(["titulo_repete"]);
    expect(codigos(conferirTitulo("VARAL DE JANELA PORTÁTIL SACADA VARANDA ALUMÍNIO"))).toEqual(["titulo_maiusculas"]);
    expect(codigos(conferirTitulo("Varal De Janela"))).toEqual(["titulo_curto"]);
  });
  it("promessa de saúde é avisada, com as palavras que prometem", () => {
    expect(conferirTitulo("Erva Mate Terere Combate Colesterol Menta 500g Natural")).toMatchObject([{ nivel: "avisa", codigo: "titulo_saude", trecho: "Combate Colesterol", texto: expect.stringContaining("contra doença") }]);
    expect(conferirTitulo("Cha Hibisco Emagrecedor Sache Caixa 30 Unidades Natural")).toMatchObject([{ codigo: "titulo_saude", trecho: "Emagrecedor", texto: expect.stringContaining("no corpo") }]);
  });
  it("limpa a pontuação sem estragar medida nem palavra com hífen", () => {
    expect(limparTitulo("Garrafa Térmica 1,5L – Inox (anti-queda)!")).toBe("Garrafa Térmica 1,5L Inox anti-queda");
  });
  it("põe na frente a opção que pode publicar, sem cortar nenhuma", () => {
    const longa = "Varal De Janela Portátil Para Sacada E Varanda De Apartamento Alumínio";
    expect(ordenarOpcoes([longa, bom, bom, ""])).toEqual([bom, longa]);
  });
});
