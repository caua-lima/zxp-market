import { describe, expect, it } from "vitest";
import { conferirAnuncio, passosDe } from "./conferencia";
import { pedidoDoAnuncio } from "./ia";
import { juntarAnuncio } from "./juntar";
import { entradaDoAnuncio } from "./pedidos";
import { aplicarMudancas, lerRascunho, resumir } from "./rascunho";
import { anotarFoto, lerNotas, lerRefaz, pedidoDaAvaliacao, type FotoNoAr } from "./refazer";
import { avaliarAsFotos } from "./tarefas";

const foto = (n: number, lado = 1200): FotoNoAr => ({ id: `fotonoar${n}`, ml: `ML${n}00`, largura: lado, altura: lado });
const estado = { titulo: "Coador De Café", descricao: "Texto antigo", atributos: [{ id: "MODEL", nome: "Modelo", valor: "coador" }], fotos: ["ML100", "ML200"] };
const refaz = { mlb: "MLB9", link: "https://x/y", vendeu: true, trazidoEm: 1, original: estado, noAr: estado, fotos: [foto(1), foto(2)] };
const base = lerRascunho("anuncio000001", { produto: { nome: "Coador De Café" }, titulo: "Coador De Café", refaz, avaliacao: [{ foto: "fotonoar1", n: 1, boa: true }, { foto: "fotonoar2", n: 5, boa: false }] });

describe("nota das fotos", () => {
  it("espaço em branco e foto pequena reprovam, mesmo que a IA goste", () => {
    const notas = lerNotas({ fotos: [{ foto: 1, posicao: 5, boa: true, texto: ["FICHA", "Boca: __ cm"], porque: "Boa" }, { foto: 2, posicao: 1, boa: true, texto: [], porque: "Nítida" }, { foto: 3, posicao: 2, boa: true, texto: ["ABRA"], porque: "Clara" }, { foto: 9, posicao: 1, boa: true, texto: [] }] }, [foto(1), foto(2, 300), foto(3)])!;
    expect(notas.map((n) => [n.foto, n.n, n.boa])).toEqual([["fotonoar1", 5, false], ["fotonoar2", 1, false], ["fotonoar3", 2, true]]);
    expect(notas[0].porque).toContain("Boca: __ cm");
    expect(lerNotas({}, [foto(1)])).toBeNull();
  });
  it("vai de quatro em quatro, e cada resposta volta pra foto certa", async () => {
    const seis = Array.from({ length: 6 }, (_, i) => foto(i + 1)), pedidas: (readonly string[] | number)[] = [];
    const r = lerRascunho("anuncio000001", { refaz: { ...refaz, fotos: seis } });
    const m = await avaliarAsFotos({ perguntar: async ({ fotos }) => { pedidas.push(fotos); return { json: { fotos: (fotos as string[]).map((_, i) => ({ foto: i + 1, posicao: i + 1, boa: true, porque: "", texto: [] })) } }; } }, r);
    expect(pedidas.map((p) => (p as string[]).length)).toEqual([4, 2]);
    expect((m as { avaliacao: { foto: string; n: number }[] }).avaliacao.at(-1)).toMatchObject({ foto: "fotonoar6", n: 2 });
    expect(pedidoDaAvaliacao({ nome: "Coador", quantas: 4 })).toContain("8. Mais dúvidas");
  });
});

describe("rascunho de refazer", () => {
  it("a foto boa ocupa o lugar dela; a ruim fica à mão e não vai sozinha", () => {
    expect(base.imagens[1]).toMatchObject({ escolhida: "fotonoar1", versoes: [{ origem: "no_ar" }] });
    expect([base.imagens[5].escolhida, base.imagens[5].versoes.length]).toEqual(["", 1]);
    expect(resumir(base)).toMatchObject({ imagensProntas: 1, refaz: { mlb: "MLB9", aplicadoEm: 0 } });
  });
  it("a pessoa troca a nota ou usa assim mesmo, e a tela muda na hora igual ao servidor", () => {
    const m = { avaliacao: anotarFoto(base.avaliacao, "fotonoar2", { n: 4, boa: true }) }, r = aplicarMudancas(base, m, { preco: false });
    expect([r.imagens[4].escolhida, r.imagens[5].versoes]).toEqual(["fotonoar2", []]);
    // Usar uma que já está no ar é marcar como boa. Mexer noutro campo não desfaz a escolha.
    expect(aplicarMudancas(base, { escolhidas: { 5: "fotonoar2" } }, { preco: false }).imagens[5].escolhida).toBe("");
    const usada = aplicarMudancas(base, { escolhidas: { 5: "fotonoar2" }, avaliacao: anotarFoto(base.avaliacao, "fotonoar2", { boa: true }) }, { preco: false });
    expect([usada, aplicarMudancas(usada, { titulo: "Outro" }, { preco: false })].map((x) => x.imagens[5].escolhida)).toEqual(["fotonoar2", "fotonoar2"]);
    expect(anotarFoto(r.avaliacao, "fotonoar2", { n: 0 }).at(-1)).toMatchObject({ n: 0, boa: false });
  });
  it("a tela não consegue escrever o que é do servidor", () => {
    expect(aplicarMudancas(base, { refaz: { mlb: "MLB1" } }, { preco: true }).refaz!.mlb).toBe("MLB9");
    expect(lerRefaz({ mlb: "outro" })).toBeNull();
  });
  it("não cobra preço, canal nem o que continua como está", () => {
    const c = conferirAnuncio(base, null);
    expect([c.passos.preco, c.passos.publicar, c.passos.textos]).toEqual([[], [], []]);
    expect(passosDe(base).map((p) => p.nome)).toEqual(["Produto", "Ficha", "Textos", "Imagens", "Comparar"]);
  });
  it("o pedido leva o texto de hoje, e o título de quem já vendeu fica", () => {
    const p = pedidoDoAnuncio(entradaDoAnuncio(base));
    expect(p).toContain("Texto antigo");
    expect(p).toContain("não deixa trocar o título");
    const a = { estrategia: null, titulos: ["Outro"], palavras: [], descricao: null, imagens: {} };
    expect(juntarAnuncio(base, a)).not.toHaveProperty("titulo");
    expect(juntarAnuncio({ ...base, refaz: { ...base.refaz!, vendeu: false } }, a)).toMatchObject({ titulo: "Outro" });
  });
});
