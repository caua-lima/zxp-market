import { describe, expect, it } from "vitest";
import { contaNoPreco, decidirPromocoes, lerPromocoes, menorPrecoQueDeixa, textoDasPromocoes, veredictoDaMargem, type AnuncioNaPromocao, type CustosNoPreco, type PromocaoLida } from "./promocoes";

/** Números inventados. */
const custos = (x: Partial<CustosNoPreco> = {}): CustosNoPreco => ({ comissao: 2.8, frete: 2.5, freteReal: true, custo: 10, impostoPct: 4, ...x });
const promo = (x: Partial<PromocaoLida> = {}): PromocaoLida => ({ id: "P1", tipo: "DEAL", nome: "Ofertas de março", situacao: "oferecida", preco: 20, maximo: null, minimo: null, ajudaDoML: 0, inicio: "", fim: "2026-03-31", ...x });
const conta = (margem: number, preco = 20, certa = true) => ({ preco, recebe: preco * 0.7, lucro: Math.round(preco * margem) / 100, margem, certa, partes: { tarifa: 2.8, envio: 2.5, custo: 10, imposto: 0.8 } });
const anuncio = (x: Partial<AnuncioNaPromocao> = {}): AnuncioNaPromocao => ({ mlb: "MLB1", nome: "Caneca - Full", canal: "full", precoAtual: 22, hoje: conta(20, 22), menorPreco: 18.5, semCusto: false, promocoes: [], perguntado: null, ...x });
const uma = (x: Partial<AnuncioNaPromocao>) => decidirPromocoes([anuncio(x)])[0];

describe("a conta da promoção", () => {
  it("preço menos tarifa, frete, custo e imposto", () => {
    expect(contaNoPreco(20, custos())).toEqual({ preco: 20, recebe: 14.7, lucro: 3.9, margem: expect.closeTo(19.5, 5), certa: true, partes: { tarifa: 2.8, envio: 2.5, custo: 10, imposto: 0.8 } });
  });
  it("a ajuda do Mercado Livre diminui a tarifa, e só até zerar", () => {
    expect(contaNoPreco(20, custos(), 1)!.recebe).toBe(15.7);
    expect(contaNoPreco(20, custos(), 50)!.recebe).toBe(17.5);
  });
  it("sem custo ou sem frete, não inventa", () => {
    expect(contaNoPreco(20, custos({ custo: 0 }))).toBeNull();
    expect(contaNoPreco(20, custos({ frete: null }))).toBeNull();
  });
  it("o menor preço que deixa 10%, sem cair na faixa em que o frete sobe", () => {
    // Tarifa de 14%, imposto de 4%: preço × 0,72 = custo + frete.
    const em = (frete: (p: number) => number) => (preco: number) => custos({ comissao: preco * 0.14, frete: frete(preco) });
    expect(menorPrecoQueDeixa(10, 40, em(() => 2.5))).toBe(17.4);
    // A R$ 15 o frete barato faria dar 10%, mas de R$ 15,10 a R$ 18 não dá: vale o de cima.
    expect(menorPrecoQueDeixa(10, 40, em((p) => (p <= 15 ? 0.5 : 3)))).toBe(18.1);
    expect(menorPrecoQueDeixa(10, 12, em(() => 2.5))).toBeNull();
  });
  it("vale o número com uma casa, e estimativa perto dos 10% não vira certeza", () => {
    expect(veredictoDaMargem(conta(9.96))).toBe("pode");
    expect(veredictoDaMargem(conta(9.94))).toBe("nao");
    expect(veredictoDaMargem(conta(10.8, 20, false))).toBe("limite");
    expect(veredictoDaMargem(conta(12, 20, false))).toBe("pode");
  });
});

describe("a resposta do Mercado Livre", () => {
  it("lê o que está ativo, programado e oferecido, e deixa cupom de fora", () => {
    const l = lerPromocoes([
      { id: "P-1", type: "SMART", status: "candidate", price: 18.9, original_price: 21, meli_percentage: 5, seller_percentage: 5, name: "Ofertas", start_date: "2026-03-20T00:00:00", finish_date: "2026-03-31T23:59:59" },
      { type: "PRICE_DISCOUNT", status: "started", price: 19.9, original_price: 21 },
      { id: "L", type: "LIGHTNING", status: "candidate", price: 0, original_price: 21, min_discounted_price: 5, max_discounted_price: 19 },
      { id: "C-1", type: "SELLER_COUPON_CAMPAIGN", status: "started" }, { id: "x", type: "DEAL", status: "finished", price: 10 },
    ]);
    expect(l.map((p) => [p.tipo, p.situacao, p.preco])).toEqual([["SMART", "oferecida", 18.9], ["PRICE_DISCOUNT", "ativa", 19.9], ["LIGHTNING", "oferecida", null]]);
    expect(l[0]).toMatchObject({ ajudaDoML: 1.05, inicio: "2026-03-20", fim: "2026-03-31" });
    expect(l[1].nome).toBe("Desconto próprio");
    expect(l[2].maximo).toBe(19);
    expect(lerPromocoes({ error: "x" })).toEqual([]);
  });
});

describe("entrar ou não", () => {
  it("com o preço perguntado", () => {
    expect(uma({ perguntado: conta(12) })).toMatchObject({ grupo: "mexer", titulo: "Pode entrar a R$ 20,00" });
    const nao = uma({ perguntado: conta(7) });
    expect(nao).toMatchObject({ grupo: "deixar", titulo: "Não entre a R$ 20,00" });
    expect(nao.porque).toContain("O menor preço que deixa 10% é R$ 18,50.");
    expect(uma({ perguntado: conta(10.5, 20, false) })).toMatchObject({ grupo: "conferir" });
    expect(uma({ perguntado: conta(12), promocaoPerguntada: "Ofertas de março" }).porque).toMatch(/^É a "Ofertas de março"\./);
  });
  it("escolhe a oferta que deixa mais, entre as que passam de 10%", () => {
    const f = uma({ promocoes: [{ ...promo({ nome: "A" }), conta: conta(11, 19) }, { ...promo({ nome: "B" }), conta: conta(13, 20) }, { ...promo({ nome: "C" }), conta: conta(4, 21) }] });
    expect(f).toMatchObject({ grupo: "mexer", titulo: 'Pode entrar em "B"' });
    expect(f.porque).toContain("Das 3 ofertas, é a que deixa mais.");
  });
  it("nenhuma passa", () => {
    expect(uma({ promocoes: [{ ...promo(), conta: conta(6) }] })).toMatchObject({ grupo: "deixar", titulo: "Não entre na que o ML oferece" });
  });
  it("a loja escolhe o preço: diz o mínimo, se o ML aceita", () => {
    const livre = { ...promo({ preco: null, maximo: 19, nome: "Oferta relâmpago" }), conta: null };
    expect(uma({ promocoes: [livre] })).toMatchObject({ grupo: "mexer", titulo: "Pode entrar com R$ 18,50 ou mais" });
    expect(uma({ promocoes: [{ ...livre, maximo: 17 }] }).grupo).toBe("deixar");
  });
  it("já está numa boa: deixa, a não ser que outra pague mais com preço parecido", () => {
    const ativa = { ...promo({ situacao: "ativa", nome: "Atual" }), conta: conta(12, 20) };
    expect(uma({ promocoes: [ativa] })).toMatchObject({ grupo: "deixar", titulo: "Já está numa promoção boa" });
    expect(uma({ promocoes: [ativa, { ...promo({ nome: "Melhor" }), conta: conta(16, 19.3) }] })).toMatchObject({ grupo: "mexer", titulo: 'Dá para ganhar mais em "Melhor"' });
    expect(uma({ promocoes: [ativa, { ...promo({ nome: "Longe" }), conta: conta(20, 15) }] }).grupo).toBe("deixar");
  });
  it("ativa abaixo de 10%: é com o dono", () => {
    const f = uma({ promocoes: [{ ...promo({ situacao: "ativa" }), conta: conta(5, 17) }] });
    expect(f).toMatchObject({ grupo: "conferir", titulo: "A promoção ativa deixa menos de 10%" });
    expect(f.avisos[0]).toContain("Fale com o Cauã");
  });
  it("sem custo", () => expect(uma({ semCusto: true }).titulo).toBe("Falta o custo do produto"));
  it("sem resposta do ML não diz que não tem promoção", () => {
    expect(uma({ semLeitura: true })).toMatchObject({ grupo: "conferir", titulo: "O Mercado Livre não respondeu as promoções dele" });
    expect(uma({ semLeitura: true, perguntado: conta(12) })).toMatchObject({ grupo: "mexer" });
  });
  it("mostra a conta de cada promoção, da que deixa mais para a que deixa menos", () => {
    const f = uma({ perguntado: conta(12, 20), promocaoPerguntada: "B", promocoes: [{ ...promo({ nome: "A" }), conta: conta(4, 19) }, { ...promo({ nome: "B" }), conta: conta(12, 20) }, { ...promo({ nome: "C" }), conta: conta(15, 21) }] });
    expect(f.contas!.map((c) => [c.nome, c.situacao, c.veredicto])).toEqual([["B", "perguntada", "pode"], ["C", "oferecida", "pode"], ["A", "oferecida", "nao"]]);
  });
  it("dois anúncios do mesmo produto: junta se a resposta é igual, e numera se não é", () => {
    const igual = decidirPromocoes([anuncio({ mlb: "MLB1", perguntado: conta(12) }), anuncio({ mlb: "MLB2", perguntado: conta(12) })]);
    expect(igual.map((f) => f.nome)).toEqual(["Caneca - Full"]);
    const diferente = decidirPromocoes([anuncio({ mlb: "MLB1", perguntado: conta(12) }), anuncio({ mlb: "MLB2", perguntado: conta(3) })]);
    expect(diferente.map((f) => f.nome)).toEqual(["Caneca - Full (anúncio #1)", "Caneca - Full (anúncio #2)"]);
  });
});

describe("a frase de cima", () => {
  const f = (grupo: "mexer" | "deixar" | "conferir", nome: string) => ({ id: nome, nome, titulo: nome, porque: "", regra: "", avisos: [], grupo });
  it("um anúncio, vários, e a lista toda", () => {
    expect(textoDasPromocoes([f("mexer", "a")], 20)).toBe("Pode entrar.");
    expect(textoDasPromocoes([f("deixar", "a")], 20)).toBe("Não entre.");
    expect(textoDasPromocoes([f("mexer", "a"), f("deixar", "b")], 20)).toBe("Depende do anúncio. Veja cada um:");
    expect(textoDasPromocoes([f("mexer", "a"), f("deixar", "b"), f("deixar", "c")], null)).toBe("1 anúncio pode entrar em promoção e 2 para deixar como está.");
    expect(textoDasPromocoes([], 20)).toBe("Não achei anúncio ativo deste produto.");
  });
});
