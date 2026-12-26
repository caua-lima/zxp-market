import { describe, expect, it } from "vitest";
import { cabeNoLimite, custoDaImagem, custoDaPesquisa, custoDoTexto, emDolar, ESTIMATIVA_USD, lerLimite, LIMITE_PADRAO_USD, mesDoUso, traduzirErroDaIA } from "./custo-ia";

describe("custo", () => {
  it("texto: entrada e saída pelo preço da tabela", () => {
    expect(custoDoTexto({ input_tokens: 10_000, output_tokens: 3_000 }, "escrever")).toBeCloseTo(0.05, 6);
    expect(custoDoTexto(undefined, "escrever")).toBe(ESTIMATIVA_USD.escrever);
  });
  it("pesquisa: os tokens e mais cada busca feita", () => {
    expect(custoDaPesquisa({ input_tokens: 40_000, output_tokens: 2_000 }, 5)).toBeCloseTo(0.15, 6);
    expect(custoDaPesquisa(undefined, 0)).toBe(ESTIMATIVA_USD.pesquisar);
  });
  it("imagem: texto, imagem de entrada e imagem gerada têm preços diferentes", () => {
    expect(custoDaImagem({ output_tokens: 1372, input_tokens: 2000, input_tokens_details: { text_tokens: 500, image_tokens: 1500 } })).toBeCloseTo(0.05566, 5);
    expect(custoDaImagem({ output_tokens: 1372, input_tokens: 2000 })).toBeCloseTo(0.05716, 5);
    expect(custoDaImagem(null)).toBe(ESTIMATIVA_USD.imagem);
  });
});

describe("limite do mês", () => {
  it("o mês vira à meia-noite de São Paulo, não de Londres", () => {
    expect(mesDoUso(Date.parse("2027-01-01T02:59:00Z"))).toBe("2026-12");
    expect(mesDoUso(Date.parse("2027-01-01T03:01:00Z"))).toBe("2027-01");
  });
  it("para antes de passar do limite; zero desliga", () => {
    expect(cabeNoLimite({ gasto: 9.94, limite: 10, tarefa: "imagem" })).toBe(true);
    expect(cabeNoLimite({ gasto: 9.95, limite: 10, tarefa: "imagem" })).toBe(false);
    expect(cabeNoLimite({ gasto: 0, limite: 0, tarefa: "conferir_imagem" })).toBe(false);
  });
  it("limite inválido volta pro padrão", () => {
    expect([lerLimite("25.5"), lerLimite(-1), lerLimite("x"), lerLimite(9999)]).toEqual([25.5, LIMITE_PADRAO_USD, LIMITE_PADRAO_USD, 500]);
    expect(emDolar(0.4)).toBe("US$ 0,40");
  });
});

describe("traduzirErroDaIA", () => {
  const cod = (status: number, error: object) => traduzirErroDaIA(status, { error }).codigo;
  it("separa crédito, limite, chave, verificação e fila", () => {
    expect(cod(429, { code: "credit_balance_exhausted", type: "insufficient_quota" })).toBe("credito");
    expect(cod(429, { code: "project_spend_limit_exceeded", type: "insufficient_quota" })).toBe("limite");
    expect(cod(429, { code: "rate_limit_exceeded", type: "rate_limit_error" })).toBe("ocupada");
    expect(cod(401, { code: "invalid_api_key" })).toBe("chave");
    expect(cod(403, { message: "Your organization must be verified to use the model" })).toBe("verificacao");
    expect(cod(400, { code: "moderation_blocked", type: "image_generation_user_error" })).toBe("bloqueada");
    expect(cod(500, {})).toBe("indisponivel");
  });
  it("só manda repetir quando repetir resolve", () => {
    expect(traduzirErroDaIA(503, {}).repetir).toBe(true);
    expect(traduzirErroDaIA(429, { error: { code: "credit_balance_exhausted" } }).repetir).toBe(false);
  });
  it("nunca devolve um pedaço da chave que veio na mensagem", () => {
    expect(traduzirErroDaIA(400, { error: { message: "Bad key sk-proj-abc123 here" } }).texto).not.toContain("abc123");
  });
});
