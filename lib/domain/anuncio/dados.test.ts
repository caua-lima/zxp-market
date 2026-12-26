import { describe, expect, it } from "vitest";
import { aConfirmar, confirmados, deOndeVeio, juntarSugestoes, lerDados, numerosSemOrigem, responder, valorNoTexto, type DadoDoProduto } from "./dados";

const dado = (d: Partial<DadoDoProduto> & { nome: string }): DadoDoProduto => ({ id: d.nome, valor: "", situacao: "a_confirmar", origem: "pessoa", ...d });

describe("deOndeVeio", () => {
  it("diz a origem e o motivo, sem repetir o que a origem já disse", () => {
    expect(deOndeVeio({ origem: "foto", porque: "escrito no rótulo" })).toBe("visto na foto: escrito no rótulo");
    expect(deOndeVeio({ origem: "foto", porque: "Visto na foto." })).toBe("visto na foto");
    expect(deOndeVeio({ origem: "suposicao" })).toBe("palpite da IA");
    expect(deOndeVeio({ origem: "parecidos", porque: "igual em 3 no Mercado Livre" })).toBe("de produtos parecidos: igual em 3 no Mercado Livre");
  });
});

describe("valorNoTexto", () => {
  it("medida de um produto parecido leva \"aprox.\"; a digitada, a do código de barras e o que não é medida, não", () => {
    const de = (origem: DadoDoProduto["origem"], valor: string) => valorNoTexto({ origem, valor });
    expect([de("parecidos", "73 cm"), de("parecidos", "1,5 L"), de("parecidos", "120 micras")]).toEqual(["aprox. 73 cm", "aprox. 1,5 L", "aprox. 120 micras"]);
    expect([de("pessoa", "73 cm"), de("catalogo", "73 cm"), de("nome", "500 g"), de("parecidos", "Não"), de("parecidos", "5"), de("parecidos", "Alumínio")]).toEqual(["73 cm", "73 cm", "500 g", "Não", "5", "Alumínio"]);
  });
});

describe("o que veio da internet", () => {
  const daNet = { nome: "Largura", valor: "73 cm", origem: "internet", link: "https://loja.com.br/varal", aproximado: true, porque: "produto parecido, em loja.com.br" };
  it("guarda a página, e só leva \"aprox.\" quando é de um produto parecido", () => {
    const [d] = lerDados([daNet]), [mesmo] = lerDados([{ ...daNet, aproximado: false }]);
    expect(d).toMatchObject({ origem: "internet", link: "https://loja.com.br/varal", aproximado: true, situacao: "a_confirmar" });
    expect(deOndeVeio(d)).toBe("da internet: produto parecido, em loja.com.br");
    expect([valorNoTexto(d), valorNoTexto(mesmo)]).toEqual(["aprox. 73 cm", "73 cm"]);
  });
  it("sem página, com link perigoso ou de busca, é palpite", () => {
    for (const link of [undefined, "javascript:alert(1)", "https://www.google.com/search?q=varal"]) {
      const [d] = lerDados([{ ...daNet, link }]);
      expect(d.origem).toBe("suposicao");
      expect(d).not.toHaveProperty("link");
    }
    // Só a internet tem página: o link não gruda em outra origem.
    expect(lerDados([{ ...daNet, origem: "foto" }])[0]).not.toHaveProperty("link");
  });
  it("o sim guarda a página; digitar por cima apaga", () => {
    const dados = lerDados([daNet]), alvo = { id: dados[0].id, nome: "Largura" };
    expect(responder(dados, alvo, { situacao: "confirmado" })[0]).toMatchObject({ situacao: "confirmado", link: "https://loja.com.br/varal", aproximado: true });
    const [meu] = responder(dados, alvo, { valor: "70 cm" });
    expect(meu.origem).toBe("pessoa");
    expect(valorNoTexto(meu)).toBe("70 cm");
    expect(meu).not.toHaveProperty("link");
  });
});

describe("lerDados", () => {
  it("normaliza, corta repetido e não aceita confirmação de valor vazio", () => {
    const d = lerDados([
      { nome: " Material ", valor: "Aço  inox", situacao: "confirmado", origem: "pessoa", atributo: "material" },
      { nome: "Material da peça", valor: "Outro", atributo: "MATERIAL" },
      { nome: "Peso", valor: "", situacao: "confirmado" },
      { nome: "", valor: "x" }, null,
      { nome: "Cor", valor: "Azul", situacao: "inventada", origem: "sonho", opcoes: ["Azul", "Azul", "Preto"] },
    ]);
    expect(d).toEqual([
      { id: "atributo:MATERIAL", nome: "Material", valor: "Aço inox", situacao: "confirmado", origem: "pessoa", atributo: "MATERIAL" },
      { id: "nome:peso", nome: "Peso", valor: "", situacao: "a_confirmar", origem: "pessoa" },
      { id: "nome:cor", nome: "Cor", valor: "Azul", situacao: "a_confirmar", origem: "pessoa", opcoes: ["Azul", "Preto"] },
    ]);
    expect(lerDados("nada")).toEqual([]);
  });
});

describe("juntarSugestoes", () => {
  const atuais = [
    dado({ nome: "Material", valor: "Inox", situacao: "confirmado", atributo: "MATERIAL" }),
    dado({ nome: "Peso", situacao: "nao_sei" }),
    dado({ nome: "Capacidade" }),
    dado({ nome: "Altura", valor: "20 cm" }),
  ];
  it("não passa por cima do que a pessoa confirmou, digitou ou disse que não sabe", () => {
    const r = juntarSugestoes(atuais, lerDados([
      { nome: "Material", valor: "Alumínio", atributo: "MATERIAL", origem: "foto" }, { nome: "peso", valor: "300 g", origem: "suposicao" },
      { nome: "Altura", valor: "25 cm", origem: "foto" }, { nome: "Capacidade", valor: "500 ml", origem: "foto", porque: "escrito no rótulo", opcoes: ["500 ml", "750 ml"] },
      { nome: "Cor", valor: "Preta", situacao: "confirmado", origem: "foto" },
    ]));
    expect(r.map((d) => [d.nome, d.valor, d.situacao])).toEqual([
      ["Material", "Inox", "confirmado"], ["Peso", "", "nao_sei"], ["Capacidade", "500 ml", "a_confirmar"], ["Altura", "20 cm", "a_confirmar"], ["Cor", "Preta", "a_confirmar"],
    ]);
    expect(confirmados(r)).toHaveLength(1);
    expect(aConfirmar(r).map((d) => d.nome)).toEqual(["Capacidade", "Altura", "Cor"]);
  });
  it("palpite da IA não troca o que está no nome nem o que produtos iguais dizem; o que ela leu na foto troca", () => {
    const deIguais = [dado({ nome: "Largura", valor: "73 cm", origem: "parecidos" })], com = (origem: DadoDoProduto["origem"]) => juntarSugestoes(deIguais, [dado({ nome: "Largura", valor: "60 cm", origem })])[0].valor;
    expect([com("suposicao"), com("foto"), com("fornecedor")]).toEqual(["73 cm", "60 cm", "60 cm"]);
    expect(juntarSugestoes([dado({ nome: "Sabor", valor: "Menta", origem: "nome" })], [dado({ nome: "Sabor", valor: "Limão", origem: "suposicao" })])[0].valor).toBe("Menta");
  });
  it("reler as fotos sem achar a medida não tira o \"aprox.\" da que veio de um parecido", () => {
    const [d] = juntarSugestoes([dado({ nome: "Largura", valor: "73 cm", origem: "parecidos" })], [dado({ nome: "Largura", valor: "", origem: "foto" })]);
    expect(d.origem).toBe("parecidos");
    expect(valorNoTexto(d)).toBe("aprox. 73 cm");
  });
  it("acha o mesmo dado pelo nome quando só um dos dois tem o atributo do ML", () => {
    expect(juntarSugestoes([dado({ nome: "Capacidade" })], lerDados([{ nome: "Capacidade", valor: "1 L", atributo: "CAPACITY", origem: "foto" }]))).toHaveLength(1);
  });
});

describe("numerosSemOrigem", () => {
  const fontes = ["Garrafa Térmica 500ml", "Potência 1200 W", "1,5 L", "Garantia de 90 dias"];
  it("aponta só o número que ninguém confirmou", () => {
    expect(numerosSemOrigem("Garrafa 500 ml, 1.200W, 1,5L e garantia de 90 dias. Gela por 12 horas e suporta 5kg.", fontes)).toEqual(["12 horas", "5kg"]);
  });
  it("a unidade conta: 24 cm na ficha não autoriza 24 horas no texto", () => {
    expect(numerosSemOrigem("24 horas gelada, 24 centímetros de altura, 24 varetas", ["24 cm"])).toEqual(["24 horas"]);
    expect(numerosSemOrigem("5 varetas", ["5"])).toEqual([]);
  });
  it("contagem de item não é medida", () => { expect(numerosSemOrigem("- 1x Garrafa\n- 2x Tampa", fontes)).toEqual([]); });
  it("percentual sem fonte é apontado", () => { expect(numerosSemOrigem("100% inox, 100% vedada", fontes)).toEqual(["100%"]); });
});

describe("responder", () => {
  const dados = lerDados([
    { id: "m", nome: "Material", valor: "Inox", atributo: "MATERIAL", situacao: "a_confirmar", origem: "foto", porque: "escrito no rótulo", opcoes: ["Inox", "Alumínio"] },
    { id: "x", nome: "Dica de uso", valor: "Lavar à mão", situacao: "confirmado" },
  ]);
  it("aceitar o palpite guarda de onde veio; escrever outro valor passa a ser da pessoa", () => {
    expect(responder(dados, { nome: "Material", atributo: "MATERIAL" }, { situacao: "confirmado" })[0]).toMatchObject({ valor: "Inox", situacao: "confirmado", origem: "foto", porque: "escrito no rótulo" });
    const r = responder(dados, { nome: "Material", atributo: "MATERIAL" }, { valor: "Alumínio" })[0];
    expect(r).toMatchObject({ id: "m", valor: "Alumínio", situacao: "confirmado", origem: "pessoa", opcoes: ["Inox", "Alumínio"] });
    expect(r.porque).toBeUndefined();
  });
  it("campo sem resposta nasce confirmado; apagado, volta a ficar em branco", () => {
    const com = responder(dados, { nome: "Altura", atributo: "HEIGHT" }, { valor: "24 cm" });
    expect(com.at(-1)).toEqual({ id: "atributo:HEIGHT", nome: "Altura", atributo: "HEIGHT", valor: "24 cm", situacao: "confirmado", origem: "pessoa" });
    expect(responder(com, { nome: "Altura", atributo: "HEIGHT" }, { valor: "" })).toEqual(dados);
  });
  it("não sei e não se aplica ficam anotados; dado avulso apagado não some no meio da digitação", () => {
    expect(responder(dados, { nome: "Voltagem", atributo: "VOLTAGE" }, { situacao: "nao_se_aplica" }).at(-1)).toMatchObject({ atributo: "VOLTAGE", situacao: "nao_se_aplica" });
    expect(responder(dados, { id: "x", nome: "Dica de uso" }, { valor: "" })).toHaveLength(2);
  });
});
