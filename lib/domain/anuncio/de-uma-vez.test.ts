import { describe, expect, it } from "vitest";
import { assinaturaDosDados, comTudoConfirmado, confirmarTudo, faltaConferir, linkOuTexto, naCaixa, semRefazerSozinho, tituloDoLink } from "./de-uma-vez";
import { aplicarMudancas, lerRascunho } from "./rascunho";

const r = lerRascunho("r", {
  produto: { nome: "Garrafa", marca: "Marca X" }, categoria: { id: "MLB1", nome: "Garrafas", caminho: "Casa", limiteTitulo: 60, sugerida: true },
  acompanha: ["1x Garrafa"], acompanhaSugerido: ["1x garrafa", "1x Manual"],
  dados: [{ nome: "Altura", valor: "24 cm", situacao: "a_confirmar" }, { nome: "Cor", valor: "", situacao: "a_confirmar" }, { nome: "Peso", valor: "300 g", situacao: "nao_sei" }],
});

describe("uma conferência só", () => {
  it("confirma o que tem resposta; em branco e \"não sei\" ficam como estão", () => {
    expect(faltaConferir(r)).toBe(true);
    const depois = aplicarMudancas(r, confirmarTudo(r), { preco: false });
    expect(depois.dados.map((d) => d.situacao)).toEqual(["confirmado", "a_confirmar", "nao_sei"]);
    expect(depois.acompanha).toEqual(["1x Garrafa", "1x Manual"]);
    expect(depois.categoria).toMatchObject({ id: "MLB1" });
    expect(faltaConferir(depois)).toBe(false);
  });
  it("não repete o que já está na caixa", () => expect(naCaixa(r)).toEqual(["1x Garrafa", "1x Manual"]));
  it("concordar com tudo não refaz o texto; corrigir uma medida refaz", () => {
    const antes = assinaturaDosDados(comTudoConfirmado(r));
    expect(assinaturaDosDados(aplicarMudancas(r, confirmarTudo(r), { preco: false }))).toBe(antes);
    const corrigido = { ...r, dados: r.dados.map((d) => (d.nome === "Altura" ? { ...d, valor: "26 cm" } : d)) };
    expect(assinaturaDosDados(comTudoConfirmado(corrigido))).not.toBe(antes);
  });
  it("a marca é guardada, e sai quando alguém mexe no texto à mão", () => {
    expect(aplicarMudancas(r, { escritoCom: "abc" }, { preco: false }).escritoCom).toBe("abc");
    expect(semRefazerSozinho({ titulo: "Meu" })).toEqual({ titulo: "Meu", escritoCom: "" });
    expect(semRefazerSozinho({ titulo: "Da IA", escritoCom: "x" })).toEqual({ titulo: "Da IA", escritoCom: "x" });
    expect(semRefazerSozinho({ dados: [] })).toEqual({ dados: [] });
  });
});

describe("anúncio parecido", () => {
  it("separa link de texto", () => {
    expect(linkOuTexto(" https://produto.mercadolivre.com.br/MLB-1-varal-_JM ")).toEqual({ referenciaLink: "https://produto.mercadolivre.com.br/MLB-1-varal-_JM", referencia: "" });
    expect(linkOuTexto("www.mercadolivre.com.br/varal/p/MLB1").referenciaLink).toBe("https://www.mercadolivre.com.br/varal/p/MLB1");
    expect(linkOuTexto("Varal de janela com 5 varetas")).toEqual({ referenciaLink: "", referencia: "Varal de janela com 5 varetas" });
    expect(linkOuTexto("24/30")).toEqual({ referenciaLink: "", referencia: "24/30" });
  });
  it("tira o nome do endereço", () => {
    expect(tituloDoLink("https://produto.mercadolivre.com.br/MLB-123456-varal-de-janela-5-varetas-_JM?x=1#y")).toBe("varal de janela 5 varetas");
    expect(tituloDoLink("https://www.mercadolivre.com.br/garrafa-termica-500ml/p/MLB999")).toBe("garrafa termica 500ml");
    expect(tituloDoLink("https://mercadolivre.com/sec/abc")).toBe("");
    expect(tituloDoLink("nada")).toBe("");
  });
});
