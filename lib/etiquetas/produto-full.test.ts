import { describe, expect, it } from "vitest";
import { decodificarFH, errosDoRolo, lerEtiquetasDeProduto, linhasDoRolo, pareceEtiquetaDeEnvio, posicoesDasColunas, resumoPorProduto, ROLO_PADRAO } from "./produto-full";

// Mesma forma do arquivo real do ML (Envio-82975143), com dados de exemplo.
const coluna = (dx: number, codigo: string, sku: string, nome: string) => `^LH0,0
^FO${30 + dx},15^BY2,,0^BCN,54,N,N^FD${codigo}^FS
^FO${105 + dx},75^A0N,20,25^FH^FD${codigo}^FS
^FO${105 + dx},76^A0N,20,25^FH^FD${codigo}^FS
^FO${16 + dx},115^A0N,18,18^FB300,2,2,L^FH^FD${nome}^FS
^FO${16 + dx},153^A0N,18,18^FB300,1,0,L^FH^FD^FS
^FO${15 + dx},153^A0N,18,18^FB300,1,0,L^FH^FD^FS
^FO${16 + dx},172^A0N,18,18^FH^FDSKU: ${sku}
^FS`;
const linha = (a: [string, string, string], b?: [string, string, string]) =>
  `^XA^CI28\n${coluna(0, ...a)}\n^CI28\n${b ? coluna(330, ...b) : ""}\n^XZ`;

const A: [string, string, string] = ["QTPV71407", "CoadorGrande", "Coador De Caf_C3_A9 Inox"];
const B: [string, string, string] = ["YPKI71718", "MeiaSilicone", "Meia P_C3_A9s Rachados"];

describe("etiquetas de produto do Full", () => {
  const r = lerEtiquetasDeProduto([linha(A, A), linha(B, B), linha(A)].join("\n"));

  it("cada coluna vira uma etiqueta independente; linha com uma só coluna vale", () => {
    expect(r.etiquetas.map((e) => e.sku)).toEqual(["CoadorGrande", "CoadorGrande", "MeiaSilicone", "MeiaSilicone", "CoadorGrande"]);
    expect(r.avisos).toEqual([]);
  });

  it("a coluna da direita volta pro zero (mesmas posições da esquerda)", () => {
    expect(r.etiquetas[1].zpl).toBe(r.etiquetas[0].zpl);
    // Código de barras centrado (26 pontos de cada lado) e o número acompanhando.
    expect(r.etiquetas[0].zpl).toContain("^FO26,15^BY2,,0^BCN,54,N,N^FDQTPV71407^FS");
    expect(r.etiquetas[0].zpl).toContain("^FO101,75^A0N,20,25");
    // O texto de baixo continua onde o ML pôs.
    expect(r.etiquetas[0].zpl).toContain("^FO16,115^A0N,18,18");
    expect(r.etiquetas[0].zpl.match(/\^XA/g)).toHaveLength(1);
  });

  it("lê código, SKU e nome com acento (^FH)", () => {
    expect(r.etiquetas[0]).toMatchObject({ codigo: "QTPV71407", sku: "CoadorGrande", nome: "Coador De Café Inox" });
    expect(decodificarFH("Reutiliz_C3_A1vel")).toBe("Reutilizável");
  });

  it("resumo por produto na ordem do arquivo", () => {
    expect(resumoPorProduto(r.etiquetas).map((x) => `${x.sku}:${x.quantidade}`)).toEqual(["CoadorGrande:3", "MeiaSilicone:2"]);
  });

  it("arquivo sem código de barras ou que não é ZPL avisa", () => {
    expect(lerEtiquetasDeProduto("texto solto").avisos[0]).toBe("Isto não parece ZPL.");
    expect(lerEtiquetasDeProduto("^XA^FO10,10^FDoi^FS^XZ").etiquetas).toHaveLength(0);
    expect(pareceEtiquetaDeEnvio("^XA^BQN,2,5^FDx^FS^XZ")).toBe(true);
    expect(pareceEtiquetaDeEnvio(linha(A, A))).toBe(false);
  });
});

describe("rolo", () => {
  it("padrão cabe e posiciona as duas colunas", () => {
    expect(errosDoRolo(ROLO_PADRAO)).toEqual([]);
    expect(posicoesDasColunas(ROLO_PADRAO)).toEqual([1, 44]);
    expect(posicoesDasColunas({ larguraMm: 40, vaoMm: 0, margemEsqMm: 0, colunas: 1 })).toEqual([0]);
  });
  it("medidas que não cabem são recusadas", () => {
    expect(errosDoRolo({ larguraMm: 80, vaoMm: 3, margemEsqMm: 1, colunas: 2 })[0]).toContain("Não cabe");
  });
  it("linhas do rolo na ordem, com sobra na última", () => {
    expect(linhasDoRolo([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(linhasDoRolo([1, 2], 1)).toEqual([[1], [2]]);
  });
});
