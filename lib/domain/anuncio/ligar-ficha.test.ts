import { describe, expect, it } from "vitest";
import type { DadoDoProduto } from "./dados";
import { lerFicha } from "./ficha";
import { ligarNaFicha, linhasDaFicha } from "./ligar-ficha";

const ficha = lerFicha([
  { id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" }, { id: "HEIGHT", name: "Altura", tags: {}, value_type: "number_unit", allowed_units: [{ name: "cm" }] },
  { id: "MATERIALS", name: "Materiais", tags: {}, value_type: "string" }, { id: "RODS", name: "Quantidade de varetas", tags: {}, value_type: "number" },
]);
const dado = (nome: string, atributo?: string): DadoDoProduto => ({ id: nome, nome, valor: "x", situacao: "confirmado", origem: "pessoa", ...(atributo ? { atributo } : {}) });

describe("ligarNaFicha", () => {
  it("acha o campo pelo nome, sem ligar pra plural, acento e ordem", () => {
    expect(ligarNaFicha([dado("altura"), dado("Material"), dado("Varetas (quantidade)"), dado("Garantia")], ficha).map((d) => d.atributo)).toEqual(["HEIGHT", "MATERIALS", "RODS", undefined]);
  });
  it("trocou de categoria: campo que não existe vira dado avulso, sem sumir", () => {
    const [d] = ligarNaFicha([dado("Sabor", "FLAVOR")], ficha);
    expect(d).toEqual(dado("Sabor"));
  });
  it("um campo não recebe dois dados", () => {
    expect(ligarNaFicha([dado("Altura total", "HEIGHT"), dado("Altura")], ficha).map((d) => d.atributo)).toEqual(["HEIGHT", undefined]);
  });
});

describe("linhasDaFicha", () => {
  it("mostra os campos com a resposta e o que sobrou; marca tem lugar próprio", () => {
    const { linhas, avulsos } = linhasDaFicha([dado("Altura", "HEIGHT"), dado("Lavável")], ficha);
    expect(linhas.map((l) => [l.campo.id, l.dado?.nome ?? null])).toEqual([["HEIGHT", "Altura"], ["MATERIALS", null], ["RODS", null]]);
    expect(avulsos.map((d) => d.nome)).toEqual(["Lavável"]);
  });
});
