import { describe, expect, it } from "vitest";
import { comoEntra, perguntasDasLacunas, respostasDasLacunas } from "./dados-que-faltam";
import { corrigirDescricao, lacunasDaDescricao } from "./descricao";

const COADOR = "ESPECIFICAÇÕES TÉCNICAS\n\n- Tamanho: 104\n- Diâmetro da boca: [CONFIRMAR: medida]\n- Diâmetro da base: [CONFIRMAR: medida]\n- Altura: [CONFIRMAR: medida]\n- Capacidade: [CONFIRMAR: ml/xícaras]\n- Peso: [CONFIRMAR: peso]\n- Cor: Prata";
const VARAL = "- Dimensões abertas: aprox. [CONFIRMAR: largura x profundidade]\n- Abertura do gancho: até [CONFIRMAR: espessura máxima do encaixe]\n- Peso: [CONFIRMAR: peso do produto]\n\nP: Serve na minha janela?\nR: Serve em superfícies de até [CONFIRMAR: espessura] de espessura. Confira antes.";
const MEIA = "- Tamanho: [CONFIRMAR: numeração atendida]\n- Dimensões: [CONFIRMAR: medidas aprox.]\n- Peso: [CONFIRMAR: peso aprox.]\n\nP: Qual numeração atende?\nR: [CONFIRMAR: numeração]";
const perguntas = (t: string) => perguntasDasLacunas(lacunasDaDescricao(t));

describe("perguntasDasLacunas", () => {
  it("dá o nome certo a cada campo, em vez de três \"Medida\"", () => {
    expect(perguntas(COADOR).map((p) => p.rotulo)).toEqual(["Diâmetro da boca", "Diâmetro da base", "Altura", "Capacidade (ml/xícaras)", "Peso"]);
    expect(perguntas("- Espessura: [CONFIRMAR: espessura em micras]\n- Material: [CONFIRMAR: material]").map((p) => p.rotulo)).toEqual(["Espessura em micras", "Material"]);
    expect(perguntas("Pesa [CONFIRMAR].").map((p) => p.rotulo)).toEqual(["Dado que falta"]);
  });
  it("a pergunta do FAQ que repete a ficha vira o mesmo campo", () => {
    expect(perguntas(VARAL).map((p) => [p.rotulo, p.lacunas])).toEqual([["Dimensões abertas (largura x profundidade)", [0]], ["Abertura do gancho (espessura máxima do encaixe)", [1, 3]], ["Peso do produto", [2]]]);
    expect(perguntas(MEIA).map((p) => [p.rotulo, p.lacunas])).toEqual([["Tamanho (numeração atendida)", [0, 3]], ["Dimensões", [1]], ["Peso aprox.", [2]]]);
  });
  it("com duas candidatas não adivinha: vira campo próprio", () => {
    const p = perguntas("- Tubo: [CONFIRMAR: espessura do tubo]\n- Encaixe: até [CONFIRMAR: espessura do encaixe]\n\nR: Cabe até [CONFIRMAR: espessura].");
    expect(p.map((x) => x.lacunas)).toEqual([[0], [1], [2]]);
  });
});

describe("como o valor entra no texto", () => {
  it("de outro produto leva \"aprox.\", sem repetir o que a linha já diz", () => {
    expect(comoEntra("120 micras", true, "Espessura:")).toBe("aprox. 120 micras");
    expect(comoEntra("120 micras", false, "Espessura:")).toBe("120 micras");
    expect(comoEntra("73 x 49 cm", true, "Dimensões abertas: aprox.")).toBe("73 x 49 cm");
    expect(comoEntra("aprox. 73 x 49 cm", false, "Dimensões abertas: aprox.")).toBe("73 x 49 cm");
    expect(comoEntra("até 4 cm", true, "Abertura do gancho: até")).toBe("aprox. 4 cm");
    // Material não tem "aprox.".
    expect(comoEntra("Nylon e polietileno", true, "Material:")).toBe("Nylon e polietileno");
    // A resposta inteira do FAQ é uma frase.
    expect(comoEntra("36 ao 42", true, "R:")).toBe("Aprox. 36 ao 42.");
    expect(comoEntra("36 ao 42", false, "R: ", "no pé brasileiro.")).toBe("36 ao 42");
    expect(comoEntra("", false, "R:")).toBe("");
  });
  it("uma resposta fecha os dois buracos, e o que ficou sem resposta sai com a linha", () => {
    const lacunas = lacunasDaDescricao(VARAL), p = perguntasDasLacunas(lacunas);
    const { texto } = corrigirDescricao(VARAL, respostasDasLacunas(lacunas, p, [null, { valor: "4 cm", aproximado: true }, { valor: " ", aproximado: false }]));
    expect(texto).toBe("- Abertura do gancho: até aprox. 4 cm\n\nP: Serve na minha janela?\nR: Serve em superfícies de até aprox. 4 cm de espessura. Confira antes.");
  });
});
