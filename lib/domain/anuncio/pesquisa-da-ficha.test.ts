import { describe, expect, it } from "vitest";
import { valorNoTexto } from "./dados";
import { lerRespostaColada, pedidoParaColar } from "./esquema";
import { lerFicha } from "./ficha";
import { sugerirPelaFicha } from "./ficha-de-parecidos";
import { ESQUEMA_DA_PESQUISA_DA_FICHA, jaPesquisou, juntarPesquisaDaFicha, oQuePesquisar, pedidoDaPesquisaDaFicha, sugestoesDaPesquisa } from "./pesquisa-da-ficha";
import { lerRascunho } from "./rascunho";

const cm = [{ id: "cm", name: "cm" }, { id: "m", name: "m" }];
const ficha = lerFicha([
  { id: "BRAND", name: "Marca", value_type: "string", tags: { required: true } },
  { id: "COLOR", name: "Cor", value_type: "string", tags: {} },
  { id: "IMPORT_DUTY", name: "Imposto de importação", value_type: "list", values: [{ id: "1", name: "0 %" }], tags: {} },
  { id: "MAX_WEIGHT", name: "Peso máximo suportado", value_type: "number_unit", allowed_units: [{ id: "kg", name: "kg" }], tags: {} },
  { id: "IS_FOLDABLE", name: "É dobrável", value_type: "boolean", values: [{ id: "10", name: "Sim" }, { id: "11", name: "Não" }], tags: {} },
  { id: "TYPE", name: "Tipo de varal", value_type: "list", values: [{ id: "5", name: "De chão" }, { id: "6", name: "De janela" }], tags: {} },
  { id: "WIDTH", name: "Largura aberto", value_type: "number_unit", allowed_units: cm, tags: {} },
  { id: "LENGTH", name: "Comprimento aberto", value_type: "number_unit", allowed_units: cm, tags: {} },
  { id: "MATERIAL", name: "Material", value_type: "string", values: [{ id: "7", name: "Alumínio" }], tags: { required: true } },
]);
const anuncio = (extra: object = {}) => lerRascunho("a1", { produto: { nome: "Varal de  Janela", marca: "Lar & Cia" }, categoria: { id: "MLB73072", nome: "Varais", caminho: "Casa › Varais" }, ...extra });
const rotulos = (r = anuncio(), f = ficha) => oQuePesquisar(r, f).map((p) => p.rotulo);
const item = (campo: string, valor: string, produto = "parecido", link = "https://loja.com.br/varal") => ({ campo, valor, produto, link });
const daNet = { nome: "Largura aberto", atributo: "WIDTH", valor: "73 cm", origem: "internet", link: "https://loja.com.br/varal", aproximado: true };

describe("o que pesquisar", () => {
  it("o obrigatório e as medidas primeiro; marca, cor, carga e imposto nunca", () => {
    expect(rotulos()).toEqual(["Material", "Largura aberto", "Comprimento aberto", "Peso", "Tipo de varal", "É dobrável"]);
  });
  it("só o que ficou em branco ou é palpite: o que tem resposta ou um \"não sei\" fica", () => {
    const r = anuncio({ dados: [
      { nome: "Material", atributo: "MATERIAL", valor: "Alumínio", situacao: "a_confirmar", origem: "foto" }, { nome: "Largura aberto", atributo: "WIDTH", valor: "70 cm", situacao: "a_confirmar", origem: "suposicao" },
      { nome: "Comprimento aberto", atributo: "LENGTH", valor: "", situacao: "nao_sei" }, { nome: "Diâmetro do tubo", valor: "", origem: "foto" },
    ] });
    expect(rotulos(r)).toEqual(["Largura aberto", "Diâmetro do tubo", "Peso", "Tipo de varal", "É dobrável"]);
  });
  it("o extra depende do produto: erva não tem altura, garrafa tem capacidade, saco tem espessura em micras", () => {
    const vazia = lerFicha([]), de = (nome: string, caminho = "Casa") => oQuePesquisar(lerRascunho("a", { produto: { nome }, categoria: { id: "MLB1", nome: "x", caminho } }), vazia);
    expect(de("Erva Mate Menta 500g", "Alimentos e Bebidas › Erva-Mate")).toEqual([]);
    expect(de("Garrafa de água").map((p) => p.rotulo)).toEqual(expect.arrayContaining(["Capacidade", "Diâmetro"]));
    expect(de("Varal de janela").map((p) => p.rotulo)).toEqual(["Material", "Peso", "Altura", "Largura", "Comprimento"]);
    const sacos = de("Sacos a vácuo 20x30");
    expect(pedidoDaPesquisaDaFicha(anuncio(), sacos)).toContain("Espessura em micras");
    expect(sacos.map((p) => p.rotulo)).toContain("Espessura");
  });
});

describe("o pedido", () => {
  it("leva o produto e como responder cada campo, e nada do dinheiro", () => {
    const r = anuncio({ preco: { venda: 89.9, custo: 31.7 }, dados: [{ nome: "Quantidade de varetas", valor: "5", situacao: "confirmado" }, { nome: "Acabamento", valor: "Fosco", origem: "suposicao" }] }), p = pedidoDaPesquisaDaFicha(r, oQuePesquisar(r, ficha));
    expect(p).toContain("PRODUTO\nVaral de Janela\nMarca: Lar & Cia\nTipo: Varais");
    expect(p).toContain("- Quantidade de varetas: 5");
    expect(p).toContain("- Material | opções: Alumínio (aceita outro valor)\n- Largura aberto | uma medida só, em cm, m");
    expect(p).toContain("É dobrável | responda Sim ou Não");
    expect(p).not.toMatch(/Fosco|89[.,]9|31[.,]7/);
  });
});

describe("o formato da resposta", () => {
  it("é estrito, e o exemplo que vai pro ChatGPT não vira dado se voltar igual", () => {
    const itens = (ESQUEMA_DA_PESQUISA_DA_FICHA.properties as Record<string, { items: { required: string[]; properties: object } }>).dados.items;
    expect([...itens.required].sort()).toEqual(["campo", "link", "produto", "valor"]);
    expect(sugestoesDaPesquisa(lerRespostaColada(pedidoParaColar("x", ESQUEMA_DA_PESQUISA_DA_FICHA)), { perguntas: oQuePesquisar(anuncio(), ficha), marca: "" })).toEqual([]);
  });
});

describe("a resposta", () => {
  const perguntas = oQuePesquisar(anuncio(), ficha), le = (dados: unknown[], extra: { marca?: string; paginas?: string[] } = {}) => sugestoesDaPesquisa({ dados }, { perguntas, marca: "", ...extra });
  it("vira sugestão com a página, esperando o sim; parecido leva \"aprox.\"", () => {
    const [d] = le([item("Largura aberto", "73 cm")]);
    expect(d).toMatchObject({ nome: "Largura aberto", atributo: "WIDTH", valor: "73 cm", situacao: "a_confirmar", origem: "internet", link: "https://loja.com.br/varal", aproximado: true, porque: "produto parecido, em loja.com.br" });
    expect(valorNoTexto(d)).toBe("aprox. 73 cm");
  });
  it("acha o campo pelo nome: responder um deles antes de colar não troca os outros de lugar", () => {
    const resposta = { dados: [item("largura aberto | uma medida só, em cm, m", "73 cm"), item("- Comprimento aberto", "49 cm"), item("7", "1 kg"), item("", "2 kg")] }, sobrou = perguntas.filter((p) => p.rotulo !== "Largura aberto");
    expect(sugestoesDaPesquisa(resposta, { perguntas, marca: "" }).map((d) => [d.nome, d.valor])).toEqual([["Largura aberto", "73 cm"], ["Comprimento aberto", "49 cm"]]);
    expect(sugestoesDaPesquisa(resposta, { perguntas: sobrou, marca: "" }).map((d) => [d.nome, d.valor])).toEqual([["Comprimento aberto", "49 cm"]]);
  });
  it("\"mesmo produto\" só vale com marca", () => {
    const mesmo = item("Largura aberto", "73 cm", "mesmo");
    expect(le([mesmo], { marca: "Lar & Cia" })[0]).not.toHaveProperty("aproximado");
    expect(le([mesmo], { marca: "Genérica" })[0]).toMatchObject({ aproximado: true });
  });
  it("o que o campo não aceita, e página que a IA não abriu, ficam de fora", () => {
    expect(le([item("Largura aberto", "73 x 49 cm em L"), item("Tipo de varal", "De teto"), item("É dobrável", "talvez"), item("Material", "Alumínio", "parecido", "")])).toEqual([]);
    expect(le([item("Largura aberto", "73 cm")], { paginas: ["https://outra.com.br/varal"] })).toEqual([]);
  });
});

describe("juntar no anúncio", () => {
  const achou = sugestoesDaPesquisa({ dados: [item("Largura aberto", "73 cm"), item("Material", "Alumínio")] }, { perguntas: oQuePesquisar(anuncio(), ficha), marca: "" });
  it("não passa por cima do que a pessoa respondeu enquanto a IA pesquisava", () => {
    const agora = anuncio({ dados: [{ nome: "Largura aberto", atributo: "WIDTH", valor: "70 cm", situacao: "confirmado", origem: "pessoa" }] });
    const m = juntarPesquisaDaFicha(agora, achou), depois = anuncio({ ...m });
    expect(depois.dados.map((d) => [d.nome, d.valor, d.situacao])).toEqual([["Largura aberto", "70 cm", "confirmado"], ["Material", "Alumínio", "a_confirmar"]]);
    expect(depois.categoria).toMatchObject({ id: "MLB73072", pesquisada: "Varal de Janela" });
    expect(jaPesquisou(depois)).toBe(true);
  });
  it("mudou o nome: pesquisa de novo, e a resposta do nome antigo que ninguém confirmou sai", () => {
    const antes = anuncio({ categoria: { id: "MLB73072", nome: "Varais", pesquisada: "Varal de Chão" }, dados: [daNet, { ...daNet, nome: "Comprimento aberto", atributo: "LENGTH", situacao: "confirmado" }] });
    expect(jaPesquisou(antes)).toBe(false);
    expect(rotulos(antes)).toContain("Largura aberto");
    expect((juntarPesquisaDaFicha(antes, []).dados as { nome: string }[]).map((d) => d.nome)).toEqual(["Comprimento aberto"]);
  });
  it("o mesmo código de barras vale mais que a página; parecido, não", () => {
    const r = anuncio({ dados: [daNet] }), de = (origem: "catalogo" | "parecidos") => sugerirPelaFicha({ nome: r.produto.nome, campos: ficha.campos, dados: r.dados, fontes: [1, 2].map(() => ({ origem, nome: "Varal", atributos: [{ nome: "Largura aberto", valor: "80 cm" }] })) }).filter((d) => d.atributo === "WIDTH").map((d) => d.valor);
    expect([de("catalogo"), de("parecidos")]).toEqual([["80 cm"], []]);
  });
});
