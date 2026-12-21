import { describe, expect, it } from "vitest";
import type { Obrigacao, Recorrencia } from "../financeiro/modelo";
import { contasDosMeses, destinoDaConta, lerFinanceiro, montarDreReal, type EntradaDreReal } from "./dre-real";

const conta = (p: Partial<Obrigacao>): Obrigacao => ({
  id: "o1", descricao: "Conta", categoria: "Outros", favorecido: "", competencia: "2027-01", vencimento: "2027-01-10",
  centavos: 10_000, natureza: "despesa", baixas: [], ...p,
});
const rec = (p: Partial<Recorrencia>): Recorrencia => ({
  id: "r1", descricao: "Aluguel", categoria: "Estrutura", favorecido: "", centavos: 100_000, natureza: "despesa", diaVencimento: 10, desde: "2027-01", ...p,
});
const BASE: EntradaDreReal = {
  resultadoOperacional: 10_000, baseDoImposto: 50_000, impostoDoCadastro: 2_000, aliquota: 6, coletaFull: 300, ajusteDevolucoes: -200,
  custos: [], financeiro: null, juros: 0, principal: 0,
};

describe("destino de cada conta do Financeiro", () => {
  it("fixo da empresa vai pro grupo certo, inclusive pela descrição", () => {
    expect(destinoDaConta(conta({ categoria: "Equipe" }))).toEqual({ tipo: "fixo", grupo: "salarios" });
    expect(destinoDaConta(conta({ descricao: "Conta de luz", categoria: "Outros" }))).toEqual({ tipo: "fixo", grupo: "escritorio" });
    expect(destinoDaConta(conta({ descricao: "Cadeira", categoria: "Outros" }))).toEqual({ tipo: "fixo", grupo: "outras" });
  });
  it("estoque, retirada, equipamento e parcela de empréstimo não são despesa", () => {
    for (const p of [
      { natureza: "compra_estoque" as const, categoria: "Estoque" }, { natureza: "retirada" as const, categoria: "Retirada" },
      { descricao: "Empréstimo do banco" }, { descricao: "MacBook parcela" }, { categoria: "Ads" }, { categoria: "Impostos" },
    ]) expect(destinoDaConta(conta(p)).tipo).toBe("fora");
  });
  it("embalagem é custo da operação", () => expect(destinoDaConta(conta({ categoria: "Embalagens" })).tipo).toBe("operacao"));
});

describe("contas do mês", () => {
  it("recorrência sem conta gerada entra; com conta gerada não conta duas vezes", () => {
    const r = rec({});
    expect(contasDosMeses([], [r], ["2027-01"])).toHaveLength(1);
    const gerada = conta({ id: "rec_r1_2027-01", centavos: 120_000 });
    expect(contasDosMeses([gerada], [r], ["2027-01"]).map((c) => c.centavos)).toEqual([120_000]);
  });
  it("cancelada não entra, e a recorrência dela não a ressuscita", () => {
    expect(contasDosMeses([conta({ id: "rec_r1_2027-01", cancelada: true })], [rec({})], ["2027-01"])).toEqual([]);
  });
  it("antes do começo ou depois do fim, nada; e vale a competência, não o vencimento", () => {
    expect(contasDosMeses([], [rec({ ate: "2027-02" })], ["2026-12", "2027-03"])).toEqual([]);
    expect(contasDosMeses([conta({ vencimento: "2027-02-05" })], [], ["2027-02"])).toEqual([]);
  });
});

describe("montarDreReal", () => {
  it("troca o imposto do cadastro pelo real, sem descontar os dois", () => {
    const r = montarDreReal(BASE);
    expect(r.impostoReal).toBe(3_000);
    expect(r.ajusteImposto).toBe(1_000);
    expect(r.lucroOperacao).toBe(10_000 - 1_000 - 300 - 200);
  });
  it("sem alíquota, fica o imposto do cadastro", () => expect(montarDreReal({ ...BASE, aliquota: null }).ajusteImposto).toBe(0));
  it("fecha: operação menos os grupos e os juros dá a DRE Real", () => {
    const contas = [
      conta({ descricao: "Salário A", categoria: "Equipe", centavos: 100_000 }), conta({ descricao: "Aluguel", categoria: "Estrutura", centavos: 50_000 }),
      conta({ descricao: "Caixas", categoria: "Embalagens", centavos: 10_000 }), conta({ descricao: "Empréstimo", centavos: 90_000 }),
    ];
    const fin = lerFinanceiro(contas, [{ descricao: "Salário B", categoria: "Equipe", valor: 1_500, desde: "2027-01" }], ["2027-01"]);
    expect(fin.temEmprestimo).toBe(true);
    const r = montarDreReal({ ...BASE, financeiro: fin, juros: 200, principal: 700 });
    expect(r.embalagens).toBe(100);
    expect(r.lucroOperacao).toBe(8_400);
    expect(r.grupos.find((g) => g.id === "salarios")!.valor).toBe(2_500);
    expect(r.dreReal).toBe(8_400 - 2_500 - 500 - 200);
    expect(r.fora).toEqual([{ nome: "Empréstimo: parte da parcela que devolve o principal", valor: 700 }]);
  });
  it("a mesma conta em Custos e no Financeiro entra uma vez; valor diferente entra duas", () => {
    const fin = lerFinanceiro([conta({ descricao: "Contador", categoria: "Contador", centavos: 30_000 })], [], ["2027-01"]);
    const igual = montarDreReal({ ...BASE, financeiro: fin, custos: [{ nome: "Contabilidade", valor: 300, categoria: "contabilidade" }] });
    expect(igual.despesasFixas).toBe(300);
    expect(igual.grupos.find((g) => g.id === "contador")!.itens[0].juntou).toBe(true);
    const outra = montarDreReal({ ...BASE, financeiro: fin, custos: [{ nome: "Contabilidade", valor: 450, categoria: "contabilidade" }] });
    expect(outra.despesasFixas).toBe(750);
    expect(fin.itens[0].juntou).toBeUndefined();
  });
  it("custo do Full e frete de compra ficam na operação; retirada fica fora", () => {
    const r = montarDreReal({ ...BASE, custos: [
      { nome: "Armazenagem", valor: 80, categoria: "full" }, { nome: "Frete da compra", valor: 20, categoria: "logistica" }, { nome: "Retirada", valor: 999, categoria: "retirada" },
    ] });
    expect([r.custosFull, r.embalagens, r.despesasFixas]).toEqual([80, 20, 0]);
    expect(r.fora[0].valor).toBe(999);
  });
  it("salário em duas metades aparece uma vez por nome, e dois meses somam", () => {
    const fin = lerFinanceiro(contasDosMeses([], [rec({})], ["2027-01", "2027-02"]), [], ["2027-01", "2027-02"]);
    expect(fin.itens).toEqual([{ grupo: "escritorio", nome: "Aluguel", valor: 2_000, origem: "financeiro" }]);
  });
});
