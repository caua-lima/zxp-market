import { describe, expect, it } from "vitest";
import { filtrarOpcoes, irmaosDoAnuncio, lerProdutoDoEstoque, opcoesDoEstoque, type ProdutoParaAnunciar } from "./do-estoque";

const ler = (id: string, b: object) => lerProdutoDoEstoque(id, b) as ProdutoParaAnunciar;

describe("escolher do Estoque", () => {
  const full = ler("a", { name: "Garrafa Azul", sku: "GAR", canal: "full", grupo: "Garrafa Azul", mlb: "mlb-100", custo: "9,90", imposto: "8" });
  const agencias = ler("b", { name: "Garrafa Azul Agências", sku: "GAR-AG", canal: "agencias", grupo: "garrafa azul", mlbs: ["MLB200", "MLB100"] });

  it("Full e Agências do mesmo grupo viram uma opção com os dois SKUs", () => {
    expect(opcoesDoEstoque([agencias, full])).toEqual([{ chave: "grupo:garrafa azul", nome: "Garrafa Azul", estoqueId: "a", skus: { full: "GAR", agencias: "GAR-AG" }, mlbs: ["MLB200", "MLB100"] }]);
  });
  it("custo e imposto nunca saem", () => {
    expect(Object.keys(full).sort()).toEqual(["canal", "grupo", "id", "mlbs", "nome", "sku"]);
  });
  it("sozinho e sem lado: o SKU serve pros dois, e o nome perde o sufixo do canal", () => {
    expect(opcoesDoEstoque([ler("c", { name: "Varal Agências", sku: "V1", canal: "agencias" }), ler("d", { name: "Balde", sku: "B1" })])).toMatchObject([
      { nome: "Balde", skus: { full: "B1", agencias: "B1" } },
      { nome: "Varal", skus: { full: "", agencias: "V1" } },
    ]);
  });
  it("inativo e sem nome ficam de fora", () => {
    expect(lerProdutoDoEstoque("x", { name: "Velho", ativo: false })).toBeNull();
    expect(lerProdutoDoEstoque("x", { sku: "1" })).toBeNull();
  });
  it("os outros anúncios do mesmo produto, pra achar o que falta na ficha deste", () => {
    expect(irmaosDoAnuncio([agencias, full, ler("d", { name: "Balde", mlb: "MLB300" })], ["MLB100"])).toEqual(["MLB200"]);
    expect(irmaosDoAnuncio([agencias, full], ["MLB999"])).toEqual([]);
  });
  it("busca por qualquer ordem, sem acento, e por SKU", () => {
    const o = opcoesDoEstoque([full, ler("d", { name: "Balde de Aço", sku: "B1" })]);
    expect(filtrarOpcoes(o, "aco balde").map((x) => x.nome)).toEqual(["Balde de Aço"]);
    expect(filtrarOpcoes(o, "gar").map((x) => x.nome)).toEqual(["Garrafa Azul"]);
    expect(filtrarOpcoes(o, " ")).toHaveLength(2);
  });
});
