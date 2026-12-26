import { describe, expect, it } from "vitest";
import { acharDados, aindaVale, ehPaginaDeBusca, ehPalpite, ehParecido, fichaDoNome, juntarPesquisa, lerDadosDaDescricao, linhasComoFicha, mesmoTipo, origemEmPalavras, REGRA_DA_BUSCA, semDados, type DadoAchado, type FonteDeDados } from "./achar-dados";
import { perguntasDasLacunas } from "./dados-que-faltam";
import { lacunasDaDescricao } from "./descricao";

const pede = (...linhas: string[]) => perguntasDasLacunas(lacunasDaDescricao(linhas.join("\n")));
const fonte = (origem: FonteDeDados["origem"], atributos: Record<string, string>, nome: string = origem, link?: string): FonteDeDados => ({ origem, nome, ...(link ? { link } : {}), atributos: Object.entries(atributos).map(([n, valor]) => ({ nome: n, valor })) });
const valores = (p: ReturnType<typeof pede>, ...f: FonteDeDados[]) => acharDados(p, f).map((d) => d?.valor ?? null);

describe("o campo certo da ficha", () => {
  it("acha o mesmo dado com outro nome, e escreve do jeito brasileiro", () => {
    const p = pede("- Diâmetro da boca: [CONFIRMAR: medida]", "- Diâmetro da base: [CONFIRMAR: medida]", "- Altura: [CONFIRMAR: medida]", "- Capacidade: [CONFIRMAR: ml/xícaras]", "- Peso: [CONFIRMAR: peso]");
    expect(valores(p, fonte("ficha", { Diâmetro: "12.5 cm", Altura: "9 cm", "Capacidade em volume": "1 L", "Peso do produto": "1250 g" }))).toEqual(["12,5 cm", null, "9 cm", "1 L", "1,25 kg"]);
  });
  it("espessura pedida em micras vem em micras", () => {
    const p = pede("- Espessura: [CONFIRMAR: espessura em micras]", "- Material: [CONFIRMAR: material]");
    expect(valores(p, fonte("ficha", { Espessura: "0.12 mm", Material: "Nylon e polietileno" }))).toEqual(["120 micras", "Nylon e polietileno"]);
    expect(valores(p, fonte("ficha", { Micragem: "120 µm" }))).toEqual(["120 micras", null]);
  });
  it("não troca um dado por outro parecido, nem aceita \"não se aplica\"", () => {
    const p = pede("- Abertura do gancho: até [CONFIRMAR: espessura máxima do encaixe]", "- Peso: [CONFIRMAR: peso do produto]");
    expect(valores(p, fonte("ficha", { Espessura: "2 mm", "Capacidade de peso": "5 kg", "Peso da embalagem": "900 g" }))).toEqual([null, null]);
    expect(valores(p, fonte("ficha", { "Abertura máxima do gancho": "4 cm", Peso: "0 g" }))).toEqual(["4 cm", null]);
    expect(valores(pede("- Material: [CONFIRMAR: material]"), fonte("ficha", { Material: "Não se aplica" }))).toEqual([null]);
  });
});

describe("medidas e numeração em mais de um campo", () => {
  it("junta os lados que a linha pede, na mesma unidade", () => {
    const p = pede("- Dimensões abertas: aprox. [CONFIRMAR: largura x profundidade]");
    expect(valores(p, fonte("ficha", { "Largura aberto": "730 mm", "Comprimento aberto": "49 cm", "Altura aberto": "12 cm" }))).toEqual(["73 x 49 cm"]);
    expect(valores(p, fonte("ficha", { Largura: "73 cm" }))).toEqual([null]);
    expect(valores(p, fonte("loja", { "Dimensões abertas": "73 x 49 cm" }))).toEqual(["73 x 49 cm"]);
    // Três medidas onde a linha pede duas: não dá pra saber quais são.
    expect(valores(p, fonte("loja", { Dimensões: "73 x 49 x 12 cm" }))).toEqual([null]);
  });
  it("sem dizer quais, diz os lados", () => {
    expect(valores(pede("- Dimensões: [CONFIRMAR: medidas aprox.]"), fonte("ficha", { Comprimento: "220 mm", Largura: "90 mm" }))).toEqual(["22 x 9 cm (C x L)"]);
  });
  it("numeração é número: \"Único\" não diz que pé serve", () => {
    const p = pede("- Tamanho: [CONFIRMAR: numeração atendida]");
    expect(valores(p, fonte("ficha", { Tamanho: "Único" }))).toEqual([null]);
    expect(valores(p, fonte("ficha", { Tamanho: "Único", "Indicação aproximada": "33 ao 39" }))).toEqual(["33 ao 39"]);
    expect(valores(p, fonte("ficha", { Tamanho: "35-42" }))).toEqual(["35 ao 42"]);
    expect(valores(p, fonte("ficha", { Tamanho: "20 a 25 cm" }))).toEqual([null]);
  });
  it("menor e maior número do calçado viram uma resposta", () => {
    const p = pede("- Tamanho: [CONFIRMAR: numeração atendida]");
    expect(valores(p, fonte("ficha", { "Tamanho mínimo de calçado": "34", "Tamanho máximo de calçado": "40" }))).toEqual(["34 ao 40"]);
    const tamanho = pede("- Tamanho: [CONFIRMAR: tamanho]");
    expect(valores(tamanho, fonte("ficha", { "Tamanho da calcanheira": "Único" }))).toEqual(["Único"]);
    expect(valores(tamanho, fonte("ficha", { "Tamanho das bolhas": "10 mm" }))).toEqual([null]);
  });
});

describe("de onde veio", () => {
  const p = pede("- Peso: [CONFIRMAR: peso]");
  it("o próprio produto vem antes; o de outra loja entra como aproximado, pelo que mais se repete", () => {
    const parecidos = [fonte("parecidos", { Peso: "300 g" }, "Um"), fonte("parecidos", { Peso: "0.25 kg" }, "Dois", "https://ml/2"), fonte("parecidos", { Peso: "250 g" }, "Três"), fonte("parecidos", { Peso: "250 g" }, "Quatro", "https://ml/4")];
    expect(acharDados(p, [...parecidos, fonte("loja", { Peso: "260 g" }, "Anúncio irmão", "https://ml/9")])).toEqual([{ valor: "260 g", origem: "loja", aproximado: false, fonte: "Anúncio irmão", link: "https://ml/9" }]);
    expect(acharDados(p, parecidos)[0]).toMatchObject({ valor: "250 g", origem: "parecidos", aproximado: true, fonte: "3 de 4 produtos parecidos" });
    expect(acharDados(p, parecidos.slice(1))[0]).toMatchObject({ valor: "250 g", fonte: "3 produtos parecidos" });
    expect(acharDados(p, parecidos.slice(0, 1))[0]).toMatchObject({ valor: "300 g", fonte: "Um" });
  });
  it("cada parecido dizendo uma coisa: nenhum serve", () => {
    expect(acharDados(p, [fonte("parecidos", { Peso: "1 g" }), fonte("parecidos", { Peso: "100 g" }), fonte("parecidos", { Peso: "320 g" })])).toEqual([null]);
  });
  it("dois concordam e a maioria não: também não serve", () => {
    const pesos = (...l: string[]) => acharDados(p, l.map((Peso) => fonte("parecidos", { Peso })))[0]?.fonte;
    expect([pesos("300 g", "300 g", "150 g", "200 g", "450 g"), pesos("300 g", "300 g", "150 g", "200 g"), pesos("300 g", "300 g", "150 g")]).toEqual([undefined, undefined, "2 de 3 produtos parecidos"]);
  });
  it("marca, cor, garantia e glúten de outro produto não servem: só do próprio", () => {
    const tudo = { Marca: "Lar & Cia", Cor: "Azul", Garantia: "12 meses", "Contém glúten": "Não contém glúten" }, q = pede(Object.keys(tudo).map((c) => `- ${c}: [CONFIRMAR: ${c.toLowerCase()}]`).join("\n"));
    expect([valores(q, ...Array.from({ length: 3 }, () => fonte("parecidos", tudo))), valores(q, fonte("ficha", tudo))]).toEqual([[null, null, null, null], Object.values(tudo)]);
  });
  it("o que está no parêntese só explica, e o mesmo material dito de outro jeito é o mesmo", () => {
    const b = pede("- Material: [CONFIRMAR: material]\n- Espessura: [CONFIRMAR: espessura em micras]"), saco = (a: Record<string, string>, nome: string) => fonte("parecidos", a, nome);
    expect(acharDados(b, [saco({ Material: "Nylon Poli (plástico resistente)", Espessura: "12 micras (0,12 mm)" }, "Saco A Vácuo"), saco({ Material: "nylon e polietileno", Espessura: "120 micras" }, "Saco A Vácuo Liso")]).map((d) => [d?.valor, d?.fonte])).toEqual([["Nylon e polietileno", "2 produtos parecidos"], ["120 micras", "2 produtos parecidos"]]);
    expect(["Inox", "Aço inox (304)", "Aço inox 304", "Metal, plástico"].map((Material) => valores(pede("- Material: [CONFIRMAR: material]"), fonte("ficha", { Material }))[0])).toEqual(["Aço inoxidável", "Aço inoxidável", "Aço inox 304", "Metal, plástico"]);
  });
  it("o mesmo produto em outro tamanho responde material e espessura, e só isso", () => {
    const b = pede("- Material: [CONFIRMAR: material]\n- Espessura: [CONFIRMAR: espessura em micras]\n- Peso: [CONFIRMAR: peso]");
    const outra: FonteDeDados = { ...fonte("parecidos", { Material: "Nylon e polietileno", Espessura: "0.12 mm", Peso: "400 g" }, "Bobina 30 cm"), outroTamanho: true };
    expect(valores(b, outra)).toEqual(["Nylon e polietileno", "120 micras", null]);
    // Do mesmo tamanho vem antes, mesmo sozinho.
    expect(valores(b, outra, { ...outra, nome: "Bobina 40 cm" }, fonte("parecidos", { Espessura: "150 micras" }))[1]).toBe("150 micras");
  });
  it("o produto não pesa mais que o pacote dele, nem o mesmo que um kit", () => {
    const pacote = fonte("pacote", { Peso: "0.06 kg" }, "Pacote");
    for (const Peso of ["200 g", "0.5 g"]) expect(acharDados(p, [pacote, fonte("parecidos", { Peso })])[0]).toMatchObject({ valor: "60 g com a embalagem", origem: "pacote" });
    expect(acharDados(p, [pacote, fonte("parecidos", { Peso: "200 g" }), fonte("parecidos", { Peso: "50 g" }, "Um igual")])[0]).toMatchObject({ valor: "50 g", fonte: "Um igual" });
    expect(acharDados(p, [fonte("parecidos", { Peso: "80 g", "Formato de venda": "Pack" }), fonte("parecidos", { Peso: "90 g" }, "2 Pares Meia")])).toEqual([null]);
  });
  it("sem nada melhor, usa o peso do pacote e diz que é com a embalagem", () => {
    expect(acharDados(p, [fonte("pacote", { Peso: "350 g" }, "Pacote")])[0]).toEqual({ valor: "350 g com a embalagem", origem: "pacote", aproximado: true, fonte: "Pacote" });
    expect(acharDados(pede("- Altura: [CONFIRMAR: medida]"), [fonte("pacote", { Peso: "350 g" })])).toEqual([null]);
  });
});

describe("o nome também é ficha", () => {
  it("lê o material e a espessura escritos no nome", () => {
    expect(fichaDoNome("Embalagem Lisa P/ Vácuo 22x25 Cm 0,12mm 1000 Un Nylon Poli")).toEqual([{ nome: "Material", valor: "Nylon e polietileno" }, { nome: "Espessura", valor: "0,12mm" }]);
    expect(fichaDoNome("Coador De Café Inox 104")).toEqual([{ nome: "Material", valor: "Aço inoxidável" }]);
    expect(fichaDoNome("Suporte Para Papel Toalha Inox")).toEqual([{ nome: "Material", valor: "Aço inoxidável" }]);
    // Não é do que ele é feito, ou não dá pra saber qual parte é de quê.
    expect([fichaDoNome("Esponja Para Panela De Inox"), fichaDoNome("Mesa De Madeira E Vidro"), fichaDoNome("Mangueira 10mm")]).toEqual([[], [], []]);
  });
  it("a bobina lisa aprende com os sacos lisos, e não com a gofrada", () => {
    const NOSSA = "Bobina Embalagem A Vácuo Lisa 25cm X 5m Seladora De Câmara", p = pede("- Material: [CONFIRMAR: material]\n- Espessura: [CONFIRMAR: espessura em micras]");
    const nomes = ["Saco Embalagem A Vácuo Nylon Poli 20x30 100 Un Lisa Seladora", "Embalagem a Vácuo Lisa 25x30cm 500 Unidades Nylon Poli", "Embalagem Lisa P/ Vácuo 22x25 Cm 0,12mm 1000 Un"];
    expect(nomes.map((n) => mesmoTipo(NOSSA, n))).toEqual([true, true, true]);
    expect(["Bobina De Embalagem A Vácuo Gofrada 25cm X 5m Seladora", "Bobina De Saco Embalagem Seladora A Vácuo Ranhuras 15cm X 5m"].map((n) => mesmoTipo(NOSSA, n))).toEqual([false, false]);
    expect(mesmoTipo(NOSSA, "Bobina Embalagem A Vácuo Lisa Sem Ranhuras 30cm")).toBe(true);
    expect(acharDados(p, nomes.map((n) => ({ ...fonte("parecidos", {}, n), outroTamanho: true })))).toEqual([
      expect.objectContaining({ valor: "Nylon e polietileno", fonte: "2 produtos parecidos", aproximado: true }), expect.objectContaining({ valor: "120 micras", fonte: nomes[2], aproximado: true })]);
  });
});

describe("micras", () => {
  const p = pede("- Espessura: [CONFIRMAR: espessura em micras]");
  it("converte, e não aceita espessura que plástico nenhum tem", () => {
    expect(["0.016 cm", "160 µm", "0,16 mm"].map((Espessura) => valores(p, fonte("ficha", { Espessura }))[0])).toEqual(["160 micras", "160 micras", "160 micras"]);
    expect(valores(p, fonte("ficha", { Micragem: "160" }))).toEqual(["160 micras"]);
    // "12 micras" de embalagem a vácuo é 0,12 mm. O filme esticável de 17 é de 17 mesmo.
    expect(valores(p, fonte("ficha", { Espessura: "12 micras" }, "Embalagem A Vácuo Lisa"))).toEqual(["120 micras"]);
    expect(valores(p, fonte("ficha", { Espessura: "17 micras" }, "Filme Stretch Transparente"))).toEqual(["17 micras"]);
    expect(["16 cm", "160", "Resistente", "2 micras"].map((Espessura) => valores(p, fonte("ficha", { Espessura }))[0])).toEqual([null, null, null, null]);
  });
});

describe("ehParecido", () => {
  const COADOR = "Coador De Café Inox 104 Extra Grande Reutilizável Sem Papel";
  it("o número do nome manda", () => {
    expect(ehParecido(COADOR, "Filtro Coador de Café Inox 104 Reutilizável")).toBe(true);
    expect(ehParecido(COADOR, "Filtro Coador de Café Inox 103 Reutilizável")).toBe(false);
    expect(ehParecido("Bobina Embalagem A Vácuo Lisa 25cm X 5m", "Bobina Vácuo Lisa 25 cm x 5 metros")).toBe(true);
    expect(ehParecido("Bobina Embalagem A Vácuo Lisa 25cm X 5m", "Bobina Vácuo Lisa 30cm x 5m")).toBe(false);
  });
  it("nome curto, como o de quem está cadastrando, tem que estar inteiro no outro", () => {
    expect([ehParecido("Garrafa Térmica 500ml", "Garrafa Térmica Inox 500ml"), ehParecido("Garrafa Térmica 500ml", "Garrafa Squeeze Plástico 500ml"), ehParecido("Garrafa 500ml", "Garrafa Térmica 500ml")]).toEqual([true, false, false]);
  });
  it("produto de outro tipo não é parecido", () => {
    expect(ehParecido("Varal De Janela Portátil Alumínio 5 Varetas", "Cortina De Janela Blackout 5 Peças")).toBe(false);
    expect(ehParecido("Varal De Janela Portátil Alumínio 5 Varetas", "Varal Portátil De Janela 5 Varetas Dobrável")).toBe(true);
  });
});

describe("linhasComoFicha", () => {
  it("lê as linhas \"Rótulo: valor\" e ignora pergunta, buraco e link", () => {
    expect(linhasComoFicha("Um varal ótimo.\n- Peso: 900 g;\n• Material: Alumínio.\nP: Pesa quanto?\nR: 900 g\n- Altura: [CONFIRMAR: medida]\n- Site: https://x.com")).toEqual([{ nome: "Peso", valor: "900 g" }, { nome: "Material", valor: "Alumínio" }]);
  });
});

describe("o que fica guardado", () => {
  const dado = (origem: DadoAchado["origem"], aproximado = false, valor = "1 kg"): DadoAchado => ({ valor, origem, aproximado, fonte: "2 produtos parecidos" });
  it("volta igual, e o que não serve é jogado fora", () => {
    const d = { em: 5, por: "dono@x.com", dados: [dado("ficha"), null], fontes: [fonte("ficha", { Peso: "1 kg" }, "Anúncio", "https://ml/1")], vistos: ["Um", "Dois"], pesquisado: 0, regra: REGRA_DA_BUSCA };
    expect(lerDadosDaDescricao(JSON.parse(JSON.stringify(d)), 2)).toEqual(d);
    // O texto mudou de tamanho: as respostas não seriam mais das mesmas perguntas.
    expect(lerDadosDaDescricao(d, 3)).toBeNull();
    expect(lerDadosDaDescricao({ em: 5, dados: [{ valor: "x", origem: "chute" }, { ...dado("internet"), link: "javascript:alert(1)" }] }, 2)?.dados).toEqual([null, dado("internet")]);
  });
  it("dado cuja fonte é o resultado de uma busca não vale", () => {
    const busca = ["https://lista.mercadolivre.com.br/coador-de-cafe", "https://www.google.com/search?q=coador", "https://www.amazon.com.br/s?k=coador", "https://www.loja.com.br/busca/coador+inox/", "https://loja.com.br/pt/search?q=x"];
    const produto = ["https://produto.mercadolivre.com.br/MLB-1-coador-_JM", "https://www.loja.com.br/produto/buscador-de-metais-1", "https://www.loja.com.br/coador/p?q=1", "https://www.loja.com.br/sacola-termica"];
    expect([busca.map(ehPaginaDeBusca), produto.map(ehPaginaDeBusca)]).toEqual([busca.map(() => true), produto.map(() => false)]);
    // O que já estava guardado também cai.
    expect(lerDadosDaDescricao({ em: 5, dados: [{ ...dado("internet", true), link: busca[0] }, { ...dado("internet", true), link: produto[0] }] }, 2)?.dados.map(Boolean)).toEqual([false, true]);
  });
  it("regra antiga ou dado faltando há dias procura de novo; o que veio da internet fica", () => {
    const d = { ...semDados(2, "dono@x.com", 1_000), dados: [dado("ficha"), null] }, dias = (n: number) => 1_000 + n * 24 * 3600_000;
    expect([aindaVale(d, dias(1)), aindaVale(d, dias(4)), aindaVale({ ...d, dados: [dado("ficha"), dado("loja")] }, dias(400))]).toEqual([true, false, true]);
    expect([aindaVale({ ...d, regra: 1 }, dias(0)), aindaVale({ ...d, regra: 1, pesquisado: 5 }, dias(90))]).toEqual([false, true]);
    // Guardado antes de existir regra.
    expect(lerDadosDaDescricao({ em: 5, dados: [null] }, 1)?.regra).toBe(1);
  });
  it("a pesquisa completa o vazio e melhora o aproximado, sem trocar o que é do produto", () => {
    const novo = dado("internet", true, "80 g"), exato = dado("internet", false, "82 g");
    expect(juntarPesquisa([dado("ficha"), null, dado("pacote", true), dado("parecidos", true), dado("parecidos", true)], [novo, novo, novo, novo, exato]).map((d) => d?.origem + " " + d?.valor)).toEqual(["ficha 1 kg", "internet 80 g", "internet 80 g", "parecidos 1 kg", "internet 82 g"]);
    expect(juntarPesquisa([null, dado("pacote", true)], [null, null]).map((d) => d?.origem ?? null)).toEqual([null, "pacote"]);
    // Um parecido sozinho é palpite: a pesquisa troca, mesmo sendo aproximada também.
    expect(juntarPesquisa([{ ...dado("parecidos", true), fonte: "Varal X" }], [novo])[0]?.valor).toBe("80 g");
  });
  it("diz de onde veio cada um", () => {
    expect([dado("parecidos", true), { ...dado("parecidos", true), fonte: "Varal X" }, { ...dado("internet", true), fonte: "loja.com.br" }, { ...dado("internet"), fonte: "produto.mercadolivre.com.br" }].map(origemEmPalavras)).toEqual(["Igual em 2 produtos parecidos no Mercado Livre", "De um produto parecido: Varal X", "De um produto parecido, em loja.com.br", "Do mesmo produto, no Mercado Livre"]);
    const maioria = { ...dado("parecidos", true), fonte: "2 de 3 produtos parecidos" };
    expect([origemEmPalavras(maioria), ehPalpite(maioria)]).toEqual(["Igual em 2 de 3 produtos parecidos no Mercado Livre", false]);
  });
});
