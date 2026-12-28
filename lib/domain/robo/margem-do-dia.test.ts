import { describe, expect, it } from "vitest";
import { explicarMargem, fichasDaMargem, quemNoDia, seguintesDaMargem, textoDaMargem, tituloDoEfeito, type LadoDaMargem, type LinhaDaMargem } from "./margem-do-dia";

/** Números inventados. `l` fecha a conta: lucro = venda − custo − envio − imposto − taxa − ads. */
const l = (nome: string, retorno: number, x: Partial<LinhaDaMargem> = {}): LinhaDaMargem => {
  const b = { custo: retorno * 0.5, envio: retorno * 0.1, imposto: retorno * 0.04, taxa: retorno * 0.14, ads: retorno * 0.05, qty: retorno / 20, ...x };
  return { nome, retorno, ...b, lucro: retorno - b.custo - b.envio - b.imposto - b.taxa - b.ads };
};
const lado = (linhas: LinhaDaMargem[], pedidos = 40, semFrete = 0): LadoDaMargem => ({ linhas, pedidos, semFrete });
const semana = lado([l("Caneca", 5000), l("Prato", 3000), l("Copo", 2000, { custo: 600 })], 400);
const diaDe = (linhas: LinhaDaMargem[], n = 40) => explicarMargem("2026-03-20", true, lado(linhas, n), semana);
const somaDos = (m: ReturnType<typeof diaDe>) => m.produtos.reduce((s, p) => s + p.pontos, 0);

describe("o efeito dos produtos soma a diferença da margem", () => {
  it("com produto que sumiu, produto novo e Ads sem venda", () => {
    const m = diaDe([l("Caneca", 600, { ads: 90 }), l("Prato", 200), l("Pires", 100), l("Bule", 0, { custo: 0, ads: 12, qty: 0 })]);
    expect(somaDos(m)).toBeCloseTo(m.margem! - m.antes!, 8);
    expect(m.produtos.find((p) => p.nome === "Bule")).toMatchObject({ causa: "so_ads", porque: "Gastou R$ 12,00 de Ads e não vendeu." });
    expect(m.produtos.find((p) => p.nome === "Copo")).toMatchObject({ causa: "vendeu_menos" });
    expect(m.produtos.find((p) => p.nome === "Pires")).toMatchObject({ causa: "novo" });
  });
  it("vários anúncios do mesmo produto viram um", () => {
    const m = diaDe([l("Caneca", 300), l("Caneca", 200), l("Prato", 300), l("Copo", 200, { custo: 60 })]);
    expect(m.produtos.filter((p) => p.nome === "Caneca")).toHaveLength(1);
    expect(m.diferenca).toBe(0);
    expect(m.baixaram).toEqual([]);
  });
});

describe("a causa dentro do produto", () => {
  const com = (caneca: LinhaDaMargem) => diaDe([caneca, l("Prato", 300), l("Copo", 200, { custo: 60 })]).produtos.find((p) => p.nome === "Caneca")!;
  it("Ads", () => {
    const p = com(l("Caneca", 500, { ads: 75 }));
    expect(p.causa).toBe("ads");
    expect(p.porque).toBe("O Ads levou 15,0% da venda dele, contra 5,0% na semana. A margem dele foi de 17,0% para 7,0%.");
    expect(tituloDoEfeito(p)).toBe("Tirou 5,0 pontos da margem do dia");
  });
  it("vendeu mais barato, com o mesmo custo por unidade", () => {
    // 25 unidades a R$ 16 em vez de R$ 20, custo de R$ 10 cada.
    const p = com(l("Caneca", 400, { custo: 250, qty: 25 }));
    expect(p.causa).toBe("preco");
    expect(p.porque).toContain("Vendeu a R$ 16,00 em média, contra R$ 20,00 na semana.");
  });
  it("custo por unidade maior", () => {
    expect(com(l("Caneca", 500, { custo: 325 }))).toMatchObject({ causa: "custo" });
  });
  it("envio e taxa", () => {
    expect(com(l("Caneca", 500, { envio: 100 }))).toMatchObject({ causa: "envio" });
    const taxa = diaDe([l("Caneca", 500, { taxa: 120 })]);
    expect(com(l("Caneca", 500, { taxa: 120 }))).toMatchObject({ causa: "taxa" });
    expect(fichasDaMargem(taxa)[0]).toMatchObject({ grupo: "mexer", avisos: ["Pode ser o fim de uma promoção em que o Mercado Livre pagava parte. Veja se tem outra que deixa pelo menos 10%."] });
    expect(seguintesDaMargem(taxa)).toContain("Qual promoção vale para Caneca?");
  });
  it("a margem dele não mudou, mas vendeu demais o que deixa pouco", () => {
    const m = diaDe([l("Caneca", 100), l("Prato", 900), l("Copo", 0, { custo: 0, envio: 0, imposto: 0, taxa: 0, ads: 0, qty: 0 })]);
    expect(m.produtos.find((p) => p.nome === "Copo")).toMatchObject({ causa: "vendeu_menos" });
    expect(m.produtos.find((p) => p.nome === "Copo")!.pontos).toBeLessThan(0);
  });
});

describe("a resposta em palavras", () => {
  it("caiu", () => {
    const t = textoDaMargem(diaDe([l("Caneca", 500, { ads: 75 }), l("Prato", 300), l("Copo", 200, { custo: 60 })]), 10);
    expect(t).toBe("Caiu 5,0 pontos. A margem de hoje, até agora, está em 16,0%, contra 21,0% nos 7 dias antes. São R$ 160,00 de lucro em R$ 1.000,00 de venda, com 40 pedidos. Está acima da meta de 10%. O Ads levou 10,0% da venda, contra 5,0% na semana.");
  });
  it("não caiu: diz logo no começo", () => {
    expect(textoDaMargem(diaDe([l("Copo", 1000, { custo: 300 })]), 10)).toMatch(/^Não caiu: subiu/);
  });
  it("prejuízo sem sinal trocado", () => {
    expect(textoDaMargem(diaDe([l("Caneca", 100, { ads: 40 })]), 10)).toContain("São R$ 18,00 de prejuízo em R$ 100,00 de venda, com 40 pedidos. A meta é 10%.");
  });
  it("poucos pedidos e frete faltando avisam", () => {
    const t = textoDaMargem(explicarMargem("2026-03-19", false, lado([l("Caneca", 100)], 4, 1), semana), 10);
    expect(t).toContain("A margem de 19/03 foi de");
    expect(t).toContain("com 4 pedidos. Está acima da meta de 10%. Com tão poucos pedidos");
    expect(t).toContain("Falta o frete de 1 pedido,");
  });
  it("sem venda", () => {
    expect(textoDaMargem(explicarMargem("2026-03-20", true, lado([], 0), semana), 10)).toBe("Ainda não teve venda hoje, então não tem margem para olhar.");
  });
});

describe("as fichas de quem puxou", () => {
  const caiu = diaDe([l("Caneca", 500, { ads: 75 }), l("Prato", 240, { custo: 150, qty: 15 }), l("Copo", 200, { custo: 60 })]);
  it("os que mais tiraram, com a decisão do Ads quando a causa é ele", () => {
    const f = fichasDaMargem(caiu, { noAds: (p) => (p === "Caneca" ? "Subir o ROAS de 10 para 11" : null) });
    expect(f.map((x) => x.nome)).toEqual(["Caneca", "Prato"]);
    expect(f[0]).toMatchObject({ grupo: "mexer", avisos: ["No Ads: Subir o ROAS de 10 para 11"] });
    expect(f[1].avisos[0]).toContain("Confira a promoção dele");
    expect(seguintesDaMargem(caiu)).toEqual(["O que eu faço no Ads hoje?", "Qual promoção vale para Prato?", "E a margem de ontem?"]);
  });
  it("perguntou de um produto: só ele, mesmo que não tenha pesado", () => {
    expect(fichasDaMargem(caiu, { produtos: ["Copo"] }).map((x) => x.nome)).toEqual(["Copo"]);
  });
  it("quando subiu, mostra primeiro quem ajudou", () => {
    const f = fichasDaMargem(diaDe([l("Copo", 900, { custo: 270 }), l("Caneca", 100, { ads: 20 })]));
    expect(f[0]).toMatchObject({ nome: "Copo", grupo: "deixar", avisos: [] });
    expect(f[0].titulo).toMatch(/^Somou .* na margem do dia$/);
  });
});

describe("quem deu prejuízo, lucro e venda no dia", () => {
  // Prato: 100 − 50 − 10 − 4 − 14 − 60 = −38. Copo gastou 5 e não vendeu.
  const m = diaDe([l("Caneca", 500), l("Prato", 100, { ads: 60 }), l("Copo", 0, { custo: 0, envio: 0, imposto: 0, taxa: 0, ads: 5 })]);
  it("prejuízo: todos, com o que perdeu mais na frente, e quem gastou sem vender entra", () => {
    const r = quemNoDia(m, "prejuizo");
    expect(r.produtos).toEqual(["Prato", "Copo"]);
    expect(r.texto).toMatch(/^2 produtos deram prejuízo hoje, até agora, somando R\$\s43,00\. O dia não acabou: quem só gastou Ads ainda pode vender\.$/);
    // Dia fechado não tem esse aviso.
    expect(quemNoDia({ ...m, hoje: false }, "prejuizo").texto).toMatch(/^2 produtos deram prejuízo em 20\/03, somando R\$\s43,00\.$/);
    expect(quemNoDia(diaDe([l("Caneca", 500)]), "prejuizo")).toEqual({ texto: "Nenhum produto deu prejuízo hoje, até agora. A margem do dia está em 17,0%." });
  });
  it("a ficha diz quanto cada um perdeu, mesmo de quem não puxou a margem para baixo", () => {
    // Na semana o Copo gastava muito mais sem vender: hoje ele ajudou a margem, e ainda assim perdeu.
    const d = explicarMargem("2026-03-20", true, lado([l("Caneca", 500), l("Copo", 0, { custo: 0, envio: 0, imposto: 0, taxa: 0, ads: 2 })]), lado([l("Caneca", 5000), l("Copo", 0, { custo: 0, envio: 0, imposto: 0, taxa: 0, ads: 400 })], 400));
    expect(d.produtos.find((p) => p.nome === "Copo")!.pontos).toBeGreaterThan(0);
    const [copo] = fichasDaMargem(d, { produtos: ["Copo"], perdas: true, noAds: () => "Suba o ROAS" });
    expect(copo).toMatchObject({ titulo: expect.stringMatching(/^Perdeu R\$\s2,00$/), avisos: ["No Ads: Suba o ROAS"], grupo: "mexer" });
    // Vendeu e perdeu: a perda já está no título, então não repete.
    const [prato] = fichasDaMargem(m, { produtos: ["Prato"], perdas: true });
    expect(prato.titulo).toMatch(/^Perdeu R\$\s38,00$/);
    expect(prato.porque).toMatch(/^Vendeu 5 un, R\$\s100,00 no total\. O Ads levou/);
    // Na ordem em que a lista veio: quem perdeu mais na frente.
    expect(fichasDaMargem(m, { produtos: ["Copo", "Prato"], perdas: true }).map((f) => f.nome)).toEqual(["Copo", "Prato"]);
    // Perguntou só do produto: continua o peso na margem.
    expect(fichasDaMargem(d, { produtos: ["Copo"] })[0].titulo).toMatch(/^Somou .* na margem do dia$/);
  });
  it("lucro e venda: a lista, sem ficha", () => {
    expect(quemNoDia(m, "lucro")).toEqual({ texto: expect.stringMatching(/^Quem mais deu lucro hoje, até agora:\n\n1\. Caneca: R\$\s85,00, 17,0% de margem$/) });
    expect(quemNoDia(m, "venda").texto).toMatch(/1\. Caneca: R\$\s500,00, 25 un\n2\. Prato: R\$\s100,00, 5 un$/);
  });
});
