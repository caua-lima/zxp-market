import { describe, expect, it } from "vitest";
import type { FonteDeDados } from "./achar-dados";
import type { DadoDoProduto } from "./dados";
import type { CampoDaFicha } from "./ficha";
import { sugerirPelaFicha, respostaPronta } from "./ficha-de-parecidos";

const campo = (id: string, nome: string, tipo: CampoDaFicha["tipo"], mais: Partial<CampoDaFicha> = {}): CampoDaFicha => ({ id, nome, tipo, obrigatorio: false, condicional: false, valores: [], unidades: [], varios: false, ...mais });
const SIM_NAO = { valores: [{ id: "1", nome: "Sim" }, { id: "2", nome: "Não" }] }, CM = { unidades: ["cm", "mm"], unidadePadrao: "cm" };
const LARGURA = campo("WIDTH", "Largura", "numero_unidade", CM), ELETRICO = campo("IS_ELECTRIC", "É elétrico", "sim_nao", SIM_NAO), MATERIAIS = campo("MATERIALS", "Materiais", "texto", { varios: true });
const TIPO = campo("TYPE", "Tipo de varal", "lista", { valores: [{ id: "10", nome: "De janela" }, { id: "11", nome: "De chão" }] });

const outro = (atributos: Record<string, string>, mais: Partial<FonteDeDados> = {}): FonteDeDados => ({ origem: "parecidos", nome: "Varal de Janela Portátil", atributos: Object.entries(atributos).map(([nome, valor]) => ({ nome, valor })), ...mais });
const dado = (nome: string, valor: string, origem: DadoDoProduto["origem"], mais: Partial<DadoDoProduto> = {}): DadoDoProduto => ({ id: nome, nome, valor, situacao: "a_confirmar", origem, ...mais });
const sugerir = (campos: CampoDaFicha[], fontes: FonteDeDados[], mais: { nome?: string; pesoDoPacote?: number; dados?: DadoDoProduto[] } = {}) => sugerirPelaFicha({ nome: "Varal de Janela Portátil", dados: [], campos, fontes, ...mais });
const resumo = (l: DadoDoProduto[]) => l.map((d) => `${d.nome}: ${d.valor} (${d.porque})`);

describe("sugerirPelaFicha", () => {
  it("vale o que dois dizem igual, e chega esperando o sim", () => {
    const [largura, ...resto] = sugerir([LARGURA, TIPO], [outro({ Largura: "73 cm", "Tipo de varal": "De janela" }), outro({ Largura: "730 mm" }), outro({})], { nome: "Varal Portátil" });
    expect(largura).toEqual({ id: "atributo:WIDTH", nome: "Largura", valor: "73 cm", situacao: "a_confirmar", origem: "parecidos", atributo: "WIDTH", porque: "igual em 2 no Mercado Livre" });
    // O tipo só um disse.
    expect(resto).toEqual([]);
    expect(respostaPronta(largura)).toBe(true);
    expect(respostaPronta({ ...largura, situacao: "confirmado" })).toBe(false);
  });
  it("se cada um diz uma coisa, ninguém responde", () => {
    const larguras = (...l: string[]) => resumo(sugerir([LARGURA], l.map((Largura) => outro({ Largura }))));
    expect([larguras("70 cm", "80 cm"), larguras("70 cm", "70 cm", "70 cm", "80 cm", "80 cm")]).toEqual([[], []]);
    expect(larguras("70 cm", "70 cm", "80 cm")).toEqual(["Largura: 70 cm (igual em 2 de 3 no Mercado Livre)"]);
  });
  it("dois que concordam no meio de sete é coincidência", () => {
    const materiais = (...l: string[]) => resumo(sugerir([MATERIAIS], l.map((Materiais) => outro({ Materiais }, { outroTamanho: true }))));
    expect(materiais("Aço inoxidável", "Inox", "Metal, Plástico", "Aço, Plástico", "Plástico", "Aço", "Alumínio")).toEqual([]);
    expect(materiais("Aço inoxidável", "Inox", "Aço")).toEqual(["Materiais: Aço inoxidável (igual em 2 de 3 no Mercado Livre)"]);
  });
  it("se a lista da categoria chama o material de outro jeito, vale o nome dela", () => {
    const lista = campo("MATERIAL", "Material", "lista", { valores: [{ id: "7", nome: "Inox" }] });
    expect(sugerir([lista], [outro({ Material: "Inox" }), outro({ Material: "Inox" })]).map((d) => d.valor)).toEqual(["Inox"]);
  });
  it("em pergunta de sim ou não, \"Não\" é resposta", () => {
    expect(resumo(sugerir([ELETRICO], [outro({ "É elétrico": "Não" }), outro({ "É elétrico": "Não" })]))).toEqual(["É elétrico: Não (igual em 2 no Mercado Livre)"]);
  });
  it("não copia marca, cor, quantidade do pacote nem registro", () => {
    const campos = [campo("BRAND", "Marca", "texto"), campo("LINE", "Linha", "texto"), campo("COLOR", "Cor", "texto"), campo("SIZE", "Tamanho", "texto"), campo("UNITS_PER_PACK", "Quantidade de sacos", "numero"), campo("SALE_FORMAT", "Formato de venda", "texto"), campo("ANVISA_REGISTRATION_NUMBER", "Número de registro na Anvisa", "texto"), campo("INMETRO", "Certificação do Inmetro", "texto")];
    const igual = outro(Object.fromEntries(campos.map((c) => [c.nome, "5"])));
    expect(sugerir(campos, [igual, igual, { ...igual, origem: "catalogo" }])).toEqual([]);
  });
  it("de outro tamanho, ou de um kit, só o que não muda com a medida", () => {
    const f = { Largura: "73 cm", "É elétrico": "Não" }, campos = [LARGURA, ELETRICO];
    expect(resumo(sugerir(campos, [outro(f, { outroTamanho: true }), outro(f, { outroTamanho: true })]))).toEqual(["É elétrico: Não (igual em 2 no Mercado Livre)"]);
    expect(resumo(sugerir(campos, [outro(f, { nome: "Kit 2 Varal de Janela" }), outro(f)]))).toEqual(["É elétrico: Não (igual em 2 no Mercado Livre)"]);
  });
  it("não mexe no que alguém respondeu nem no que a IA leu; palpite cede lugar", () => {
    const fontes = [outro({ Largura: "73 cm" }), outro({ Largura: "73 cm" })], com = (d: DadoDoProduto) => sugerir([LARGURA], fontes, { dados: [d] }).map((x) => x.valor);
    expect([com(dado("Largura", "60 cm", "foto", { atributo: "WIDTH" })), com(dado("Largura", "60 cm", "fornecedor", { atributo: "WIDTH" })), com(dado("Largura", "", "pessoa", { atributo: "WIDTH", situacao: "nao_sei" })), com(dado("Largura", "60 cm", "pessoa"))]).toEqual([[], [], [], []]);
    expect([com(dado("Largura", "60 cm", "suposicao", { atributo: "WIDTH" })), com(dado("Largura", "", "suposicao", { atributo: "WIDTH" }))]).toEqual([["73 cm"], ["73 cm"]]);
  });
  it("com o código de barras é o mesmo produto: um basta, e ganha dos parecidos", () => {
    const certo = outro({ Largura: "71 cm" }, { origem: "catalogo" });
    expect(sugerir([LARGURA], [outro({ Largura: "73 cm" }), outro({ Largura: "73 cm" }), certo])).toEqual([expect.objectContaining({ valor: "71 cm", origem: "catalogo", porque: "mesmo código de barras" })]);
  });
  it("resposta que o Mercado Livre não aceita no campo não é sugerida", () => {
    expect(sugerir([TIPO, LARGURA], [1, 2].map(() => outro({ "Tipo de varal": "De teto", Largura: "2 palmos" })), { nome: "Varal Portátil" })).toEqual([]);
  });
});

describe("o que vem na caixa", () => {
  it("\"inclui\" só vem de fora quando é não", () => {
    const campos = [campo("PUMP", "Inclui bomba", "sim_nao", SIM_NAO), campo("CABLE", "Inclui cabo", "sim_nao", SIM_NAO)], igual = outro({ "Inclui bomba": "Não", "Inclui cabo": "Sim" });
    expect(sugerir(campos, [igual, igual, igual]).map((d) => [d.nome, d.valor])).toEqual([["Inclui bomba", "Não"]]);
  });
});

describe("o que só a embalagem diz", () => {
  it("glúten, orgânico, idade e voltagem não vêm de outro produto, nem com o código de barras", () => {
    const nomes = ["É livre de glúten", "É orgânico", "Contém lactose", "É vegano", "É hipoalergênico", "É dermatologicamente testado"], campos = [...nomes.map((n, i) => campo(`X${i}`, n, "sim_nao", SIM_NAO)), campo("AGE", "Idade mínima recomendada", "numero_unidade", { unidades: ["anos"] }), campo("VOLTAGE", "Voltagem", "texto", { valores: [{ id: "1", nome: "127V" }, { id: "2", nome: "220V" }] }), campo("INGREDIENTS", "Ingredientes", "texto", { varios: true })];
    const igual = outro({ ...Object.fromEntries(nomes.map((n) => [n, "Sim"])), "Idade mínima recomendada": "3 anos", Voltagem: "220V", Ingredientes: "Sal" });
    expect(sugerir([...campos, ELETRICO], [igual, igual, igual, { ...igual, origem: "catalogo" }])).toEqual([]);
    // Escrito no nome, foi a própria pessoa que disse.
    expect(sugerir(campos, [], { nome: "Furadeira De Impacto 220V" }).map((d) => [d.nome, d.valor, d.origem])).toEqual([["Voltagem", "220V", "nome"]]);
  });
});

describe("o que o nome já diz", () => {
  const ERVA = "Erva Mate Tereré Menta 500g", TIPO_DE_ERVA = campo("YERBA_MATE_TYPE", "Tipo", "texto", { valores: [{ id: "1", nome: "Tradicional" }] }), SABOR = campo("FLAVOR", "Sabor", "texto"), PESO = campo("NET_WEIGHT", "Peso líquido", "numero_unidade", { unidades: ["g", "kg"] });
  const erva = (Tipo: string, Sabor: string) => outro({ Tipo, Sabor, "Peso líquido": "500 g" }, { nome: "Erva Mate Tereré 500g" });
  const diz = (campos: CampoDaFicha[], nome: string, fontes: FonteDeDados[] = []) => sugerir(campos, fontes, { nome }).map((d) => `${d.nome}: ${d.valor} · ${d.origem}`);

  it("os parecidos ensinam as palavras, e o nome escolhe", () => {
    const fontes = [erva("Chimarrão", "Hortelã"), erva("Chimarrão", "Hortelã"), erva("Tereré", "Menta"), erva("Com ervas", "Menta e Limão")];
    expect(diz([TIPO_DE_ERVA, SABOR, PESO], ERVA, fontes)).toEqual(["Tipo: Tereré · nome", "Sabor: Menta · nome", "Peso líquido: 500 g · nome"]);
    expect(sugerir([SABOR], fontes, { nome: ERVA })[0]).toEqual({ id: "atributo:FLAVOR", nome: "Sabor", valor: "Menta", situacao: "a_confirmar", origem: "nome", atributo: "FLAVOR" });
    expect(diz([SABOR, PESO], "Erva Mate Tereré Menta e Limão 500g", fontes)[0]).toBe("Sabor: Menta e Limão · nome");
  });
  it("a capacidade e o material também, mesmo sem ninguém parecido", () => {
    const campos = [campo("CAPACITY", "Capacidade em volume", "numero_unidade", { unidades: ["mL", "L"] }), MATERIAIS, campo("LIGHT", "Tecnologia de iluminação", "texto", { valores: [{ id: "1", nome: "LED" }, { id: "2", nome: "Fluorescente" }] })];
    expect(diz(campos, "Garrafa Térmica Inox 1,5L")).toEqual(["Capacidade em volume: 1,5 L · nome", "Materiais: Aço inoxidável · nome"]);
    expect(diz(campos, "Luminária De Mesa LED")).toEqual(["Tecnologia de iluminação: LED · nome"]);
    // Duas medidas que servem: não dá pra saber qual.
    expect(diz(campos, "Kit Garrafa 500ml e Copo 300ml")).toEqual([]);
  });
  it("conta o que o nome conta, e quantos vêm no pacote não vem de outro", () => {
    const varetas = campo("RODS", "Quantidade de varetas", "numero"), sacos = campo("BAGS", "Quantidade de sacos", "numero"), dois = [outro({ "Quantidade de varetas": "8", "Quantidade de sacos": "50" }), outro({ "Quantidade de varetas": "8", "Quantidade de sacos": "50" })];
    expect(diz([varetas, sacos], "Varal De Janela 5 Varetas", dois)).toEqual(["Quantidade de varetas: 5 · nome", "Quantidade de sacos: 50 · parecidos"]);
    expect(diz([varetas, sacos], "Saco A Vácuo Liso", dois)).toEqual(["Quantidade de varetas: 8 · parecidos"]);
    expect(diz([sacos], "Saco A Vácuo 25x35 100 Sacos", dois)).toEqual(["Quantidade de sacos: 100 · nome"]);
  });
  it("\"espremedor de laranja\" não é laranja, e peso que aguenta não é o que pesa", () => {
    expect(diz([campo("COLOR", "Cor", "texto", { valores: [{ id: "1", nome: "Laranja" }] })], "Espremedor De Laranja")).toEqual([]);
    expect(diz([campo("MAX", "Peso máximo suportado", "numero_unidade", { unidades: ["kg"] }), campo("WEIGHT", "Peso", "numero_unidade", { unidades: ["kg"] })], "Varal De Janela 10kg")).toEqual([]);
  });
  it("duas palavras que servem: só responde onde cabem duas", () => {
    const valores = [{ id: "1", nome: "Madeira" }, { id: "2", nome: "Metal" }];
    expect([diz([campo("A", "Acabamento", "texto", { valores })], "Banco Madeira E Metal"), diz([campo("A", "Acabamentos", "texto", { valores, varios: true })], "Banco Madeira E Metal")]).toEqual([[], ["Acabamentos: Madeira, Metal · nome"]]);
  });
});

describe("o que a categoria não pergunta", () => {
  const SACO = "Saco A Vácuo Liso 20x30", saco = (nome: string, atributos: Record<string, string> = {}) => outro(atributos, { nome });
  it("material e espessura saem até do nome dos outros", () => {
    const fontes = [saco("Saco a Vácuo Liso Nylon Poli 20x30 0,12mm"), saco("Embalagem Saco a Vácuo Liso Nylon Poli 20x30 12 micras")];
    expect(resumo(sugerir([campo("IS_REUSABLE", "É reutilizável", "sim_nao", SIM_NAO)], fontes, { nome: SACO }))).toEqual(["Material: Nylon e polietileno (igual em 2 no Mercado Livre)", "Espessura: 120 micras (igual em 2 no Mercado Livre)"]);
    // A categoria já pergunta o material: vai pro campo dela, sem repetir embaixo.
    expect(sugerir([MATERIAIS], fontes, { nome: SACO }).map((d) => [d.nome, d.atributo])).toEqual([["Materiais", "MATERIALS"], ["Espessura", undefined]]);
  });
  it("peso maior que o do pacote não é o do produto, e um sozinho não basta", () => {
    const pesos = (a: string, b: string, pesoDoPacote?: number) => sugerir([], [outro({ Peso: a }), outro({ Peso: b })], { pesoDoPacote }).map((d) => d.valor);
    expect([pesos("900 g", "0.9 kg"), pesos("900 g", "0.9 kg", 500), pesos("900 g", "300 g")]).toEqual([["900 g"], [], []]);
    expect(sugerir([], [outro({ Peso: "900 g" }), outro({ Peso: "900 g" })], { nome: "Kit 2 Varal de Janela Portátil" })).toEqual([]);
  });
  it("\"peso máximo suportado\" não é o peso, e quem já disse as medidas não ouve a altura", () => {
    const f = [outro({ Peso: "900 g", Altura: "10 cm" }), outro({ Peso: "900 g", Altura: "10 cm" })];
    expect(sugerir([campo("MAX", "Peso máximo suportado", "numero_unidade", { unidades: ["kg"] })], f, { dados: [dado("Dimensões", "73 x 49 x 10 cm", "pessoa", { situacao: "confirmado" })] }).map((d) => d.nome)).toEqual(["Peso"]);
  });
});
