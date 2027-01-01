import { describe, expect, it } from "vitest";
import { conferirAnuncio, fichaDoCanal, textosFinais, type Passo } from "./conferencia";
import { lerFicha } from "./ficha";
import { aplicarMudancas, lerRascunho, type Rascunho } from "./rascunho";

const ficha = lerFicha([
  { id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" }, { id: "MODEL", name: "Modelo", tags: { required: true }, value_type: "string", value_max_length: 255 },
  { id: "MATERIAL", name: "Material", tags: { required: true }, value_type: "string" }, { id: "HEIGHT", name: "Altura", tags: {}, value_type: "number_unit", allowed_units: [{ name: "cm" }], default_unit: "cm" },
]);
const PALAVRAS = "squeeze cantil copo caneca esporte corrida bike trilha acampamento escritório escola viagem praia piscina gelo suco chá mate chimarrão portátil resistente alça hidratação fitness musculação crossfit natação pedal".split(" ");
const img = (n: number) => `imagem${n}`.padEnd(12, "0");
const versao = (n: number, extra = {}) => ({ [img(n)]: { em: n, origem: "gerada", largura: 1200, altura: 1536, ...extra } });

const completo = lerRascunho("r", {
  produto: { nome: "Garrafa Térmica 500ml", marca: "Marca", descricaoVisual: "Garrafa preta de inox com tampa de rosca" }, fotos: [{ id: img(9), largura: 1200, altura: 1200 }],
  categoria: { id: "MLB1", nome: "Garrafas", limiteTitulo: 60 },
  dados: [{ nome: "Material", atributo: "MATERIAL", valor: "Inox", situacao: "confirmado" }, { nome: "Altura", atributo: "HEIGHT", valor: "24 cm", situacao: "confirmado" }],
  acompanha: ["1x Garrafa"], pacote: { altura: 8, largura: 8, comprimento: 26, peso: 350 },
  titulo: "Garrafa Térmica Inox 500ml Preta Tampa Rosca Academia", titulo2: "Garrafa De Água Inox 500ml Térmica Academia Trabalho", palavras: PALAVRAS,
  descricao: { abertura: "Garrafa Térmica 500ml – água gelada por perto", apresentacao: "Leve sua água pra todo lado.", beneficios: ["Inox – não enferruja fácil"], comoUsar: ["Encha e feche a tampa"], perguntas: [{ p: "É de inox?", r: "Sim!" }], fechamento: "Beba mais água", chamada: "Garanta já a sua." },
  imagens: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`i${n}`, { versoes: versao(n), roteiro: { titulo: "ÁGUA POR PERTO" } }])),
  preco: { venda: 90, desconto: 10, tipo: "gold_special" }, canais: ["full", "agencias"], skus: { full: "GARRAFA", agencias: "GARRAFA-AG" },
});
const mudar = (m: object, base: Rascunho = completo) => aplicarMudancas(base, m, { preco: true });
const codigos = (r: Rascunho, p: Passo) => conferirAnuncio(r, ficha).passos[p].map((a) => a.codigo);

describe("conferirAnuncio", () => {
  it("anúncio completo passa em todos os passos", () => {
    const c = conferirAnuncio(completo, ficha);
    expect(c.passos).toEqual({ produto: [], ficha: [], textos: [], imagens: [], preco: [], publicar: [] });
    expect([c.podeMarcarPronto, c.podePublicar]).toEqual([true, true]);
  });
  it("categoria que a IA escolheu pede conferência, sem travar", () => {
    const daIA = mudar({ categoria: { ...completo.categoria, sugerida: true } });
    expect(codigos(daIA, "ficha")).toEqual(["ficha_conferir_categoria"]);
    expect(conferirAnuncio(daIA, ficha).podePublicar).toBe(true);
    // "É esta" manda a mesma categoria sem a marca, e o aviso some.
    expect(codigos(mudar({ categoria: { ...daIA.categoria, sugerida: undefined } }, daIA), "ficha")).toEqual([]);
  });
  it("rascunho vazio diz o que falta em cada passo", () => {
    const c = conferirAnuncio(lerRascunho("v", {}), null);
    expect(c.podeMarcarPronto).toBe(false);
    expect(c.passos.produto.map((a) => a.codigo)).toEqual(["produto_nome", "produto_foto"]);
    expect(c.passos.ficha[0].codigo).toBe("ficha_categoria");
    expect(c.passos.imagens[0].codigo).toBe("imagem_capa");
    expect(c.passos.publicar[0].codigo).toBe("canal_vazio");
  });
  it("foto que a IA ainda não leu avisa, sem travar", () => {
    const r = mudar({ campos: { descricaoVisual: "" } });
    expect(codigos(r, "produto")).toEqual(["produto_sem_leitura"]);
    expect(conferirAnuncio(r, ficha).podeMarcarPronto).toBe(true);
  });
  it("a equipe marca pronto sem preço nem canal; publicar exige os dois", () => {
    const c = conferirAnuncio({ ...completo, preco: null, precoDefinido: false, canais: [] }, ficha);
    expect([c.podeMarcarPronto, c.podePublicar]).toEqual([true, false]);
  });
});

describe("número inventado", () => {
  it("no texto: bloqueia até alguém confirmar", () => {
    const r = mudar({ descricao: { ...completo.descricao, apresentacao: "Gelada por 12 horas." } });
    expect(codigos(r, "textos")).toEqual(["texto_numero"]);
    expect(codigos(mudar({ numerosOk: ["12 horas"] }, r), "textos")).toEqual([]);
  });
  it("contar os passos não é dado: só vale se a conta bate", () => {
    const com = (titulo: string) => codigos(mudar({ roteiros: { 6: { titulo, itens: ["Encaixe", "Abra", "Pendure"] } } }), "imagens").filter((c) => c === "imagem_numero_6");
    expect(com("PRONTO EM 3 PASSOS")).toEqual([]);
    expect(com("PRONTO EM 5 PASSOS")).toEqual(["imagem_numero_6"]);
  });
  it("na imagem: também, e só na imagem que já existe", () => {
    const r = mudar({ roteiros: { 3: { titulo: "24 HORAS GELADA" }, 4: { titulo: "LEVE 750ML" } } });
    expect(codigos(r, "imagens")).toEqual(["imagem_numero_3", "imagem_numero_4"]);
    expect(codigos(mudar({ roteiros: { 5: { titulo: "24 CM DE ALTURA" } } }), "imagens")).toEqual([]);
  });
});

describe("ficha", () => {
  it("dado obrigatório sem confirmar aparece uma vez só", () => {
    const dados = completo.dados.map((d) => ({ ...d, situacao: "a_confirmar" }));
    expect(codigos(mudar({ dados }), "ficha")).toEqual(["ficha_falta_MATERIAL", "ficha_a_confirmar"]);
    expect(conferirAnuncio(mudar({ dados }), ficha).passos.ficha[1].texto).toContain("Falta 1 resposta: Altura");
  });
});

describe("imagens", () => {
  it("usa a conferência da IA: produto diferente, texto errado e tamanho", () => {
    const c = { textoLido: ["ÁGUA POR PETRO"], produtoIgual: false, diferencas: ["a tampa mudou de cor"], defeitos: [] };
    const r = lerRascunho("r", { imagens: { i1: { versoes: versao(1, { largura: 400 }) }, i2: { roteiro: { titulo: "ÁGUA POR PERTO" }, versoes: versao(2, { conferencia: c }) } } });
    const cod = conferirAnuncio(r, null).passos.imagens.map((a) => a.codigo);
    expect(cod).toEqual(["imagem_faltam", "imagem_pequena_1", "imagem_produto_2", "imagem_texto_2"]);
  });
  it("promessa de saúde escrita na imagem é avisada", () => {
    const r = lerRascunho("r", { imagens: { i1: { versoes: versao(1) }, i2: { roteiro: { titulo: "PREVINE GRIPE" }, versoes: versao(2) }, i3: { roteiro: { titulo: "CURE A SUA CUIA" }, versoes: versao(3) } } });
    expect(conferirAnuncio(r, null).passos.imagens.map((a) => [a.codigo, a.trecho])).toEqual([["imagem_faltam", undefined], ["imagem_saude_2", "PREVINE GRIPE"]]);
  });
  it("imagem na horizontal é avisada: no celular ela encolhe", () => {
    const r = lerRascunho("r", { imagens: { i1: { versoes: versao(1, { largura: 1536, altura: 1024 }) }, i2: { versoes: versao(2, { largura: 1200, altura: 1200 }) } } });
    expect(conferirAnuncio(r, null).passos.imagens.map((a) => a.codigo)).toEqual(["imagem_faltam", "imagem_deitada_1"]);
  });
});

describe("Full e Agências", () => {
  it("título igual nos dois é bloqueado, mesmo em outra ordem", () => {
    expect(codigos(mudar({ titulo2: "Preta Garrafa Térmica Inox Academia 500ml Rosca Tampa" }), "publicar")).toEqual(["titulo2_igual"]);
    expect(codigos(mudar({ titulo2: "" }), "publicar")).toEqual(["titulo2_vazio"]);
    expect(codigos(mudar({ titulo2: "", canais: ["agencias"] }), "publicar")).toEqual([]);
    expect(codigos(mudar({ skus: { full: "A", agencias: "A" } }), "publicar")).toEqual(["sku_igual"]);
  });
  it("cada canal leva o seu título, o seu SKU e um Modelo sem as palavras do título dele", () => {
    const full = textosFinais(completo, ficha, "full"), ag = textosFinais(completo, ficha, "agencias");
    expect([full.titulo, ag.titulo]).toEqual([completo.titulo, completo.titulo2]);
    expect(fichaDoCanal(completo, ficha, "agencias").atributos.find((a) => a.id === "SELLER_SKU")?.value_name).toBe("GARRAFA-AG");
    const r = mudar({ palavras: ["trabalho", ...PALAVRAS] });
    expect(textosFinais(r, ficha, "full").modelo).toContain("trabalho");
    expect(textosFinais(r, ficha, "agencias").modelo).not.toContain("trabalho");
  });
  it("sem garantia, a descrição não promete garantia", () => {
    expect(textosFinais(completo, ficha).descricao).toContain("com Nota Fiscal e Garantia!");
    expect(textosFinais(mudar({ garantia: { tipo: "sem" } }), ficha).descricao).not.toContain("Garantia!");
  });
});
