import { describe, expect, it } from "vitest";
import { IMAGENS, type NumeroDaImagem, type RoteiroDaImagem } from "./imagens";
import { distribuir, naOrdemDeChegada, ordemPeloNome, pedidoDaOrdem } from "./ordem-das-imagens";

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

describe("ordem pelo nome, sem IA", () => {
  it("o número da frente é a posição, mesmo faltando uma", () => {
    const nomes6 = ["01-Capa.png", "02-Uso.png", "06-Passo-a-passo.png"].map((n, i) => f(n, i)), resposta = ordemPeloNome(nomes6);
    expect(distribuir(3, { resposta, livres: todos, roteiros }).lugares).toEqual([{ i: 0, n: 1, problema: "" }, { i: 1, n: 2, problema: "" }, { i: 2, n: 6, problema: "" }]);
    expect(nomes(naOrdemDeChegada([f("10-b.png", 1), f("02-a.png", 2)]))).toEqual(["02-a.png", "10-b.png"]);
  });
  it("repetido, sem número ou número que é outra coisa: não vale", () => {
    for (const n of [["01-a.png", "01-b.png"], ["01-a.png", "foto.png"], ["500-g.png"], ["09-a.png"], ["3.png"]]) expect(ordemPeloNome(n.map((x) => f(x, 1)))).toBeUndefined();
  });
});

describe("cada imagem no seu lugar", () => {
  const im = (imagem: number, posicao: number, texto: string[] = [`TÍTULO ${posicao}`], problema = "") => ({ imagem, posicao, texto, problema });
  const de = (quantas: number, e: Partial<Parameters<typeof distribuir>[1]> = {}) => distribuir(quantas, { livres: todos, roteiros, ...e });
  it("segue o que a IA leu, com o defeito que ela viu", () => {
    expect(de(3, { resposta: { imagens: [im(1, 3), im(2, 1, []), im(3, 2, ["TITULO 2"])] } }).lugares).toEqual([{ i: 0, n: 3, problema: "" }, { i: 1, n: 1, problema: "" }, { i: 2, n: 2, problema: expect.stringContaining("acento") }]);
    expect(de(1, { resposta: { imagens: [im(1, 4, ["TÍTULO 4"], "A tampa mudou de cor.")] } }).lugares[0]).toMatchObject({ n: 4, problema: "A tampa mudou de cor." });
    expect(de(1, { resposta: { imagens: [im(1, 1, ["PROMOÇÃO"])] } }).lugares[0].problema).toMatch(/capa/);
  });
  it("duas versões da mesma: fica a sem defeito e, no empate, a mais nova", () => {
    const nove = [1, 2, 3, 3, 4, 5, 6, 7, 8].map((p, k) => im(k + 1, p, p === 1 ? [] : undefined, k === 2 ? "Uma vareta a mais." : ""));
    const r = de(9, { resposta: { imagens: nove } });
    expect(r).toMatchObject({ repetidas: 1, sobraram: 0 });
    expect(r.lugares.map((l) => l.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.lugares.find((l) => l.n === 3)).toMatchObject({ i: 3, problema: "" });
    expect(de(2, { resposta: { imagens: [im(1, 5), im(2, 5, undefined, "Borrada.")] } }).lugares).toEqual([{ i: 0, n: 5, problema: "" }]);
    expect(de(2, { resposta: { imagens: [im(1, 5), im(2, 5)] } }).lugares[0].i).toBe(1);
  });
  it("duas diferentes no mesmo lugar: fica a que tem o texto, e a outra vai pro primeiro livre com aviso", () => {
    const { lugares, repetidas } = de(3, { resposta: { imagens: [im(1, 2, ["OUTRA COISA"]), im(2, 2), im(3, 99)] } });
    expect(lugares.map((x) => x.n)).toEqual([1, 2, 3]);
    expect(lugares[0].problema).toMatch(/certeza/);
    expect(repetidas).toBe(0);
  });
  it("sem IA, enche os vazios primeiro, nunca repete lugar e diz o que sobrou", () => {
    expect(de(2, { livres: [4, 7] }).lugares.map((l) => l.n)).toEqual([4, 7]);
    expect(de(9, { livres: [8] })).toMatchObject({ sobraram: 1, repetidas: 0 });
    expect(de(8, { livres: [8] }).lugares.map((x) => x.n)).toEqual([8, 1, 2, 3, 4, 5, 6, 7]);
  });
  it("o pedido leva as posições e o texto de cada uma", () => {
    const p = pedidoDaOrdem({ nome: "Garrafa", quantas: 8, roteiros });
    expect(p).toContain('"TÍTULO 5"');
    expect(p).toContain("Cada imagem fica em uma posição");
  });
});
