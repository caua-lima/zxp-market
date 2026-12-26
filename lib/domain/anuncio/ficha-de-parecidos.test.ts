import { describe, expect, it } from "vitest";
import type { FonteDeDados } from "./achar-dados";
import type { DadoDoProduto } from "./dados";
import type { CampoDaFicha } from "./ficha";
import { sugerirPelaFicha, veioDeParecidos } from "./ficha-de-parecidos";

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
    const [largura, ...resto] = sugerir([LARGURA, TIPO], [outro({ Largura: "73 cm", "Tipo de varal": "De janela" }), outro({ Largura: "730 mm" }), outro({})]);
    expect(largura).toEqual({ id: "atributo:WIDTH", nome: "Largura", valor: "73 cm", situacao: "a_confirmar", origem: "parecidos", atributo: "WIDTH", porque: "igual em 2 no Mercado Livre" });
    // O tipo só um disse.
    expect(resto).toEqual([]);
    expect(veioDeParecidos(largura)).toBe(true);
    expect(veioDeParecidos({ ...largura, situacao: "confirmado" })).toBe(false);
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
    expect(sugerir([TIPO, LARGURA], [1, 2].map(() => outro({ "Tipo de varal": "De teto", Largura: "2 palmos" })))).toEqual([]);
  });
});

describe("o que só a embalagem diz", () => {
  it("glúten, orgânico, idade e voltagem não vêm de outro produto, nem com o código de barras", () => {
    const nomes = ["É livre de glúten", "É orgânico", "Contém lactose", "É vegano", "É hipoalergênico", "É dermatologicamente testado"], campos = [...nomes.map((n, i) => campo(`X${i}`, n, "sim_nao", SIM_NAO)), campo("AGE", "Idade mínima recomendada", "numero_unidade", { unidades: ["anos"] }), campo("VOLTAGE", "Voltagem", "texto", { valores: [{ id: "1", nome: "127V" }, { id: "2", nome: "220V" }] }), campo("INGREDIENTS", "Ingredientes", "texto", { varios: true })];
    const igual = outro({ ...Object.fromEntries(nomes.map((n) => [n, "Sim"])), "Idade mínima recomendada": "3 anos", Voltagem: "220V", Ingredientes: "Sal" });
    expect(sugerir([...campos, ELETRICO], [igual, igual, igual, { ...igual, origem: "catalogo" }])).toEqual([]);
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
