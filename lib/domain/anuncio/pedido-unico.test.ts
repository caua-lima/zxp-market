import { describe, expect, it } from "vitest";
import { IMAGENS, PROIBIDO, type NumeroDaImagem, type RoteiroDaImagem } from "./imagens";
import { montarPedidoUnico } from "./pedido-unico";

const vazio: RoteiroDaImagem = { titulo: "", subtitulo: "", itens: [], cena: "" };
const roteiros = Object.fromEntries(IMAGENS.map((i) => [i.n, i.n === 1 ? vazio : { ...vazio, titulo: `TÍTULO ${i.n}`, itens: [`Opção ${i.n}`] }])) as Record<NumeroDaImagem, RoteiroDaImagem>;
const e = { produto: { nome: "Garrafa", descricaoVisual: "Cilíndrica, preta.", cores: ["preto"] }, estilo: "limpo" as const, roteiros };
const vezes = (t: string, p: string) => t.split(p).length - 1;

describe("pedido único das imagens", () => {
  const t = montarPedidoUnico(e);
  it("pede as oito, separadas e em ordem, com o texto exato de cada uma", () => {
    expect(t).toContain("Crie oito imagens");
    expect([...t.matchAll(/^IMAGEM (\d):/gm)].map((m) => Number(m[1]))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const n of [2, 3, 4, 5, 6, 7, 8]) expect(vezes(t, `"TÍTULO ${n}"`)).toBe(1);
    expect(t).toMatch(/nem faça colagem/);
    expect(t).toContain('"continue"');
    expect(t).toContain("em um arquivo .zip");
  });
  it("as travas vão uma vez só, e a capa sai sem texto", () => {
    for (const p of PROIBIDO) expect(vezes(t, p)).toBe(1);
    expect(t.split("IMAGEM 1:")[1].split("IMAGEM 2:")[0]).toContain("Texto: nenhum");
  });
  it("só as que faltam", () => {
    const so = montarPedidoUnico({ ...e, quais: [4, 7] });
    expect(so).toContain("Crie duas imagens");
    expect(so).toContain("Pode começar pela imagem 4 e seguir até a 7.");
    expect(so).not.toMatch(/IMAGEM 1:|Na imagem 1/);
    const uma = montarPedidoUnico({ ...e, quais: [3] });
    expect(uma).toContain("Crie uma imagem");
    expect(uma).not.toContain("COMO ENTREGAR");
  });
});
