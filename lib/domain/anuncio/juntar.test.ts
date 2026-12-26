import { describe, expect, it } from "vitest";
import { lerAnuncio, lerLeitura } from "./ia";
import { itensDeMedida, juntarAnuncio, juntarLeitura } from "./juntar";
import { aplicarMudancas, lerRascunho } from "./rascunho";

const base = lerRascunho("r", {
  produto: { nome: "Garrafa", marca: "" }, acompanha: ["1x Garrafa"],
  dados: [
    { nome: "Material", valor: "Inox", situacao: "confirmado" }, { nome: "Altura", valor: "24 cm", situacao: "confirmado" }, { nome: "Peso", valor: "300 g", situacao: "a_confirmar" },
    { nome: "Observação", valor: "Produto com acabamento fosco e tampa de rosca", situacao: "confirmado" },
  ],
});
const pode = { preco: false };

describe("juntarLeitura", () => {
  const l = lerLeitura({ nome: "Garrafa Térmica X", marca: "Marca Y", descricaoVisual: "Cilíndrica, preta.", cores: ["preto"], estilo: "rico", dados: [{ nome: "Material", valor: "Alumínio", origem: "foto" }, { nome: "Cor", valor: "Preta", origem: "foto" }], acompanha: ["1x garrafa", "1x Manual"] })!;
  it("completa o que faltava sem trocar o que a pessoa escreveu ou confirmou", () => {
    const r = aplicarMudancas(base, juntarLeitura(base, l), pode);
    expect(r.produto).toMatchObject({ nome: "Garrafa", marca: "Marca Y", descricaoVisual: "Cilíndrica, preta.", cores: ["preto"] });
    expect(r.dados.map((d) => [d.nome, d.valor, d.situacao]).slice(0, 1)).toEqual([["Material", "Inox", "confirmado"]]);
    expect(r.dados.at(-1)).toMatchObject({ nome: "Cor", situacao: "a_confirmar" });
    expect(r.acompanha).toEqual(["1x Garrafa"]);
    expect(r.acompanhaSugerido).toEqual(["1x Manual"]);
    expect(r.estilo).toBe("rico");
  });
  it("na segunda leitura o estilo escolhido fica", () => {
    const lido = aplicarMudancas(aplicarMudancas(base, juntarLeitura(base, l), pode), { estilo: "limpo" }, pode);
    expect(aplicarMudancas(lido, juntarLeitura(lido, l), pode).estilo).toBe("limpo");
  });
});

describe("itensDeMedida", () => {
  it("medida confirmada primeiro; sem confirmar ou comprido demais fica fora", () => {
    expect(itensDeMedida(base.dados)).toEqual(["Altura: 24 cm", "Material: Inox"]);
  });
  it("espessura em micras é medida, e a que veio de um produto parecido sai com \"aprox.\"", () => {
    const de = (nome: string, valor: string, origem: "pessoa" | "parecidos") => ({ id: nome, nome, valor, situacao: "confirmado" as const, origem });
    expect(itensDeMedida([de("Material", "Nylon", "parecidos"), de("Espessura", "120 micras", "parecidos"), de("Largura", "25 cm", "pessoa")])).toEqual(["Espessura: aprox. 120 micras", "Largura: 25 cm", "Material: Nylon"]);
  });
});

describe("juntarAnuncio", () => {
  const a = lerAnuncio({
    titulos: ["Garrafa Térmica Inox Academia Trabalho", "Squeeze Inox Garrafa De Água"], palavras: ["squeeze", "cantil"], estrategia: { conceito: "Sempre gelada" },
    descricao: { abertura: "Garrafa!", apresentacao: "Leve.", beneficios: ["Leve"] },
    imagens: [{ n: 2, titulo: "LEVE PRA TODO LADO" }, { n: 3, titulo: "NÃO VAZA" }, { n: 5, titulo: "MEDIDAS", itens: ["Altura: 99 cm"] }],
  })!;
  it("escreve tudo e, na imagem de medidas, só usa dado confirmado", () => {
    const editado = aplicarMudancas(base, { modeloLivre: "velho", descricaoLivre: "velha" }, pode);
    const r = aplicarMudancas(editado, juntarAnuncio(editado, a), pode);
    expect([r.titulo, r.titulo2]).toEqual(["Garrafa Térmica Inox Academia Trabalho", "Squeeze Inox Garrafa De Água"]);
    expect([r.modeloLivre, r.descricaoLivre]).toEqual(["", ""]);
    expect(r.imagens[5].roteiro.itens).toEqual(["Altura: 24 cm", "Material: Inox"]);
    expect(r.estrategia?.conceito).toBe("Sempre gelada");
  });
  it("refazer uma parte não encosta no resto", () => {
    expect(Object.keys(juntarAnuncio(base, a, { parte: "palavras" }))).toEqual(["palavras", "modeloLivre"]);
    expect(juntarAnuncio(base, a, { parte: "imagens", imagem: 3 })).toEqual({ roteiros: { 3: { titulo: "NÃO VAZA", subtitulo: "", itens: [], cena: "" } } });
  });
});
