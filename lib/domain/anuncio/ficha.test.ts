import { describe, expect, it } from "vitest";
import type { DadoDoProduto } from "./dados";
import { gtinValido, lerFicha, lerPacote, medidaDigitada, montarFicha, resolverAtributo, type CampoDaFicha } from "./ficha";

const codigos = (a: { codigo: string }[]) => a.map((x) => x.codigo);
const dado = (atributo: string, valor: string, situacao: DadoDoProduto["situacao"] = "confirmado"): DadoDoProduto => ({ id: atributo, nome: atributo, valor, situacao, origem: "pessoa", atributo });

const ATRIBUTOS = [
  { id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string", value_max_length: 60, relevance: 1, values: [{ id: "1", name: "Genérica" }] },
  { id: "MODEL", name: "Modelo", tags: { required: true }, value_type: "string", value_max_length: 120 },
  { id: "MATERIALS", name: "Materiais", tags: { multivalued: true }, value_type: "string", relevance: 1, values: [{ id: "10", name: "Alumínio" }] },
  { id: "PLACE", name: "Lugar de colocação", tags: ["required"], value_type: "list", values: [{ id: "20", name: "Janela" }, { id: "21", name: "Parede" }] },
  { id: "IS_ELECTRIC", name: "É elétrico", tags: {}, value_type: "boolean", values: [{ id: "242084", name: "Não" }, { id: "242085", name: "Sim" }] },
  { id: "OPEN_WIDTH", name: "Largura aberto", tags: {}, value_type: "number_unit", default_unit: "cm", allowed_units: [{ id: "cm", name: "cm" }, { id: "m", name: "m" }] },
  { id: "RODS", name: "Quantidade de varetas", tags: {}, value_type: "number" },
  { id: "GTIN", name: "Código universal", tags: { hidden: true, conditional_required: true }, value_type: "string" },
  { id: "EMPTY_GTIN_REASON", name: "Motivo", tags: { conditional_required: true }, value_type: "list", values: [{ id: "17055160", name: "O produto não tem código cadastrado" }] },
  { id: "SECRET", name: "Escondido", tags: { hidden: true }, value_type: "string" },
  { id: "RO", name: "Só leitura", tags: { read_only: true }, value_type: "string" },
  { id: "SELLER_PACKAGE_HEIGHT", name: "Altura do pacote", tags: { required: true }, value_type: "number_unit" },
];
const ficha = lerFicha(ATRIBUTOS);
const campo = (id: string) => ficha.campos.find((c) => c.id === id) as CampoDaFicha;

describe("lerFicha", () => {
  it("obrigatórios primeiro, e só o que a pessoa responde", () => {
    expect(ficha.campos.map((c) => c.id)).toEqual(["BRAND", "PLACE", "MATERIALS", "IS_ELECTRIC", "OPEN_WIDTH", "RODS"]);
    expect(ficha.modelo).toEqual({ existe: true, obrigatorio: true, limite: 120 });
    expect(ficha.gtin).toMatchObject({ existe: true, obrigatorio: false, condicional: true });
  });
  it("guia de tamanhos obrigatório é avisado, não escondido", () => {
    expect(lerFicha([{ id: "SIZE_GRID_ID", name: "Guia de tamanhos", tags: { required: true }, value_type: "grid_id" }]).semSuporte).toEqual(["Guia de tamanhos"]);
    expect(lerFicha("nada").campos).toEqual([]);
  });
});

describe("resolverAtributo", () => {
  it("acha a opção da lista do jeito que a pessoa escreve", () => {
    expect(resolverAtributo(campo("PLACE"), "janela")).toEqual({ ok: true, atributo: { id: "PLACE", value_id: "20", value_name: "Janela" } });
    expect(resolverAtributo(campo("PLACE"), "Teto")).toEqual({ ok: false, motivo: "escolha uma das opções da lista" });
    expect(resolverAtributo(campo("MATERIALS"), "aluminio")).toEqual({ ok: true, atributo: { id: "MATERIALS", value_id: "10", value_name: "Alumínio" } });
    expect(resolverAtributo(campo("MATERIALS"), "Alumínio, Plástico")).toEqual({ ok: true, atributo: { id: "MATERIALS", value_name: "Alumínio,Plástico" } });
  });
  it("sim e não", () => {
    expect(resolverAtributo(campo("IS_ELECTRIC"), "não")).toEqual({ ok: true, atributo: { id: "IS_ELECTRIC", value_id: "242084", value_name: "Não" } });
    expect(resolverAtributo(campo("IS_ELECTRIC"), "talvez").ok).toBe(false);
  });
  it("medida com unidade por extenso, sem unidade ou com vírgula", () => {
    const v = (t: string) => { const r = resolverAtributo(campo("OPEN_WIDTH"), t); return r.ok ? r.atributo.value_name : r.motivo; };
    expect(v("33 centímetros")).toBe("33 cm");
    expect(v("33")).toBe("33 cm");
    expect(v("aprox. 1,5m")).toBe("1.5 m");
    expect(v("1.200 cm")).toBe("1200 cm");
    expect(v("33 kg")).toBe("use uma destas unidades: cm, m");
    expect(v("grande")).toBe("comece pelo número");
    expect(resolverAtributo(campo("RODS"), "5")).toEqual({ ok: true, atributo: { id: "RODS", value_name: "5" } });
  });
});

describe("código de barras e pacote", () => {
  it("confere o último número", () => {
    expect(gtinValido("7891000315507")).toBe(true);
    expect(gtinValido("7891000315508")).toBe(false);
    expect(gtinValido("0000000000000")).toBe(false);
    expect(gtinValido("123")).toBe(false);
  });
  it("arredonda pra cima e recusa medida impossível", () => {
    expect(lerPacote({ altura: 6.2, largura: "25", comprimento: 31, peso: 213.4 })).toEqual({ altura: 7, largura: 25, comprimento: 31, peso: 214 });
    expect(lerPacote({ altura: -1, largura: 9999, comprimento: 0, peso: "x" })).toBeNull();
    expect(lerPacote(null)).toBeNull();
  });
});

describe("montarFicha", () => {
  const completa = { ficha, marca: "Genérica", modelo: "secador roupas", sku: "VARAL-1", motivoSemGtin: "17055160", pacote: { altura: 6, largura: 25, comprimento: 31, peso: 214 } };
  it("monta os atributos da publicação, com N/A no que não se aplica", () => {
    const { atributos, achados } = montarFicha({ ...completa, dados: [dado("PLACE", "Janela"), dado("IS_ELECTRIC", "não"), dado("RODS", "", "nao_se_aplica"), dado("OPEN_WIDTH", "50 cm", "a_confirmar")] });
    expect(achados).toEqual([]);
    expect(atributos).toEqual([
      { id: "BRAND", value_id: "1", value_name: "Genérica" }, { id: "PLACE", value_id: "20", value_name: "Janela" }, { id: "IS_ELECTRIC", value_id: "242084", value_name: "Não" },
      { id: "RODS", value_id: "-1", value_name: null }, { id: "MODEL", value_name: "secador roupas" },
      { id: "EMPTY_GTIN_REASON", value_id: "17055160", value_name: "O produto não tem código cadastrado" }, { id: "SELLER_SKU", value_name: "VARAL-1" },
      { id: "ITEM_CONDITION", value_id: "2230284", value_name: "Novo" },
      { id: "SELLER_PACKAGE_HEIGHT", value_name: "6 cm" }, { id: "SELLER_PACKAGE_WIDTH", value_name: "25 cm" }, { id: "SELLER_PACKAGE_LENGTH", value_name: "31 cm" }, { id: "SELLER_PACKAGE_WEIGHT", value_name: "214 g" },
    ]);
  });
  it("diz o que falta, e dado sem confirmação não vai pra ficha", () => {
    const { atributos, achados } = montarFicha({ ficha, dados: [dado("PLACE", "Janela", "a_confirmar")], gtin: "7891000315508" });
    expect(atributos.some((a) => a.id === "PLACE")).toBe(false);
    expect(codigos(achados)).toEqual(["ficha_falta_BRAND", "ficha_falta_PLACE", "ficha_falta_MODEL", "ficha_gtin_invalido", "ficha_pacote"]);
    expect(achados[1].texto).toBe('Confirme "Lugar de colocação": o Mercado Livre exige.');
  });
  it("opcional que não casa com a lista só avisa", () => {
    const { achados } = montarFicha({ ...completa, dados: [dado("PLACE", "Janela"), dado("OPEN_WIDTH", "50 kg")] });
    expect(achados.map((a) => [a.codigo, a.nivel])).toEqual([["ficha_invalido_OPEN_WIDTH", "avisa"]]);
  });
});

it("lê a medida do pacote do jeito que a pessoa digita", () => {
  expect([medidaDigitada("7,5", "cm"), medidaDigitada("75 mm", "cm"), medidaDigitada("1 m", "cm"), medidaDigitada("1,2 kg", "g"), medidaDigitada("350", "g"), medidaDigitada("350g", "g"), medidaDigitada("", "g"), medidaDigitada("abc", "cm")]).toEqual([7.5, 7.5, 100, 1200, 350, 350, 0, 0]);
});
