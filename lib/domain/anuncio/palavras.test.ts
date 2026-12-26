import { describe, expect, it } from "vitest";
import { chaveDaPalavra, mesmasPalavras, palavrasDe } from "./palavras";

describe("chaveDaPalavra", () => {
  it.each([
    ["Varais", "varal"], ["roupas", "roupa"], ["papéis", "papel"], ["fáceis", "fácil"], ["portáteis", "portátil"], ["infantis", "infantil"],
    ["balões", "balão"], ["pães", "pão"], ["mãos", "mão"], ["flores", "flor"], ["luzes", "luz"], ["gases", "gás"], ["meses", "mês"],
    ["bases", "base"], ["telefones", "telefone"], ["homens", "homem"], ["lençóis", "lençol"], ["azuis", "azul"], ["portugueses", "português"],
    ["TÊNIS", "tenis"], ["clientes", "cliente"], ["cores", "cor"], ["pais", "pai"], ["árvores", "árvore"],
  ])("%s e %s são a mesma palavra", (a, b) => { expect(chaveDaPalavra(a)).toBe(chaveDaPalavra(b)); });
  it.each([["mesa", "mês"], ["cor", "couro"], ["varal", "vara"], ["127V", "220V"]])("%s e %s são diferentes", (a, b) => {
    expect(chaveDaPalavra(a)).not.toBe(chaveDaPalavra(b));
  });
  it("mantém medida com vírgula como uma palavra só", () => {
    expect(palavrasDe("Garrafa 1,5L, inox!")).toEqual(["Garrafa", "1,5L", "inox"]);
  });
});

describe("mesmasPalavras", () => {
  it("ignora ordem, acento, plural e artigo", () => {
    expect(mesmasPalavras("Quantidade de varetas", "Vareta (quantidade)")).toBe(true);
    expect(mesmasPalavras("Garrafa Térmica Preta", "Garrafa Térmica Azul")).toBe(false);
    expect(mesmasPalavras("", "")).toBe(false);
  });
});
