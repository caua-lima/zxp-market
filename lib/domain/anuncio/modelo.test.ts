import { describe, expect, it } from "vitest";
import { conferirModelo, consertarCorte, montarModelo } from "./modelo";

const codigos = (a: { codigo: string }[]) => a.map((x) => x.codigo);

describe("campo Modelo", () => {
  const titulo = "Varal De Janela Portátil Sacada Varanda Alumínio 5 Varetas";
  const palavras = ["secador de roupas", "Estendal", "suporte, gancho", "varais", "janelas", "encaixe parapeito mureta grade", "lavanderia apartamento kitnet", "roupa", "promoção", "pequeno compacto leve dobrável", "banheiro área serviço quintal externo interno", "toalha meia camiseta bebê enxoval"];
  it("usa só o que não está no título, sem repetir nem soltar preposição", () => {
    const m = montarModelo({ palavras, titulo });
    expect(m.texto).toBe("secador roupas estendal suporte gancho encaixe parapeito mureta grade lavanderia apartamento kitnet pequeno compacto leve dobrável banheiro área serviço quintal externo interno toalha meia camiseta bebê enxoval");
    expect(m.faltam).toBe(0);
    expect(m.fora).toEqual([{ palavra: "varais", motivo: "no_titulo" }, { palavra: "janelas", motivo: "no_titulo" }, { palavra: "promoção", motivo: "promocao" }]);
    expect(conferirModelo(m.texto, titulo)).toEqual([]);
  });
  it("no limite da categoria para antes de cortar palavra", () => {
    const m = montarModelo({ palavras, titulo, limite: 120 });
    expect(m.tamanho).toBeLessThanOrEqual(120);
    expect(palavras.join(" ").toLowerCase().split(/[ ,]+/)).toEqual(expect.arrayContaining(m.texto.split(" ")));
    expect(m.fora.some((f) => f.motivo === "nao_coube")).toBe(true);
    expect(m.faltam).toBe(0);
  });
  it("o modelo do fabricante vai na frente, inteiro", () => {
    expect(montarModelo({ palavras: ["secador"], titulo, modeloReal: "VX-200 Slim" }).texto).toBe("VX-200 Slim secador");
  });
  it("diz quanto falta pro mínimo", () => {
    expect(montarModelo({ palavras: ["secador"], titulo }).faltam).toBe(143);
    expect(codigos(conferirModelo("secador", titulo))).toEqual(["modelo_curto"]);
    expect(codigos(conferirModelo("", titulo))).toEqual(["modelo_vazio"]);
  });
  it("confere o que foi editado à mão", () => {
    const m = "secador, varal secadores frete";
    expect(codigos(conferirModelo(m, titulo))).toEqual(["modelo_curto", "modelo_virgula", "modelo_promocional", "modelo_repete_titulo", "modelo_repetida"]);
    expect(codigos(conferirModelo("x".repeat(121), titulo, 120))).toContain("modelo_longo");
  });
  it("palavra de busca que promete emagrecer é avisada", () => {
    expect(conferirModelo("hibisco sache infusao emagrecer cha gelado", "Outro", 40).map((a) => [a.codigo, a.trecho])).toContainEqual(["modelo_saude", "emagrecer"]);
  });
  it("acha a palavra que o ML cortou no fim (caso real: 'leve' virou 'lev')", () => {
    expect(consertarCorte("grade pequeno compacto leve branco", "grade pequeno compacto lev")).toBe("grade pequeno compacto");
    expect(consertarCorte("grade pequeno compacto leve", "grade pequeno compacto")).toBeNull();
    expect(consertarCorte("grade pequeno", "grade pequeno")).toBeNull();
    expect(consertarCorte("grade pequeno", "outra coisa")).toBeNull();
  });
});
