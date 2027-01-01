import { describe, expect, it } from "vitest";
import { IMAGENS, type NumeroDaImagem, type RoteiroDaImagem } from "./imagens";
import { distribuir, naOrdemDeChegada, pedidoDaOrdem } from "./ordem-das-imagens";

const roteiros = Object.fromEntries(IMAGENS.map((i) => [i.n, { titulo: i.n === 1 ? "" : `TÍTULO ${i.n}`, subtitulo: "", itens: [], cena: "" }])) as unknown as Record<NumeroDaImagem, RoteiroDaImagem>;
const todos = IMAGENS.map((i) => i.n), f = (name: string, lastModified: number) => ({ name, lastModified });
const nomes = (a: { name: string }[]) => a.map((x) => x.name);

describe("ordem de chegada", () => {
  it("número no nome manda; nome do ChatGPT vai pela hora do arquivo", () => {
    expect(nomes(naOrdemDeChegada([f("10.png", 1), f("2.png", 9), f("imagem (1).png", 5)]))).toEqual(["imagem (1).png", "2.png", "10.png"]);
    const a = "ChatGPT Image 1 de jan. de 2027, 10_02_11.png", b = "ChatGPT Image 1 de jan. de 2027, 10_01_40.png";
    expect(nomes(naOrdemDeChegada([f(a, 200), f(b, 100)]))).toEqual([b, a]);
  });
  it("com número repetido ou faltando, vale a hora", () => expect(nomes(naOrdemDeChegada([f("1.png", 3), f("foto.png", 1)]))).toEqual(["foto.png", "1.png"]));
});

describe("cada imagem no seu lugar", () => {
  const im = (imagem: number, posicao: number, texto: string[] = [`TÍTULO ${posicao}`], problema = "") => ({ imagem, posicao, texto, problema });
  it("segue o que a IA leu, com o defeito que ela viu", () => {
    expect(distribuir(3, { resposta: { imagens: [im(1, 3), im(2, 1, []), im(3, 2, ["TITULO 2"])] }, livres: todos, roteiros })).toEqual([{ n: 3, problema: "" }, { n: 1, problema: "" }, { n: 2, problema: expect.stringContaining("acento") }]);
    expect(distribuir(1, { resposta: { imagens: [im(1, 4, ["TÍTULO 4"], "A tampa mudou de cor.")] }, livres: todos, roteiros })).toEqual([{ n: 4, problema: "A tampa mudou de cor." }]);
    expect(distribuir(1, { resposta: { imagens: [im(1, 1, ["PROMOÇÃO"])] }, livres: todos, roteiros })[0].problema).toMatch(/capa/);
  });
  it("duas no mesmo lugar ou resposta torta: a outra vai pro primeiro livre, com aviso", () => {
    const l = distribuir(3, { resposta: { imagens: [im(1, 2), im(2, 2), im(3, 99)] }, livres: todos, roteiros });
    expect(l.map((x) => x.n)).toEqual([2, 1, 3]);
    expect(l[1].problema).toMatch(/certeza/);
  });
  it("sem IA, enche os vazios primeiro e nunca repete lugar", () => {
    expect(distribuir(2, { livres: [4, 7], roteiros })).toEqual([{ n: 4, problema: "" }, { n: 7, problema: "" }]);
    expect(distribuir(8, { livres: [8], roteiros }).map((x) => x.n)).toEqual([8, 1, 2, 3, 4, 5, 6, 7]);
  });
  it("o pedido leva as posições e o texto de cada uma", () => {
    const p = pedidoDaOrdem({ nome: "Garrafa", quantas: 8, roteiros });
    expect(p).toContain('"TÍTULO 5"');
    expect(p).toContain("Cada imagem fica em uma posição");
  });
});
