import { describe, expect, it } from "vitest";
import { conferirAnuncio } from "./conferencia";
import { aceitarSobra, igualAoOriginal, lerCopia, sobrasDaCopia, trocarSobra } from "./copia";
import { responder } from "./dados";
import { aplicarMudancas, duplicarRascunho, lerRascunho, type Rascunho } from "./rascunho";

const original = lerRascunho("orig00000001", {
  produto: { nome: "Suporte de Parede" }, titulo: "Suporte De Parede Articulado Cozinha",
  dados: [{ nome: "Cor", valor: "Branco", situacao: "confirmado", atributo: "COLOR" }, { nome: "Material", valor: "Aço", situacao: "confirmado" }],
  palavras: ["gancho", "branco", "prateleira"], acompanha: ["1x Suporte branco"],
  descricao: { abertura: "Suporte de Parede Branco – organize a cozinha!", apresentacao: "A estrutura branca combina com tudo. Os parafusos brancos somem na parede.", beneficios: ["Firme – aguenta o dia a dia"], comoUsar: ["Fixe na parede"], perguntas: [{ p: "Tem em outra cor?", r: "Este é o branco." }], fechamento: "Cozinha em ordem!", chamada: "Garanta o seu SUPORTE BRANCO!" },
  imagens: { i2: { roteiro: { titulo: "COZINHA EM ORDEM", subtitulo: "Suporte branco de parede", itens: [], cena: "Suporte de parede branco numa cozinha com azulejo branco e louça branca." } } },
});
const copiar = (cor: string | null): Rascunho => {
  const c = lerRascunho("copia0000001", duplicarRascunho(original));
  return cor === null ? c : { ...c, dados: responder(c.dados, { id: c.dados[0].id, nome: "Cor" }, { valor: cor }) };
};

describe("o que sobrou do anúncio copiado", () => {
  it("só procura depois que alguém respondeu a cor nova", () => {
    expect(copiar(null).copia).toEqual({ de: "Suporte de Parede", titulo: "Suporte De Parede Articulado Cozinha", antes: [{ nome: "Cor", valor: "Branco" }] });
    expect(sobrasDaCopia(copiar(null))).toEqual([]);
    expect(sobrasDaCopia(copiar("Branco"))).toEqual([]);
    expect(sobrasDaCopia(copiar("Branco e Cinza"))).toEqual([]);
    expect(sobrasDaCopia(original)).toEqual([]);
  });

  it("aponta onde a cor antiga ainda está escrita e segura a publicação", () => {
    const [s] = sobrasDaCopia(copiar("Azul"));
    expect(s).toMatchObject({ de: "Branco", para: "Azul", leve: false, onde: ["no campo Modelo", "na descrição", "no que vem na caixa", "na imagem 2"] });
    const c = conferirAnuncio(copiar("Azul"), null);
    expect(c.passos.textos.find((a) => a.codigo === "texto_copia")).toMatchObject({ nivel: "bloqueia", trecho: "Branco" });
  });

  it("troca em todos os textos, no gênero, no número e na caixa certos", () => {
    const r = copiar("Preto"), novo = aplicarMudancas(r, trocarSobra(r, sobrasDaCopia(r)[0]), { preco: false });
    expect(novo.descricao).toMatchObject({
      abertura: "Suporte de Parede Preto – organize a cozinha!", apresentacao: "A estrutura preta combina com tudo. Os parafusos pretos somem na parede.",
      perguntas: [{ p: "Tem em outra cor?", r: "Este é o preto." }], chamada: "Garanta o seu SUPORTE PRETO!",
    });
    expect(novo.palavras).toEqual(["gancho", "preto", "prateleira"]);
    expect(novo.acompanha).toEqual(["1x Suporte preto"]);
    expect(novo.titulo).toBe(original.titulo);
    // Na cena, só o produto muda: o azulejo e a louça continuam brancos.
    expect(novo.imagens[2].roteiro).toMatchObject({ subtitulo: "Suporte preto de parede", cena: "Suporte de parede preto numa cozinha com azulejo branco e louça branca." });
    expect(sobrasDaCopia(novo)).toEqual([]);
  });

  it("na cena, a cor de outra coisa não conta", () => {
    const r = copiar("Azul"), limpo = aplicarMudancas(r, trocarSobra(r, { de: "Branco", para: "Azul" }), { preco: false });
    const comCena = (cena: string) => { const n = structuredClone(limpo); n.imagens[6].roteiro.cena = cena; return sobrasDaCopia(n).flatMap((s) => s.onde); };
    expect(comCena("Parede com prateleira branca e mãos mostrando cada passo.")).toEqual([]);
    expect(comCena("Suporte preso na parede branca.")).toEqual([]);
    expect(comCena("O suporte de parede branco no centro.")).toEqual(["na imagem 6"]);
  });

  it("cor que não muda de final", () => {
    const r = copiar("Azul"), d = aplicarMudancas(r, trocarSobra(r, { de: "Branco", para: "Azul" }), { preco: false }).descricao!;
    expect(d.apresentacao).toBe("A estrutura azul combina com tudo. Os parafusos azuis somem na parede.");
    // De volta pra uma que muda: o gênero vem da palavra de antes.
    const v = { ...r, descricao: d }, volta = aplicarMudancas(v, trocarSobra(v, { de: "Azul", para: "Vermelho" }), { preco: false }).descricao!;
    expect(volta.apresentacao).toBe("A estrutura vermelha combina com tudo. Os parafusos vermelhos somem na parede.");
  });

  it("tamanho com e sem espaço; sabor de duas palavras", () => {
    const base = lerRascunho("orig00000002", { produto: { nome: "Molho" }, dados: [{ nome: "Tamanho", valor: "500ml", situacao: "confirmado" }, { nome: "Sabor", valor: "Menta Limão", situacao: "confirmado" }], palavras: ["menta", "tempero", "limão"], descricao: { abertura: "Molho Menta-Limão 500 ml", apresentacao: "O frescor da menta em 500ml." } });
    const c = lerRascunho("copia0000002", duplicarRascunho(base));
    const r = { ...c, dados: responder(responder(c.dados, { id: c.dados[0].id, nome: "Tamanho" }, { valor: "1L" }), { id: c.dados[1].id, nome: "Sabor" }, { valor: "Maracujá" }) };
    let novo = r;
    for (const s of sobrasDaCopia(r)) novo = aplicarMudancas(novo, trocarSobra(novo, s), { preco: false });
    expect(novo.descricao).toMatchObject({ abertura: "Molho Maracujá 1L", apresentacao: "O frescor da menta em 1L." });
    expect(novo.palavras).toEqual(["maracujá", "tempero"]);
    // A palavra solta não dá pra trocar sozinho: só avisa.
    expect(sobrasDaCopia(novo)).toEqual([{ nome: "Sabor", de: "Menta", para: "", leve: true, onde: ["na descrição"], trecho: "frescor da menta" }]);
    expect(conferirAnuncio(novo, null).passos.textos.find((a) => a.codigo === "texto_copia")?.nivel).toBe("avisa");
  });

  it("\"Está certo\" para de cobrar aquele dado", () => {
    const r = copiar("Azul");
    expect(sobrasDaCopia({ ...r, copia: aceitarSobra(r.copia!, { nome: "Cor" }) })).toEqual([]);
  });

  it("igual ao original em tudo: o ML juntaria os dois", () => {
    expect(igualAoOriginal(copiar(null))).toBe(false);
    expect(igualAoOriginal(copiar("Branco"))).toBe(true);
    expect(igualAoOriginal(copiar("Azul"))).toBe(false);
    expect(igualAoOriginal({ ...copiar("Branco"), titulo: "Outro Título" })).toBe(false);
    expect(igualAoOriginal(original)).toBe(false);
  });

  it("lê só o que tem o formato certo", () => {
    expect(lerCopia(null)).toBeNull();
    expect(lerCopia({ antes: [{ nome: "Cor", valor: "Azul" }] })).toBeNull();
    expect(lerCopia({ de: "X", antes: [{ nome: "Cor" }, "oi", null] })).toEqual({ de: "X", titulo: "", antes: [] });
  });
});
