import { describe, expect, it } from "vitest";
import { ESQUEMA_DO_ANUNCIO, esquemaDaParte, lerAnuncio, pedidoDoAnuncio } from "./ia";
import { juntarAnuncio } from "./juntar";
import { comObjecoes, lerObjecoes, objecoesEmLinhas } from "./objecoes";
import { entradaDoAnuncio } from "./pedidos";
import { aplicarMudancas, lerRascunho } from "./rascunho";

const lista = [{ objecao: "Risca o vidro?", resposta: "Apoio de borracha" }, { objecao: "Aguenta peso?", resposta: "" }];

describe("objeções na tela", () => {
  it("vai e volta do texto, e aceita a seta digitada no teclado", () => {
    expect(lerObjecoes(objecoesEmLinhas(lista))).toEqual(lista);
    expect(lerObjecoes(["- Entorta? -> Não, é de metal", "", "  "])).toEqual([{ objecao: "Entorta?", resposta: "Não, é de metal" }]);
  });
  it("salva mesmo em anúncio começado em branco", () => {
    const r = aplicarMudancas(lerRascunho("anuncio000001", {}), { estrategia: comObjecoes(null, lista) }, { preco: false });
    expect(r.estrategia?.objecoes).toEqual(lista);
  });
});

describe("refazer só as fotos de objeção", () => {
  const r = lerRascunho("anuncio000001", { produto: { nome: "Varal" }, estrategia: comObjecoes(null, lista), imagens: { i2: { roteiro: { titulo: "FICA" } }, i3: { roteiro: { titulo: "ANTIGA" } } } });
  const so = { parte: "objecoes" as const };
  it("o pedido leva a lista editada e o texto atual das duas, e só delas", () => {
    const p = pedidoDoAnuncio(entradaDoAnuncio(r, so));
    expect(p).toContain("Risca o vidro? → Apoio de borracha");
    expect(p).toContain("ANTIGA");
    expect(p).not.toContain("FICA");
    expect(JSON.stringify(esquemaDaParte("objecoes"))).toContain("Só as imagens 3 e 8");
    expect(JSON.stringify(ESQUEMA_DO_ANUNCIO)).not.toContain("Só as imagens 3 e 8");
  });
  it("só a 3 e a 8 mudam, mesmo que a resposta traga outra", () => {
    const a = lerAnuncio({ titulos: ["Outro"], imagens: [{ n: 2, titulo: "INTRUSA" }, { n: 3, titulo: "NÃO RISCA" }, { n: 8, titulo: "PODE CONFIAR", itens: ["Aguenta peso", "Fácil de guardar"] }] })!;
    const m = juntarAnuncio(r, a, so);
    expect(Object.keys(m)).toEqual(["roteiros"]);
    expect(Object.keys(m.roteiros as object)).toEqual(["3", "8"]);
  });
});
