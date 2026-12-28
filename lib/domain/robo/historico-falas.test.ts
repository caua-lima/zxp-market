import { describe, expect, it } from "vitest";
import type { ComAjuda, Faixa, HistoricoDaCampanha, Janela, MudancaMedida, ResumoDoHistorico } from "./historico";
import { contaDoRoas, efeitoDaFaixa, demoraParaAparecer, falaDaConta, falaDaFaixa, falaDasAjudas, falaDoCliqueNoCheio, falaDoMotivo, licoesDoHistorico, resultadoDa, resumoDasAjudas, resumoDosCheios, tarifaDaFase, tomDaFaixa } from "./historico-falas";

/** Tudo inventado: os números daqui não são de loja nenhuma. */
const j = (o: Partial<Janela> = {}): Janela => ({ dias: 5, gasto: 50, cliques: 100, venda: 500, unidades: 25, produto: 15, lucro: 25, margem: 5, ...o });
const faixa = (o: Partial<Faixa>): Faixa => ({ id: "boa", vezes: 10, medidas: 10, certo: 0, nao: 8, antes: j({ margem: 8, lucro: 40 }), depois: j({ margem: 2, lucro: 10 }), parada: null, ...o });
const nbsp = (t: string) => t.replace(/\u00a0/g, " ");
const camp = (o: Partial<HistoricoDaCampanha> = {}): HistoricoDaCampanha => ({ nome: "Chá - Full", fases: [], melhor: null, recente: j({ produto: 16 }), diagnostico: null, ...o });
const resumo = (o: Partial<ResumoDoHistorico> = {}): ResumoDoHistorico => ({
  de: "2030-01-01", ate: "2030-03-01", entrega: 0.625, mudancas: [], ritmo: [], verbaNoLimite: { dias: 0, total: 0 }, campanhas: { c1: camp() }, cheios: [], ajudas: [], meses: [],
  subir: (["prejuizo", "zero", "pouca", "boa", "sem_venda"] as const).map((id) => faixa({ id, vezes: 0, medidas: 0, certo: 0, nao: 0 })), ...o,
});

describe("subir o ROAS, por faixa", () => {
  it("conta as vezes, sem dizer que \"deu certo em 0\"", () => {
    expect(falaDaFaixa(faixa({ id: "pouca", certo: 9, medidas: 20 }))).toBe("Com margem de 0% a 6%, subir o ROAS deu certo em 9 de 20 vezes.");
    expect(falaDaFaixa(faixa({}))).toBe("Com margem acima de 6%, subir o ROAS não deu certo em nenhuma das 10 vezes.");
    expect(falaDaFaixa(faixa({ id: "sem_venda", vezes: 3, medidas: 0 }))).toBe("Sem nenhuma venda, o ROAS subiu 3 vezes, mas não dá para dizer se deu certo.");
  });
  it("mostra o que aconteceu sem mexer, para não dar crédito demais à mudança", () => {
    expect(nbsp(efeitoDaFaixa(faixa({ parada: { vezes: 9, antes: j({ margem: 8 }), depois: j({ margem: 7 }) } })))).toBe("A margem foi de 8,0% para 2,0%, e o lucro de cada campanha de R$ 8,00 para R$ 2,00 por dia. Sem mexer, a margem foi de 8,0% para 7,0%.");
  });
  it("com poucos casos não chama de padrão", () => {
    expect([{ certo: 3, medidas: 3 }, { certo: 7, medidas: 10 }, { certo: 5, medidas: 10 }, { certo: 1, medidas: 10 }].map(tomDaFaixa)).toEqual(["pouco", "bom", "meio", "ruim"]);
  });
});

describe("o resultado de uma mudança", () => {
  const m = (o: Partial<MudancaMedida>): MudancaMedida => ({ id: "x", campanha: "c1", nome: "Chá - Full", em: 0, dia: "2030-01-10", campo: "roas", de: 12, para: 14, antes: j({ margem: -4, lucro: -20 }), depois: j({ margem: 3, lucro: 15 }), veredito: "certo", fecha: "2030-01-15", ...o });
  it("diz a margem e o lucro por dia, antes e depois", () => {
    const r = resultadoDa(m({}));
    expect([r.palavra, nbsp(r.texto)]).toEqual(["Deu certo", "Margem: −4,0% → 3,0%. Lucro por dia: −R$ 4,00 → R$ 3,00."]);
  });
  it("separa margem que subiu com lucro menor do contrário", () => {
    expect(resultadoDa(m({ veredito: "meio", antes: j({ lucro: 40 }), depois: j({ lucro: 10 }) })).palavra).toBe("Margem subiu, lucro caiu");
    expect(resultadoDa(m({ veredito: "meio", antes: j({ lucro: 10 }), depois: j({ lucro: 40 }) })).palavra).toBe("Lucro subiu, margem não");
  });
  it("a tarifa ou o custo mudou no meio: mostra a margem de verdade e a de sem isso", () => {
    const antes = j({ margem: -4, lucro: -20, produto: 16, tarifa: 4 }), depois = j({ margem: -9, lucro: -45, produto: 6, tarifa: 14 }), clique = j({ margem: 1, lucro: 5, produto: 16 });
    const r = resultadoDa(m({ antes, depois, clique }));
    expect([r.palavra, nbsp(r.texto)]).toEqual(["Deu certo", "Margem: −4,0% → −9,0%. Lucro por dia: −R$ 4,00 → −R$ 9,00. No meio, a tarifa do ML foi de 4,0% para 14,0% da venda. Sem isso, a margem teria ido para 1,0%."]);
    // Sem a tarifa para explicar, diz só o que se vê.
    expect(resultadoDa(m({ antes: { ...antes, tarifa: 14 }, depois, clique })).texto).toContain("No meio, o produto passou a deixar menos antes do Ads: de 16,0% para 6,0%.");
    expect(resultadoDa(m({ antes, depois: { ...depois, produto: 22, tarifa: 14 }, clique })).texto).toContain("No meio, o produto passou a deixar mais antes do Ads");
  });
  it("o preço mudou junto: não dá a nota, e diz por quê", () => {
    const r = resultadoDa(m({ veredito: "preco", preco: -7.4 }));
    expect([r.tom, r.palavra, nbsp(r.texto)]).toEqual(["pouco", "O preço mudou junto", "Margem: −4,0% → 3,0%. Lucro por dia: −R$ 4,00 → R$ 3,00. O preço caiu 7% nos mesmos dias, então não dá para saber o que foi de cada um."]);
  });
  it("antes dos 5 dias diz até quando mede", () => { expect(resultadoDa(m({ veredito: "cedo", depois: j({ dias: 0 }) }))).toEqual({ tom: "pouco", palavra: "Medindo até 15/01", texto: "" }); });
});

describe("a conta do ROAS de uma campanha", () => {
  const h = resumo();
  it("diz a margem que o ROAS tende a dar e o que faltaria para 10%", () => {
    // 16% de margem do produto − 100 ÷ (0,625 × 16) = 6%.
    const c = contaDoRoas(h, "c1", 16)!;
    expect(c.margem).toBeCloseTo(6, 5);
    expect(falaDaConta(c)).toBe("Com ROAS 16,0 ela tende a dar 6,0%. Para 10%, o ROAS teria que ser 26,7.");
  });
  it("quando o produto não tem margem para isso, avisa que é preço ou custo", () => {
    expect(falaDaConta(contaDoRoas(resumo({ campanhas: { c1: camp({ recente: j({ produto: 12 }) }) } }), "c1", 16)!)).toContain("Só com ROAS não chega a 10%: o produto deixa 12,0% antes do Ads.");
  });
  it("sem a margem do produto ou sem venda na loja, não inventa", () => {
    expect(contaDoRoas(h, "outra", 16)).toBeNull();
    expect(contaDoRoas(resumo({ entrega: null }), "c1", 16)).toBeNull();
  });
});

describe("por que a margem mudou", () => {
  const d = { antes: j({ unidades: 30, cliques: 200, produto: 17 }), agora: j({ unidades: 6, cliques: 100, produto: 14 }), efeitos: { produto: -3, clique: 0, conversao: -9, preco: 1 }, conversao: "caiu" as const, preco: { de: 20, para: 22, desde: "2030-02-18" }, produto: null, tarifa: null };
  it("junta a conversão com o preço quando os dois mudaram para o lado que explica", () => {
    expect(nbsp(falaDoMotivo(camp({ diagnostico: d }))!)).toBe("Está vendendo menos por clique: 15,0% dos cliques viravam venda, e agora 6,0%. Isso veio junto com o preço: o preço foi de R$ 20,00 para R$ 22,00 em 18/02.");
    expect(falaDoMotivo(camp({ diagnostico: { ...d, preco: { de: 22, para: 20, desde: "2030-02-18" } } }))).not.toContain("preço");
  });
  it("o mesmo preço deixando menos manda olhar o custo, e não o ROAS", () => {
    expect(falaDoMotivo(camp({ diagnostico: { ...d, conversao: null, preco: null, produto: { de: 16, para: 11, desde: "2030-02-20" } } }))).toBe("Com o mesmo preço, o produto deixa menos desde 20/02: de 16,0% para 11,0% antes do Ads. Confira o custo, a tarifa e o frete.");
  });
  it("a tarifa voltou ao normal: diz que foi ela, e o que costuma ser", () => {
    const tarifa = { de: 4, para: 14, desde: "2030-02-20" }, so = { ...d, conversao: null, preco: null, produto: { de: 17, para: 7, desde: "2030-02-20" }, antes: j({ produto: 17, tarifa: 4 }), agora: j({ produto: 7, tarifa: 14 }), tarifa };
    expect(falaDoMotivo(camp({ diagnostico: so }))).toBe("A tarifa do ML foi de 4,0% para 14,0% da venda em 20/02. Costuma ser o fim de uma promoção em que ele paga parte. O produto deixa menos antes do Ads: de 17,0% para 7,0%.");
    // Junto com a conversão, vem depois dela. O que puxa para o outro lado não explica nada.
    expect(falaDoMotivo(camp({ diagnostico: { ...d, tarifa } }))).toMatch(/18\/02\. Além disso, a tarifa do ML foi de 4,0% para 14,0%/);
    expect(falaDoMotivo(camp({ diagnostico: { ...d, tarifa: { de: 14, para: 4, desde: "2030-02-20" } } }))).not.toContain("tarifa");
    expect(falaDoMotivo(camp({ diagnostico: { ...so, agora: j({ produto: 24 }), tarifa: { de: 14, para: 4, desde: "2030-02-20" } } }))).toContain("Costuma ser o começo de uma promoção em que ele paga parte. O produto deixa mais antes do Ads: de 17,0% para 24,0%.");
    // A tarifa conhecida e parada não é o motivo: não manda olhar à toa.
    expect(falaDoMotivo(camp({ diagnostico: { ...so, tarifa: null, antes: j({ tarifa: 14 }), agora: j({ tarifa: 14 }) } }))).toMatch(/Confira o custo e o frete\.$/);
  });
  it("a melhor fase com tarifa menor não serve de exemplo sem dizer isso", () => {
    const melhor = (tarifa?: number) => camp({ recente: j({ tarifa: 14 }), melhor: { roas: 16, de: "2030-02-01", ate: "2030-02-09", j: j({ tarifa }) } });
    expect(tarifaDaFase(melhor(5))).toBe(" Naqueles dias a tarifa do ML era 5,0%, e hoje é 14,0%.");
    expect([melhor(13), melhor(), camp()].map(tarifaDaFase)).toEqual(["", "", ""]);
  });
  it("sem motivo claro, não diz nada", () => {
    expect(falaDoMotivo(camp({ diagnostico: { ...d, conversao: null, efeitos: { produto: -1, clique: 0, conversao: -2, preco: 0 } } }))).toBeNull();
    expect(falaDoMotivo(undefined)).toBeNull();
  });
});

const RITMO = [{ de: 1, ate: 2, vezes: 20, antes: 0.5, margem: -0.2 }, { de: 3, ate: 5, vezes: 15, antes: -0.5, margem: 2.5 }];
const AJUDA: ComAjuda = { mlb: "MLB1", campanha: "c1", de: "2030-02-01", ate: "2030-02-08", tarifa: 4, normal: 14, antes: { preco: 20, unidades: 5, lucro: 15 }, durante: { preco: 18, unidades: 9, lucro: 30 }, depois: { preco: 20, unidades: 5, lucro: 18 } };

describe("quanto demora", () => {
  it("só afirma quando o começo ficou parado e o depois melhorou, com caso bastante", () => {
    expect(demoraParaAparecer(RITMO)?.depois.margem).toBe(2.5);
    expect(demoraParaAparecer([{ ...RITMO[0], margem: 3 }, RITMO[1]])).toBeNull();
    expect(demoraParaAparecer([RITMO[0], { ...RITMO[1], margem: 0.2 }])).toBeNull();
    expect(demoraParaAparecer([RITMO[0], { ...RITMO[1], vezes: 2 }])).toBeNull();
    expect(demoraParaAparecer([])).toBeNull();
  });
});

describe("as vezes em que o ML pagou parte", () => {
  it("conta em quantas o lucro por dia subiu, e quanto ficou depois só das que acabaram", () => {
    const r = resumoDasAjudas({ ajudas: [AJUDA, { ...AJUDA, depois: null, durante: { ...AJUDA.durante, lucro: 15.2 } }] })!;
    expect(r).toEqual({ vezes: 2, subiu: 1, antes: 15, durante: 22.6, depois: 18 });
    expect(nbsp(falaDasAjudas(r))).toBe("Nas 2 vezes em que a tarifa caiu por uma promoção assim, o lucro por dia de cada anúncio subiu em 1: de R$ 15,00 para R$ 22,60, antes do Ads. Quando ela acabou, foi para R$ 18,00.");
    expect(resumoDasAjudas({ ajudas: [] })).toBeNull();
  });
});

describe("as conclusões", () => {
  it("só fala do que tem caso bastante", () => { expect(licoesDoHistorico(resumo({ entrega: null }))).toEqual([]); });
  it("sai uma de cada assunto, com o tom do que os números dizem", () => {
    const cheio = { mlb: "MLB1", de: "2030-02-01", ate: "2030-02-02", precoAntes: 20, preco: 30, dias: 2, unidades: 4, porUnidade: 9, porUnidadeAntes: 3, margem: 30, margemAntes: 15, porDia: 18, porDiaAntes: 6 };
    const l = licoesDoHistorico(resumo({
      subir: [faixa({ id: "prejuizo", certo: 8, medidas: 10, antes: j({ margem: -9, lucro: -30 }), depois: j({ margem: 1, lucro: 2 }) }), faixa({ id: "zero", certo: 4, medidas: 8 }), faixa({ id: "pouca", certo: 6, medidas: 12 }), faixa({}), faixa({ id: "sem_venda", vezes: 0, medidas: 0 })],
      ritmo: RITMO, ajudas: [AJUDA, AJUDA, AJUDA, AJUDA], verbaNoLimite: { dias: 10, total: 200 },
      campanhas: { c1: camp({ fases: [{ roas: 16, de: "2030-01-01", ate: "2030-02-01", j: j() }] }) }, cheios: [cheio, cheio, cheio, cheio],
    }));
    expect(l.map((x) => [x.id, x.tom])).toEqual([["prejuizo", "bom"], ["meio", "meio"], ["boa", "ruim"], ["tempo", "meio"], ["produto", "meio"], ["cheio", "bom"], ["ajuda", "bom"], ["verba", "pouco"]]);
    expect(l.find((x) => x.id === "tempo")).toMatchObject({ titulo: "Os 2 primeiros dias não dizem nada", texto: "Nos 2 primeiros dias a margem foi de 0,5% para −0,2%. Do 3º ao 5º dia, de −0,5% para 2,5%. Por isso a regra é esperar 5 dias depois de subir o ROAS." });
    expect(l.find((x) => x.id === "ajuda")!.titulo).toBe("Promoção em que o ML paga parte costuma render mais");
    // 100 ÷ (0,625 × 16) = 10% da venda; mais 10% de margem, o produto precisa deixar 20%.
    expect(l.find((x) => x.id === "produto")!.texto).toContain("o produto precisa deixar 20,0% antes do Ads");
    expect(nbsp(l.find((x) => x.id === "cheio")!.texto)).toBe("Em 4 vezes que o preço voltou ao cheio por poucos dias, cada unidade deixou R$ 9,00 no lugar de R$ 3,00.");
  });
  it("cada unidade pesa igual na conta do preço cheio", () => {
    const c = (unidades: number, porUnidade: number) => ({ mlb: "M", de: "", ate: "", precoAntes: 1, preco: 2, dias: 1, unidades, porUnidade, porUnidadeAntes: 1, margem: 1, margemAntes: 1, porDia: 1, porDiaAntes: 1 });
    expect(resumoDosCheios({ cheios: [c(9, 10), c(1, 0)] })).toMatchObject({ vezes: 2, unidades: 10, porUnidade: 9 });
    expect(resumoDosCheios({ cheios: [] })).toBeNull();
    expect(resumoDosCheios({ cheios: [c(9, 10)] })!.clique).toBeNull();
  });
  it("com o Ads ligado nas vezes de preço cheio, compara a margem da venda do clique", () => {
    const c = { mlb: "M", de: "", ate: "", precoAntes: 1, preco: 2, dias: 1, unidades: 5, porUnidade: 9, porUnidadeAntes: 3, margem: 1, margemAntes: 1, porDia: 1, porDiaAntes: 1, clique: { antes: { gasto: 90, venda: 1000, lucro: 20 }, cheio: { gasto: 90, venda: 500, lucro: 80 } } };
    const r = resumoDosCheios({ cheios: [c, c, c, c] })!;
    expect(r.clique).toEqual({ vezes: 4, antes: 2, cheio: 16 });
    expect(falaDoCliqueNoCheio(r)).toBe("Em 4 delas o Ads ficou ligado, e a venda do clique deu 16,0% de margem, contra 2,0% antes.");
    expect(falaDoCliqueNoCheio(resumoDosCheios({ cheios: [c] })!)).toBe("");
  });
});
