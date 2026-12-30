import { describe, expect, it } from "vitest";
import type { EstoqueNoCanal } from "./montar-ads";
import { montarEstoques } from "./montar-ads";
import { itemDaReposicao, planoDoFull, responderReposicao, type DadosDaReposicao } from "./reposicao-full";

/** Loja inventada. */
const no = (produto: string, unidades: number, x: Partial<DadosDaReposicao> = {}, y: Partial<EstoqueNoCanal> = {}): EstoqueNoCanal => ({
  produto, canal: "full", estoque: { unidades, dias: null, chegando: null }, reposicao: { porDia: 5, aCaminho: 0, emCasa: 1000, separado: 0, porDiaEmCasa: 0, ...x }, ...y,
});

describe("quanto mandar para o Full", () => {
  it("o exemplo do dono: 5 por dia, 100 no Full, chega em 10 dias → 150", () => {
    expect(itemDaReposicao(no("Caneca", 100))).toMatchObject({ dias: 20, precisa: 150, enviar: 150, falta: 0 });
  });
  it("quem acaba antes de chegar não vende abaixo de zero: vai o alvo, e não mais", () => {
    expect(itemDaReposicao(no("Caneca", 0))).toMatchObject({ dias: 0, enviar: 200 });
    expect(itemDaReposicao(no("Caneca", 30))).toMatchObject({ enviar: 200 });
  });
  it("o que está a caminho conta, para não agendar duas vezes", () => {
    expect(itemDaReposicao(no("Caneca", 20, { aCaminho: 230 }))).toMatchObject({ dias: 50, precisa: 0 });
    expect(planoDoFull([no("Caneca", 20, { aCaminho: 230 })]).agora).toEqual([]);
  });
  it("o Full vai na frente, mas ficam em casa 10 dias das agências, fora o que já está separado", () => {
    expect(itemDaReposicao(no("Caneca", 100, { emCasa: 120, porDiaEmCasa: 3 }))).toMatchObject({ reserva: 30, enviar: 90, falta: 60 });
    expect(itemDaReposicao(no("Caneca", 100, { emCasa: 120, porDiaEmCasa: 3, separado: 40 }))).toMatchObject({ enviar: 50 });
    expect(itemDaReposicao(no("Caneca", 100, { emCasa: 20, porDiaEmCasa: 3 }))).toMatchObject({ enviar: 0, falta: 150 });
  });
  it("sem venda no mês ou nas agências, não calcula", () => {
    expect(itemDaReposicao(no("Caneca", 3, { porDia: null }))).toBeNull();
    expect(itemDaReposicao({ ...no("Caneca", 3), canal: "agencias" })).toBeNull();
  });
});

describe("a coleta", () => {
  const loja = [no("Folgado", 400), no("Tigela", 150), no("Caneca", 100), no("Garfo", 10)];
  it("20 dias agenda, até 30 aproveita, e o mais curto vem primeiro", () => {
    const p = planoDoFull(loja);
    expect(p.agora.map((i) => i.produto)).toEqual(["Garfo", "Caneca"]);
    expect(p.junto.map((i) => [i.produto, i.enviar])).toEqual([["Tigela", 100]]);
    expect(p.unidades).toBe(200 + 150 + 100);
  });
  it("sem urgente não tem coleta, e o de 25 dias espera", () => {
    expect(planoDoFull([no("Tigela", 125)])).toMatchObject({ agora: [], junto: [] });
    expect(responderReposicao([no("Tigela", 125)], null).texto).toMatch(/^Nada para mandar agora\./);
    // O urgente não tem nada em casa: também não sai coleta por causa do outro.
    expect(planoDoFull([no("Garfo", 10, { emCasa: 0 }), no("Tigela", 125)]).junto).toEqual([]);
  });
  it("o texto e as fichas", () => {
    const r = responderReposicao(loja, null);
    expect(r.texto).toBe("Agende uma coleta hoje: 3 produtos, 450 unidades no total. 1 deles ainda não é urgente, mas aproveita a mesma viagem. Contei 10 dias entre agendar e ficar à venda.");
    expect(r.fichas![1]).toMatchObject({ nome: "Caneca - Full", titulo: "Mande 150 un", grupo: "mexer", porque: "Vende 5 por dia. Tem 100 un no Full: dá para 20 dias. Em casa tem 1000 un." });
  });
  it("não sobra em casa, queima e prateleira que o Dash não vê", () => {
    const r = responderReposicao([no("Garfo", 10, { emCasa: 4, porDiaEmCasa: 1 }), no("Prato", 20, {}, { queima: "queima de estoque" }), no("Bule", 30, { emCasa: null })], null);
    expect(r.fichas!.map((f) => [f.nome, f.grupo])).toEqual([["Bule - Full", "mexer"], ["Garfo - Full", "conferir"]]);
    expect(r.texto).toMatch(/Ficaram fora da conta, por decisão do Cauã: Prato\.$/);
    expect(r.fichas![0].avisos[0]).toContain("Conte antes de agendar");
    expect(r.fichas![1].titulo).toBe("Precisa de 200 un, e em casa não sobra");
    expect(r.texto).toContain("1 produto precisa de compra");
  });
  it("fora de linha não vai para o Full, nem na conta da loja nem sozinho", () => {
    const fora = new Set(["Garfo"]), r = responderReposicao(loja, null, fora);
    expect(r.fichas!.map((f) => f.nome)).toEqual(["Caneca - Full", "Tigela - Full"]);
    expect(r.texto).toMatch(/^Agende uma coleta hoje: 2 produtos, 250 unidades no total\..*\n\nFicaram fora da conta, por decisão do Cauã: Garfo\.$/);
    expect(responderReposicao(loja, [loja[3]], fora)).toMatchObject({ texto: "Este não se repõe pela regra:", fichas: [{ titulo: "Fale com o Cauã antes de mandar", grupo: "conferir", regra: "Este produto saiu de linha, por decisão do Cauã." }] });
  });
  it("vende pouco: por mês, e não 0 por dia", () => {
    expect(responderReposicao([no("Bule", 0, { porDia: 1 / 30 })], null).fichas![0].porque).toMatch(/^Vende 1 por mês\. Tem 0 un no Full: acabou\./);
  });
  it("de um produto só", () => {
    expect(responderReposicao(loja, [loja[0]]).texto).toBe("Folgado: não precisa mandar agora. Tem 400 un no Full, e dá para 80 dias. Agende quando chegar em 20 dias.");
    expect(responderReposicao(loja, [loja[2]])).toMatchObject({ fichas: [{ titulo: "Mande 150 un" }] });
    expect(responderReposicao(loja, [])).toMatchObject({ perguntarAoDono: true });
    expect(responderReposicao([], null).texto).toMatch(/^Não consegui ler/);
  });
});

it("lê o ritmo, tudo que está a caminho e o que já está separado", () => {
  const p = (id: string, mlb: string, canal: "full" | "agencias") => ({ id, name: canal === "full" ? "Caneca" : "Caneca Agências", grupo: "Caneca", mlbs: [mlb], canal, ativo: true, custo: 1, impostoPct: 4 });
  const [full] = montarEstoques({
    hoje: "2026-03-20", produtos: [p("f", "MLB1", "full"), p("a", "MLB2", "agencias")], naoLidos: [],
    anuncios: { MLB1: { available: 60, logistic: "fulfillment", status: "active" }, MLB2: { available: 90, logistic: "xd_drop_off", status: "active" } },
    vendas: { dias: 30, porProduto: { f: 60, a: 30 }, porMlb: { MLB1: 60, MLB2: 30 }, financeiro: {} },
    envios: [{ dia: "2026-03-25", emCasa: true, itens: [{ mlb: "MLB1", unidades: 40 }] }, { dia: "2026-03-22", itens: [{ mlb: "MLB1", unidades: 5 }] }],
  });
  expect(full.reposicao).toEqual({ porDia: 2, aCaminho: 45, emCasa: 90, separado: 40, porDiaEmCasa: 1 });
});
