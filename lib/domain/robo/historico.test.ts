import { describe, expect, it } from "vitest";
import { somarDias } from "../periodos";
import type { DiaDoAds } from "./diario";
import { diagnosticar, entregaDoRoas, mesDaLoja, faixaDe, fasesDe, indexar, janelaDe, margemNormal, medir, padraoDeSubir, precosCheios, resumirHistorico, ritmoDeSubir, roasPara, valorNoDia, vereditoDe, type Dias, type Janela } from "./historico";
import type { Mudanca } from "./mudancas";

/** Uma loja inventada: a campanha "c1" anuncia MLB1 (produto p1), que vende a R$ 20 com 15% antes do Ads. */
type Ajuste = { gasto?: number; cliques?: number; un?: number; preco?: number; margem?: number; semAds?: boolean; organicas?: number };
const COMECO = "2030-01-01";
function loja(quantos: number, ajuste: (i: number) => Ajuste = () => ({})): Dias {
  const dias: Record<string, DiaDoAds> = {};
  for (let i = 0; i < quantos; i++) {
    const { gasto = 10, cliques = 40, un = 5, preco = 20, margem = 0.15, semAds, organicas = 0 } = ajuste(i), venda = un * preco, total = (un + organicas) * preco;
    dias[somarDias(COMECO, i)] = { em: 1, c: semAds ? {} : { c1: [gasto, cliques, 1000, venda, un, venda, un] }, a: semAds ? {} : { MLB1: ["c1", gasto, venda] }, v: total ? { MLB1: [total, total * margem, un + organicas, "p1"] } : {}, f: {}, ...(semAds ? { semAds: true as const } : {}) };
  }
  return dias;
}
const dia = (i: number) => somarDias(COMECO, i);
const mudou = (i: number, de: number, para: number, campo: Mudanca["campo"] = "roas"): Mudanca => ({ id: `${campo}${i}`, campanha: "c1", nome: "Chá - Full", em: Date.parse(`${dia(i)}T20:00:00Z`), dia: dia(i), campo, de, para });
const j = (o: Partial<Janela>): Janela => ({ dias: 5, gasto: 50, cliques: 100, venda: 500, unidades: 25, produto: 15, lucro: 25, margem: 5, ...o });

describe("a conta de um período", () => {
  it("é a do painel: venda direta vezes a margem do produto, menos o gasto", () => {
    expect(janelaDe(indexar(loja(5)), "c1", dia(0), dia(4))).toEqual({ dias: 5, gasto: 50, cliques: 200, venda: 500, unidades: 25, produto: 15, lucro: 25, margem: 5 });
  });
  it("a venda de fora do Ads muda a margem do produto, nunca entra na venda", () => {
    expect(janelaDe(indexar(loja(5, () => ({ organicas: 20 }))), "c1", dia(0), dia(4))).toMatchObject({ venda: 500, unidades: 25 });
  });
  it("gastou e não vendeu: o prejuízo é o gasto, e a margem não existe", () => {
    expect(janelaDe(indexar(loja(5, () => ({ un: 0 }))), "c1", dia(0), dia(4))).toMatchObject({ venda: 0, lucro: -50, margem: null });
  });
  it("sem o custo do produto não inventa lucro, e dia sem Ads não conta como dia", () => {
    const dias = loja(5, (i) => ({ semAds: i < 2 }));
    expect(janelaDe(indexar(dias), "c1", dia(0), dia(4)).dias).toBe(3);
    for (const d of Object.values(dias)) if (d.v.MLB1) d.v.MLB1[3] = "";
    expect(janelaDe(indexar(dias), "c1", dia(0), dia(4))).toMatchObject({ lucro: null, margem: null });
  });
});

describe("deu certo ou não", () => {
  const antes = j({ margem: 2, lucro: 10 });
  it("a margem subiu e o lucro por dia não caiu", () => { expect(vereditoDe(antes, j({ margem: 8, lucro: 12 }))).toBe("certo"); });
  it("margem maior com lucro menor não é acerto", () => { expect(vereditoDe(antes, j({ margem: 8, lucro: 3 }))).toBe("meio"); });
  it("a margem caiu junto com o lucro", () => { expect(vereditoDe(antes, j({ margem: -4, lucro: -9 }))).toBe("nao"); });
  it("parou de vender depois: não deu certo, mesmo sem margem para comparar", () => { expect(vereditoDe(antes, j({ venda: 0, unidades: 0, margem: null, lucro: -20 }))).toBe("nao"); });
  it("não vendia e passou a vender", () => { expect(vereditoDe(j({ venda: 0, unidades: 0, margem: null, lucro: -20 }), j({ margem: 3, lucro: 9 }))).toBe("certo"); });
  it("com pouca venda não diz nada", () => { expect(vereditoDe(j({ unidades: 2 }), j({ unidades: 3, margem: 30, lucro: 40 }))).toBe("poucas"); });
  it("campanha que não gastava antes não tem com o que comparar", () => { expect(vereditoDe(j({ gasto: 0 }), j({}))).toBe("sem_base"); });
});

describe("cada mudança", () => {
  // ROAS subiu no dia 10: o gasto cai pela metade e a venda fica igual.
  const x = indexar(loja(30, (i) => (i > 10 ? { gasto: 5 } : { gasto: 20 })));
  it("compara os 5 dias de cada lado, sem o dia da mudança", () => {
    const [m] = medir(x, [mudou(10, 12, 14)], dia(30));
    expect(m).toMatchObject({ veredito: "certo", fecha: dia(15) });
    expect([m.antes.gasto, m.depois.gasto]).toEqual([100, 25]);
  });
  it("antes de fechar os 5 dias, ainda é cedo", () => {
    expect(medir(x, [mudou(10, 12, 14)], dia(15))[0].veredito).toBe("cedo");
    expect(medir(x, [mudou(10, 12, 14)], dia(16))[0].veredito).toBe("certo");
  });
  it("mexeu de novo antes dos 5 dias: avisa que o depois é das duas", () => {
    const [a, b] = medir(x, [mudou(10, 12, 14), mudou(12, 14, 15)], dia(30));
    expect([a.junto, b.junto]).toEqual([true, undefined]);
  });
});

describe("o padrão de subir o ROAS", () => {
  it("separa pela margem de antes, e põe do lado o que acontece sem mexer", () => {
    const x = indexar(loja(60, (i) => (i > 40 ? { gasto: 5 } : { gasto: 20 }))), hoje = dia(60), f = padraoDeSubir(x, medir(x, [mudou(40, 12, 14)], hoje), hoje);
    // R$ 20 de gasto em R$ 100 de venda, com 15% de margem: −5%.
    const grande = f.find((q) => q.id === "prejuizo")!;
    expect(grande).toMatchObject({ vezes: 1, medidas: 1, certo: 1, nao: 0 });
    expect([grande.antes.margem, grande.depois.margem]).toEqual([-5, 10]);
    expect(grande.parada!.depois.margem).toBe(-5);
    expect(f.find((q) => q.id === "boa")!.vezes).toBe(0);
  });
  it("as faixas são as do dono: até 6% é pouca, acima é boa", () => {
    expect([-8, -5, -0.1, 0, 0.1, 6, 6.1].map((margem) => faixaDe({ margem, venda: 1 }))).toEqual(["prejuizo", "prejuizo", "zero", "zero", "pouca", "pouca", "boa"]);
    expect(faixaDe({ margem: null, venda: 0 })).toBe("sem_venda");
  });
});

describe("quanto tempo leva", () => {
  // Subiu no dia 10. Nos dois primeiros dias piora, e do 3º em diante melhora.
  const x = indexar(loja(30, (i) => (i === 11 || i === 12 ? { gasto: 30 } : i > 12 ? { gasto: 5 } : { gasto: 10 })));
  it("mostra a margem de antes e de cada trecho depois", () => {
    expect(ritmoDeSubir(x, medir(x, [mudou(10, 12, 14)], dia(30)), dia(30)).map((t) => [t.de, t.ate, t.vezes, t.margem])).toEqual([[0, 0, 1, 5], [1, 2, 1, -15], [3, 5, 1, 10], [6, 7, 1, 10], [8, 10, 1, 10]]);
  });
  it("para na mudança seguinte, para não medir as duas juntas", () => {
    expect(ritmoDeSubir(x, medir(x, [mudou(10, 12, 14), mudou(16, 14, 15)], dia(18)), dia(18)).map((t) => t.vezes)).toEqual([2, 1, 1, 0, 0]);
  });
});

describe("a conta do ROAS", () => {
  const m = [mudou(10, 10, 12), mudou(20, 12, 16)];
  it("sabe que ROAS valia em cada dia, e no dia da mudança não escolhe", () => {
    expect([5, 10, 15, 20, 25].map((i) => valorNoDia(m, 16, dia(i)))).toEqual([10, null, 12, null, 16]);
    expect(valorNoDia([], 13, dia(3))).toBe(13);
    expect(valorNoDia([], null, dia(3))).toBeNull();
  });
  it("mede quanto do objetivo a venda direta entrega", () => {
    // Venda de 100 por dia com gasto de 10 é ROAS 10. Com objetivo 16, são 62,5%.
    expect(entregaDoRoas(indexar(loja(40)), [], { c1: { roas: 16, verba: 30 } }, dia(40))).toBeCloseTo(0.63, 2);
    expect(entregaDoRoas(indexar(loja(3)), [], { c1: { roas: 16, verba: 30 } }, dia(3))).toBeNull();
  });
  it("vai e volta entre ROAS e margem", () => {
    expect(margemNormal(15, 16, 0.625)).toBeCloseTo(5, 5);
    expect(roasPara(15, 5, 0.625)).toBeCloseTo(16, 5);
    // Produto com 8% de margem não chega a 10% com ROAS nenhum.
    expect(roasPara(8, 10, 0.625)).toBeNull();
  });
});

describe("cada campanha", () => {
  it("divide a vida dela em fases de mesmo ROAS e acha a melhor", () => {
    const x = indexar(loja(40, (i) => (i > 20 ? { gasto: 5 } : { gasto: 12 }))), f = fasesDe(x, "c1", [mudou(20, 10, 14)], 14, dia(40));
    expect(f.map((q) => [q.roas, q.de, q.ate, q.j.margem])).toEqual([[10, dia(0), dia(19), 3], [14, dia(21), dia(39), 10]]);
    const r = resumirHistorico({ dias: x.dias, mudancas: [mudou(20, 10, 14)], agora: { c1: { roas: 14, verba: 30, nome: "Chá - Full" } }, hoje: dia(40) })!;
    expect(r.campanhas.c1.melhor?.roas).toBe(14);
    expect(r).toMatchObject({ de: dia(0), ate: dia(39), verbaNoLimite: { dias: 0, total: 40 } });
    expect(r.meses.map((q) => q.mes)).toEqual(["2030-01", "2030-02"]);
  });
  it("conta os dias em que a verba foi o limite, com a verba daquele dia", () => {
    const x = loja(20, () => ({ gasto: 19 })), r = resumirHistorico({ dias: x, mudancas: [mudou(10, 30, 20, "verba")], agora: { c1: { roas: 14, verba: 20 } }, hoje: dia(20) })!;
    // 10 dias com verba 30 (63%), o dia da mudança de fora, 9 dias com verba 20 (95%).
    expect(r.verbaNoLimite).toEqual({ dias: 9, total: 19 });
  });
  it("quanto o produto deixa sai dos últimos 7 dias, e dos 15 quando nada vendeu na semana", () => {
    const recente = (dias: Dias) => resumirHistorico({ dias, mudancas: [], agora: { c1: { roas: 14, verba: 30 } }, hoje: dia(30) })!.campanhas.c1.recente;
    // A margem do produto caiu de 15% para 11% na última semana: é a de agora que vale.
    expect(recente(loja(30, (i) => (i >= 23 ? { margem: 0.11 } : {})))).toMatchObject({ dias: 7, produto: 11 });
    expect(recente(loja(30, (i) => (i >= 23 ? { un: 0 } : {})))).toMatchObject({ dias: 15, produto: 15 });
  });
  it("sem nenhum dia de Ads não há histórico", () => { expect(resumirHistorico({ dias: loja(5, () => ({ semAds: true })), mudancas: [], agora: {}, hoje: dia(5) })).toBeNull(); });
});

describe("por que a margem mudou", () => {
  it("a conversão caiu depois que o preço subiu, e não foi azar", () => {
    const x = indexar(loja(20, (i) => (i >= 15 ? { un: 2, preco: 22, cliques: 50 } : { un: 8, cliques: 50 }))), d = diagnosticar(x, "c1", dia(20))!;
    expect(d.conversao).toBe("caiu");
    expect(d.preco).toEqual({ de: 20, para: 22, desde: dia(15) });
    // Com o preço novo, a margem nova é do preço: não acusa o custo.
    expect(d.produto).toBeNull();
    expect(d.efeitos.conversao).toBeLessThan(-10);
    // As quatro partes somam a mudança inteira da margem.
    const soma = d.efeitos.produto + d.efeitos.clique + d.efeitos.conversao + d.efeitos.preco;
    expect(soma).toBeCloseTo(d.agora.margem! - d.antes.margem!, 1);
  });
  it("o mesmo preço passou a deixar menos: é custo, tarifa ou frete, e diz desde quando", () => {
    expect(diagnosticar(indexar(loja(20, (i) => ({ margem: i >= 13 ? 0.1 : 0.16 }))), "c1", dia(20))).toMatchObject({ preco: null, produto: { de: 16, para: 10, desde: dia(13) } });
    expect(diagnosticar(indexar(loja(20, (i) => ({ margem: i >= 13 ? 0.14 : 0.16 }))), "c1", dia(20))!.produto).toBeNull();
  });
  it("uma venda a menos em poucos cliques é acaso", () => {
    expect(diagnosticar(indexar(loja(20, (i) => ({ cliques: 10, un: i === 19 ? 0 : 1 }))), "c1", dia(20))!.conversao).toBeNull();
  });
  it("sem venda bastante antes, não diagnostica", () => { expect(diagnosticar(indexar(loja(20, () => ({ un: 0 }))), "c1", dia(20))).toBeNull(); });
});

describe("o mês da loja", () => {
  it("conta também o anúncio de campanha apagada, que some da lista de campanhas", () => {
    const dias = loja(10);
    // A outra campanha foi apagada: o anúncio dela ainda aparece, e a campanha não.
    for (const d of Object.values(dias)) { d.a.MLB9 = ["apagada", 10, 40]; d.v.MLB9 = [40, 8, 2, "p9"]; }
    expect(mesDaLoja(indexar(dias), "2030-01", dia(10))).toEqual({ mes: "2030-01", dias: 10, gasto: 200, venda: 1400, lucro: 30, margem: 2.14 });
  });
  it("venda sem custo cadastrado fica de fora, e gasto sem venda é prejuízo", () => {
    const dias = loja(4);
    for (const d of Object.values(dias)) { d.a.SEMCUSTO = ["c1", 5, 50]; d.v.SEMCUSTO = [50, 50, 1, ""]; d.a.PARADO = ["c1", 1, 0]; }
    expect(mesDaLoja(indexar(dias), "2030-01", dia(4))).toMatchObject({ gasto: 44, venda: 400, lucro: 16 });
  });
});

describe("preço cheio com o estoque acabando", () => {
  it("acha os poucos dias fora da promoção e quanto cada unidade deixou", () => {
    const x = indexar(loja(20, (i) => (i === 12 || i === 13 ? { un: 2, preco: 35, margem: 0.4 } : i > 13 ? { un: 0 } : {}))), [e, ...resto] = precosCheios(x);
    expect(resto).toEqual([]);
    expect(e).toMatchObject({ mlb: "MLB1", campanha: "c1", de: dia(12), ate: dia(13), precoAntes: 20, preco: 35, dias: 2, unidades: 4, porUnidade: 14, porUnidadeAntes: 3, margem: 40, margemAntes: 15 });
  });
  it("com o Ads ligado dos dois lados, mostra também o que a venda do clique deixou", () => {
    const x = indexar(loja(20, (i) => (i === 12 || i === 13 ? { un: 2, preco: 35, margem: 0.4 } : i > 13 ? { un: 0 } : {})));
    // Antes: 7 dias de R$ 100 com 15%, menos R$ 10 por dia. Cheio: 2 dias de R$ 70 com 40%, menos R$ 10 por dia.
    expect(precosCheios(x)[0].clique).toEqual({ antes: { gasto: 70, venda: 700, lucro: 35 }, cheio: { gasto: 20, venda: 140, lucro: 36 } });
    const sem = indexar(loja(20, (i) => (i === 12 || i === 13 ? { un: 2, preco: 35, margem: 0.4, gasto: 0 } : i > 13 ? { un: 0 } : {})));
    expect(precosCheios(sem)[0].clique).toBeUndefined();
  });
  it("preço novo que ficou não é preço cheio de fim de estoque", () => { expect(precosCheios(indexar(loja(30, (i) => (i >= 12 ? { preco: 35, margem: 0.4 } : {}))))).toEqual([]); });
});
