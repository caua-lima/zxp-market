import { describe, expect, it } from "vitest";
import { contaNoPreco, decidirPromocoes, faixasQueDeixam, lerPromocoes, segurarPorEstoque, textoDasPromocoes, veredictoDaMargem, type AnuncioNaPromocao, type CustosNoPreco, type FichaDePromocao, type PromocaoLida } from "./promocoes";
import type { EstoqueNoCanal } from "./montar-ads";

/** Números inventados. */
const custos = (x: Partial<CustosNoPreco> = {}): CustosNoPreco => ({ comissao: 2.8, frete: 2.5, freteReal: true, custo: 10, impostoPct: 4, ...x });
const promo = (x: Partial<PromocaoLida> = {}): PromocaoLida => ({ id: "P1", tipo: "DEAL", nome: "Ofertas de março", situacao: "oferecida", preco: 20, maximo: null, minimo: null, ajudaDoML: 0, inicio: "", fim: "2026-03-31", ...x });
const conta = (margem: number, preco = 20, certa = true) => ({ preco, recebe: preco * 0.7, lucro: Math.round(preco * margem) / 100, margem, certa, partes: { tarifa: 2.8, envio: 2.5, custo: 10, imposto: 0.8 } });
const anuncio = (x: Partial<AnuncioNaPromocao> = {}): AnuncioNaPromocao => ({ mlb: "MLB1", nome: "Caneca - Full", produto: "Caneca", canal: "full", precoAtual: 22, hoje: conta(20, 22), valem: [{ de: 18.5, ate: null }], semCusto: false, promocoes: [], perguntado: null, ...x });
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
  it("os preços que deixam 10%, nos dois lados da virada do envio", () => {
    // Tarifa de 14%, imposto de 4%: preço × 0,72 = custo + frete.
    const em = (frete: (p: number) => number | null) => (preco: number) => custos({ comissao: preco * 0.14, frete: frete(preco) });
    expect(faixasQueDeixam(10, 10, 40, em(() => 2.5))).toEqual([{ de: 17.4, ate: null }]);
    // A R$ 79 o envio pula: de R$ 79 a R$ 86,60 não dá, e de R$ 76,40 a R$ 78,90 dá.
    expect(faixasQueDeixam(10, 40, 99.9, (preco) => custos({ custo: 46, comissao: preco * 0.14, frete: preco >= 79 ? 16.45 : 9 }))).toEqual([{ de: 86.7, ate: null }, { de: 76.4, ate: 78.9 }]);
    expect(faixasQueDeixam(10, 10, 12, em(() => 2.5))).toEqual([]);
    // Sem saber o envio da faixa de cima, não afirma "daí para cima".
    expect(faixasQueDeixam(10, 10, 30, em((p) => (p >= 29 ? null : 2.5)))).toEqual([{ de: 17.4, ate: 28.9 }]);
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
    expect(uma({ promocoes: [livre] })).toMatchObject({ grupo: "mexer", titulo: "Pode entrar de R$ 18,50 a R$ 19,00" });
    expect(uma({ promocoes: [{ ...livre, maximo: null }] })).toMatchObject({ grupo: "mexer", titulo: "Pode entrar com R$ 18,50 ou mais" });
    expect(uma({ promocoes: [{ ...livre, maximo: 17 }] }).grupo).toBe("deixar");
    const duas = { valem: [{ de: 85, ate: null }, { de: 71.9, ate: 78.9 }], promocoes: [{ ...livre, maximo: 82, minimo: 40 }] };
    expect(uma(duas)).toMatchObject({ titulo: "Pode entrar de R$ 71,90 a R$ 78,90" });
    expect(uma(duas).porque).toContain("Deixam 10% os preços de R$ 85,00 para cima, ou de R$ 71,90 a R$ 78,90, em que o envio é mais barato.");
  });
  it("já está numa boa: deixa, a não ser que outra pague mais com preço parecido", () => {
    const ativa = { ...promo({ situacao: "ativa", nome: "Atual" }), conta: conta(12, 20) };
    expect(uma({ promocoes: [ativa] })).toMatchObject({ grupo: "deixar", titulo: "Já está numa promoção boa" });
    expect(uma({ promocoes: [ativa, { ...promo({ nome: "Melhor" }), conta: conta(16, 19.3) }] })).toMatchObject({ grupo: "mexer", titulo: 'Dá para ganhar mais em "Melhor"' });
    expect(uma({ promocoes: [ativa, { ...promo({ nome: "Longe" }), conta: conta(20, 15) }] }).grupo).toBe("deixar");
  });
  it("já está numa boa, e o ML paga parte de outra bem mais barata: avisa, sem mudar a ordem", () => {
    const ativa = { ...promo({ situacao: "ativa", nome: "Atual" }), conta: conta(14, 20) }, outra = (x: object, margem: number, preco: number) => ({ ...promo({ nome: "Do ML", ajudaDoML: 1.5, ...x }), conta: conta(margem, preco) });
    const f = uma({ promocoes: [ativa, outra({}, 15.5, 17)] });
    expect([f.grupo, f.titulo, f.avisos.map((a) => a.replace(/\u00a0/g, " "))]).toEqual(["deixar", "Já está numa promoção boa", ['Em "Do ML" o preço cai para R$ 17,00 e sobra R$ 2,64 por venda, porque o Mercado Livre paga parte. Veja com o Cauã se vale trocar.']]);
    // Sem a ajuda, com preço parecido ou sobrando bem menos por venda, não fala.
    for (const x of [outra({ ajudaDoML: 0 }, 15.5, 17), outra({}, 14, 19.5), outra({}, 11, 17)]) expect(uma({ promocoes: [ativa, x] })).toMatchObject({ grupo: "deixar", avisos: [] });
  });
  it("ativa abaixo de 10%: é com o dono", () => {
    const f = uma({ promocoes: [{ ...promo({ situacao: "ativa" }), conta: conta(5, 17) }] });
    expect(f).toMatchObject({ grupo: "conferir", titulo: "A promoção ativa deixa menos de 10%" });
    expect(f.avisos[0]).toContain("Fale com o Cauã");
  });
  it("queima de estoque decidida pelo dono: não é problema", () => {
    const queima = "queima de preço e estoque";
    expect(uma({ queima, promocoes: [{ ...promo({ situacao: "ativa" }), conta: conta(5, 17) }] })).toMatchObject({ grupo: "deixar", titulo: "Está abaixo de 10% de propósito" });
    expect(uma({ queima, perguntado: conta(5) }).avisos[0]).toContain("quem decide é o Cauã");
  });
  it("tem preço e a conta não fechou: não diz que não vale", () => {
    expect(uma({ promocoes: [{ ...promo(), conta: null }] })).toMatchObject({ grupo: "conferir", titulo: "Não consegui fazer a conta" });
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

describe("o estoque antes da promoção", () => {
  const noCanal = (estoque: EstoqueNoCanal["estoque"], x: Partial<EstoqueNoCanal> = {}): EstoqueNoCanal => ({ produto: "Caneca", canal: "full", estoque, ...x });
  const curto = noCanal({ unidades: 6, dias: 3.2, chegando: { dia: "2026-03-28", unidades: 40 } });
  const texto = (f: FichaDePromocao) => `${f.titulo}. ${f.porque}`.replace(/\u00a0/g, " ");
  const ativa = { ...promo({ situacao: "ativa", nome: "Atual" }), conta: conta(12, 20) };
  it("está em promoção e o estoque acaba antes: sai e fica no preço cheio, com a conta dele", () => {
    const [f] = segurarPorEstoque(decidirPromocoes([anuncio({ precoAtual: 20, cheio: 30, noCheio: conta(35, 30), promocoes: [ativa] })]), [curto], "2026-03-20");
    expect(f).toMatchObject({ grupo: "mexer", tirar: true });
    expect(texto(f)).toBe('Tire da promoção e deixe no preço cheio. O estoque do Full dá para 3 dias (6 un) e a reposição só chega em 28/03. Hoje ele está em "Atual", a R$ 20,00. No preço cheio, R$ 30,00, sobram R$ 10,50 por venda, 35,0% de margem. Se não vender, o estoque dura até chegar mais.');
    expect(textoDasPromocoes([f], null)).toBe("O estoque está acabando: tire da promoção e deixe no preço cheio.");
    expect(textoDasPromocoes([f], 18)).toMatch(/^Não\. O estoque está acabando/);
  });
  it("vale mesmo com a promoção abaixo de 10% e sem o ML dizer qual é ela", () => {
    const fraca = decidirPromocoes([anuncio({ precoAtual: 17, cheio: 30, promocoes: [{ ...ativa, preco: 17, conta: conta(5, 17) }] }), anuncio({ mlb: "MLB2", nome: "Caneca 2 - Full", precoAtual: 20, cheio: 30, semLeitura: true })]);
    expect(fraca.map((f) => f.grupo)).toEqual(["conferir", "conferir"]);
    const depois = segurarPorEstoque(fraca, [curto], "2026-03-20");
    expect(depois.map((f) => [f.tirar, f.avisos.length])).toEqual([[true, 0], [true, 0]]);
    expect(texto(depois[1])).toContain("Hoje ele está em promoção, a R$ 20,00. O preço cheio é R$ 30,00.");
  });
  it("não está em promoção: não entra agora", () => {
    const [f] = segurarPorEstoque(decidirPromocoes([anuncio({ promocoes: [{ ...promo(), conta: conta(15) }] })]), [noCanal({ unidades: 6, dias: 3.2, chegando: null })], "2026-03-20");
    expect(f).toMatchObject({ grupo: "deixar", titulo: "Não entre agora" });
    expect(f.porque).toBe("O estoque do Full dá para 3 dias (6 un) e não vi nada a caminho. Promoção vende mais rápido, e ele acaba antes. Deixe no preço cheio até chegar mais.");
  });
  it("com estoque, com reposição a tempo, em outro canal ou em queima do dono, segue como estava", () => {
    const entra = decidirPromocoes([anuncio({ promocoes: [{ ...promo(), conta: conta(15) }] })]), esta = decidirPromocoes([anuncio({ precoAtual: 20, cheio: 30, promocoes: [ativa] })]);
    for (const e of [noCanal({ unidades: 60, dias: 30, chegando: null }), noCanal({ unidades: 6, dias: 3.2, chegando: { dia: "2026-03-22", unidades: 40 } }), { ...curto, canal: "agencias" as const }, noCanal(null)]) {
      expect(segurarPorEstoque(entra, [e], "2026-03-20")).toEqual(entra);
      expect(segurarPorEstoque(esta, [e], "2026-03-20")).toEqual(esta);
    }
    expect(segurarPorEstoque(esta, [{ ...curto, queima: "queima" }], "2026-03-20")).toEqual(esta);
  });
});

describe("a frase de cima", () => {
  const f = (grupo: "mexer" | "deixar" | "conferir", nome: string): FichaDePromocao => ({ id: nome, nome, produto: nome, canal: null, titulo: nome, porque: "", regra: "", avisos: [], grupo });
  it("um anúncio, vários, e a lista toda", () => {
    expect(textoDasPromocoes([f("mexer", "a")], 20)).toBe("Pode entrar.");
    expect(textoDasPromocoes([f("deixar", "a")], 20)).toBe("Não entre.");
    expect(textoDasPromocoes([f("mexer", "a"), f("deixar", "b")], 20)).toBe("Depende do anúncio. Veja cada um:");
    expect(textoDasPromocoes([f("mexer", "a"), f("deixar", "b"), f("deixar", "c")], null)).toBe("1 anúncio pode entrar em promoção e 2 para deixar como está.");
    expect(textoDasPromocoes([], 20)).toBe("Não achei anúncio ativo deste produto.");
    expect(textoDasPromocoes([{ ...f("mexer", "a"), tirar: true }, f("mexer", "b"), f("deixar", "c")], null)).toBe("1 para tirar da promoção, porque o estoque está acabando. 1 anúncio pode entrar em promoção e 1 para deixar como está.");
  });
});
