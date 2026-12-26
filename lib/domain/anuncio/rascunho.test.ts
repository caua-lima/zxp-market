import { describe, expect, it } from "vitest";
import { aplicarMudancas, duplicarRascunho, estaVazio, lerGarantia, lerMudancas, lerRascunho, prazoDaGarantia, precoCheio, resumir, semPreco, trabalhando, TRABALHO_VENCE_MS } from "./rascunho";

const IMG_A = "abcdefgh12345678", IMG_B = "bbbbbbbb12345678";
const guardado = {
  situacao: "pronto", criadoEm: 1, criadoPor: "a@x.com", atualizadoEm: 2, atualizadoPor: "b@x.com",
  produto: { nome: " Garrafa  Térmica ", marca: "Marca", referenciaLink: "https://produto.exemplo.com/x" },
  fotos: [{ id: IMG_A, largura: 1000, altura: 1200 }, { id: "../fora", largura: 1, altura: 1 }],
  dados: [{ nome: "Cor", valor: "Preta", situacao: "confirmado", atributo: "COLOR" }, { nome: "Material", valor: "Inox", situacao: "confirmado" }],
  imagens: { i1: { versoes: { [IMG_A]: { em: 10, origem: "gerada" }, [IMG_B]: { em: 20, origem: "colada" } } }, i2: { roteiro: { titulo: "OI" }, trabalho: { id: IMG_B, desde: 5, por: "a@x.com" } } },
  titulo: "Garrafa Térmica Inox 500ml", preco: { venda: 90, desconto: 10, tipo: "gold_pro" },
  publicacoes: [{ canal: "full", mlb: "MLB123", titulo: "Garrafa" }, { mlb: "outro" }],
};

describe("lerRascunho", () => {
  const r = lerRascunho("r1", guardado);
  it("abre um rascunho vazio sem quebrar", () => {
    const v = lerRascunho("novo", undefined);
    expect(v).toMatchObject({ id: "novo", situacao: "montando", fotos: [], categoria: null, preco: null, canais: [], garantia: { prazo: 7, unidade: "dias" } });
    expect(Object.keys(v.imagens)).toHaveLength(7);
  });
  it("guarda com que nome já procurou produtos parecidos, e outra categoria começa de novo", () => {
    const categoria = { id: "MLB10", nome: "Garrafas", caminho: "Casa", limiteTitulo: 60, procurada: "Garrafa  Térmica" };
    expect([lerRascunho("x", { categoria }).categoria?.procurada, lerRascunho("x", { categoria: { ...categoria, procurada: undefined } }).categoria]).toEqual(["Garrafa Térmica", { id: "MLB10", nome: "Garrafas", caminho: "Casa", limiteTitulo: 60 }]);
  });
  it("descarta id e publicação que não têm cara de id", () => {
    expect(r.fotos.map((f) => f.id)).toEqual([IMG_A]);
    expect(r.fotoPrincipal).toBe(IMG_A);
    expect(r.publicacoes.map((p) => p.mlb)).toEqual(["MLB123"]);
    expect(r.produto.nome).toBe("Garrafa Térmica");
  });
  it("sem escolha, vale a imagem mais nova", () => {
    expect(r.imagens[1].versoes.map((v) => v.id)).toEqual([IMG_B, IMG_A]);
    expect(r.imagens[1].escolhida).toBe(IMG_B);
    expect(resumir(r)).toMatchObject({ imagensProntas: 1, mlbs: ["MLB123"] });
  });
  it("esconde o preço de quem não vê o financeiro, mas diz que ele existe", () => {
    expect(semPreco(r)).toMatchObject({ preco: null, precoDefinido: true });
  });
});

describe("lerMudancas", () => {
  it("troca só o pedaço que veio, já limpo, e ignora o resto", () => {
    expect(lerMudancas({ titulo: " Novo  título ", situacao: "publicado", criadoPor: "x", publicacoes: [], roteiros: { 3: { titulo: "VEDA BEM", cena: "x" }, 9: {} }, escolhidas: { 1: IMG_A, 2: "a.b" } }, { preco: false })).toEqual([
      { caminho: ["titulo"], valor: "Novo título" },
      { caminho: ["imagens", "i3", "roteiro"], valor: { titulo: "VEDA BEM", subtitulo: "", itens: [], cena: "x" } },
      { caminho: ["imagens", "i1", "escolhida"], valor: IMG_A },
    ]);
    expect(lerMudancas("x", { preco: true })).toEqual([]);
  });
  it("preço só entra de quem vê o financeiro", () => {
    const pedido = { preco: { venda: "89.999", desconto: 200, tipo: "outro" } };
    expect(lerMudancas(pedido, { preco: false })).toEqual([]);
    expect(lerMudancas(pedido, { preco: true })).toEqual([{ caminho: ["preco"], valor: { venda: 90, desconto: 80, tipo: "gold_special" } }]);
  });
  it("miniatura grande ou que não é imagem não entra", () => {
    expect(lerMudancas({ miniatura: `data:image/jpeg;base64,${"A".repeat(20_000)}` }, { preco: false })[0].valor).toBe("");
    expect(lerMudancas({ miniatura: "javascript:alert(1)" }, { preco: false })[0].valor).toBe("");
    expect(lerMudancas({ miniatura: "data:image/jpeg;base64,AAAA" }, { preco: false })[0].valor).toBe("data:image/jpeg;base64,AAAA");
  });
  it("a tela aplica igual ao servidor, sem mexer no original", () => {
    const r = lerRascunho("r1", guardado);
    const n = aplicarMudancas(r, { titulo: "Outro", escolhidas: { 1: IMG_A }, roteiros: { 2: { titulo: "NOVO" } } }, { preco: false });
    expect([n.titulo, n.imagens[1].escolhida, n.imagens[2].roteiro.titulo, n.precoDefinido]).toEqual(["Outro", IMG_A, "NOVO", true]);
    expect(r.titulo).toBe("Garrafa Térmica Inox 500ml");
  });
});

describe("garantia e preço", () => {
  it("escreve o prazo como o ML mostra", () => {
    expect(prazoDaGarantia(lerGarantia({ prazo: 1, unidade: "meses" }))).toBe("1 mês");
    expect(prazoDaGarantia(lerGarantia({ prazo: 90, unidade: "dias" }))).toBe("90 dias");
    expect(prazoDaGarantia(lerGarantia({ tipo: "sem" }))).toBe("");
  });
  it("o preço cheio volta pro de venda com o desconto", () => {
    expect(precoCheio({ venda: 90, desconto: 10, tipo: "gold_special" })).toBe(100);
    expect(precoCheio({ venda: 59.9, desconto: 0, tipo: "gold_special" })).toBe(59.9);
  });
});

describe("duplicarRascunho", () => {
  it("mantém o título e pergunta de novo só o que muda", () => {
    const d = lerRascunho("r2", duplicarRascunho(lerRascunho("r1", guardado)));
    expect(d.titulo).toBe("Garrafa Térmica Inox 500ml");
    expect(d.dados.map((x) => [x.nome, x.situacao])).toEqual([["Cor", "a_confirmar"], ["Material", "confirmado"]]);
    expect(d.fotos).toEqual([]);
    expect(d.imagens[1].versoes).toEqual([]);
    expect(d.imagens[2].roteiro.titulo).toBe("OI");
    expect(d.imagens[2].trabalho).toBeNull();
    expect(d.publicacoes).toEqual([]);
    expect(d.situacao).toBe("montando");
  });
});

describe("trabalhando", () => {
  it("passado o limite da função, a imagem não vem mais", () => {
    expect(trabalhando({ id: IMG_A, desde: 1000, por: "" }, 1000 + TRABALHO_VENCE_MS - 1)).toBe(true);
    expect(trabalhando({ id: IMG_A, desde: 1000, por: "" }, 1000 + TRABALHO_VENCE_MS)).toBe(false);
    expect(trabalhando({ id: IMG_A, desde: 1000, por: "", erro: "x" }, 1001)).toBe(false);
    expect(trabalhando(null, 1)).toBe(false);
  });
});

describe("um campo do produto por vez", () => {
  it("muda só o campo que veio, na tela e no pedido pro banco", () => {
    expect(lerMudancas({ campos: { marca: " Marca  Nova ", inventado: 1 } }, { preco: false })).toEqual([{ caminho: ["produto", "marca"], valor: "Marca Nova" }]);
    const r = lerRascunho("r", { produto: { nome: "Garrafa", sobre: "Texto" } });
    expect(aplicarMudancas(r, { campos: { marca: "Marca" } }, { preco: false }).produto).toMatchObject({ nome: "Garrafa", sobre: "Texto", marca: "Marca" });
  });
  it("com o produto inteiro junto vira um pedido só: o banco recusa os dois caminhos na mesma gravação", () => {
    expect(lerMudancas({ produto: { nome: "Garrafa" }, campos: { marca: "Marca" } }, { preco: false })).toEqual([{ caminho: ["produto"], valor: expect.objectContaining({ nome: "Garrafa", marca: "Marca" }) }]);
  });
});

describe("resumir", () => {
  it("a cor separa duas cópias na lista; a que ninguém confirmou não aparece", () => {
    expect(resumir(lerRascunho("r1", guardado)).variacao).toBe("Preta");
    expect(resumir(lerRascunho("r2", duplicarRascunho(lerRascunho("r1", guardado)))).variacao).toBe("");
  });
});

describe("estaVazio", () => {
  it("só o que ninguém tocou some sem perguntar", () => {
    expect(estaVazio(lerRascunho("v", {}))).toBe(true);
    expect(estaVazio(lerRascunho("v", { produto: { sobre: "Texto do fornecedor" } }))).toBe(false);
    expect(estaVazio(lerRascunho("v", { fotos: [{ id: "foto00000001", largura: 10, altura: 10 }] }))).toBe(false);
    expect(estaVazio(lerRascunho("v", { situacao: "publicado" }))).toBe(false);
  });
});
