import { describe, expect, it } from "vitest";
import { ajusteDeFrete, amostraDaLinha, analisarAnuncio, chaveDoDetalhe, chegaNaMinima, custoSuspeito, dadosDaPagina, descontoProprio, freteDaAmostra, freteDoDetalhe, frasesAbaixo, frasesSemPromo, lerCabecalho, lerPeriodo, lerReais, margemDaPromocao, parearColunas, quandoVale, recebeDeVerdade, reducaoDoDetalhe, soReais, mlbDaLinha, oportunidadeDeMargem, pct, reais, repasseParaMeta, situacaoDaPromocao, statusDaMargem, tarifaDoDetalhe } from "../../extensao-vigia-full/margem-promocao.js";
import { simularPreco } from "./preco-simulacao";

describe("leitura dos números da página de promoções", () => {
  it("pega o PRIMEIRO valor, mesmo com o detalhe de custos colado depois", () => {
    // Texto real da coluna "Você recebe" (22/11/2026), com o tooltip junto.
    expect(lerReais("R$ 18,27 Preço*Preço original R$ 39,90R$ 21,31Tarifa de venda**Clássico -R$ 0,64")).toBe(18.27);
  });

  it("milhar, negativo e sem centavos", () => {
    expect(lerReais("R$ 1.234,56")).toBe(1234.56);
    expect(lerReais("-R$ 2,40")).toBe(-2.4);
    expect(lerReais("R$ 40")).toBe(40);
    expect(lerReais("sem preço")).toBeNull();
  });

  it("MLB da linha: '#4662183905'", () => {
    expect(mlbDaLinha("SKU MentaStronger #4662183905 R$ 39,90")).toBe("MLB4662183905");
    expect(mlbDaLinha("nada")).toBeNull();
  });
});

describe("margem da promoção", () => {
  // Menta Stronger, "Com redução de tarifas" 23 a 30/nov: preço R$ 21,31, você recebe R$ 18,27.
  const comReducao = { recebe: 18.27, precoFinal: 21.31, custo: 13.19, impostoPct: 4 };

  it("lucro = você recebe − custo − imposto sobre o preço final", () => {
    const r = margemDaPromocao(comReducao)!;
    expect(r.imposto).toBeCloseTo(0.8524, 4);
    expect(r.lucro).toBeCloseTo(18.27 - 13.19 - 0.8524, 4);
    expect(r.margem).toBeCloseTo((r.lucro / 21.31) * 100, 6);
  });

  it("bate com o simulador de preço do Dash (mesma conta)", () => {
    // O simulador recebe tarifa e frete; o ML já os desconta no "você recebe".
    const sim = simularPreco({ preco: 21.31, comissao: 0.64, frete: 2.40, custo: 13.19, impostoPct: 4 });
    const r = margemDaPromocao(comReducao)!;
    expect(r.lucro).toBeCloseTo(sim.lucro, 6);
    expect(r.margem).toBeCloseTo(sim.margem, 6);
  });

  it("a proposta de Black Friday (sem redução de tarifa) rende menos — R$ 15,93", () => {
    const bf = margemDaPromocao({ ...comReducao, recebe: 15.93 })!;
    expect(bf.lucro).toBeLessThan(margemDaPromocao(comReducao)!.lucro);
  });

  it("sem custo cadastrado não inventa margem", () => {
    expect(margemDaPromocao({ ...comReducao, custo: 0 })).toBeNull();
  });

  it("repasse pra bater a meta de 10%", () => {
    expect(repasseParaMeta(21.31, 13.19, 4, 10)).toBeCloseTo(13.19 + 0.8524 + 2.131, 4);
  });
});

describe("faixas de cor iguais às do Dash", () => {
  it("prejuízo, atenção, saudável", () => {
    expect(statusDaMargem(-1, 10)).toBe("prejuizo");
    expect(statusDaMargem(5, 10)).toBe("atencao");
    expect(statusDaMargem(10, 10)).toBe("saudavel");
  });

  it("formato brasileiro", () => {
    expect(reais(1234.5)).toBe("R$ 1.234,50");
    expect(reais(-2.61)).toBe("−R$ 2,61");
    expect(pct(12.345)).toBe("12,3%");
    // Menta & Cereja a R$ 18,09: lucro −R$ 0,01 aparecia "-0,0%" (hífen e sinal perdido).
    expect(pct(-0.04)).toBe("−0,0%");
    expect(pct(-3.21)).toBe("−3,2%");
  });
});

describe("oportunidade de margem (outra promoção, preço parecido, lucro maior)", () => {
  it("exemplo do dono: 19,90 recebendo 16,17 → 19,30 recebendo 16,98 é oportunidade", () => {
    const op = oportunidadeDeMargem({ precoFinal: 19.9, recebe: 16.17 }, { precoFinal: 19.3, recebe: 16.98 }, 4)!;
    // +0,81 de repasse e o imposto ainda cai 4% × 0,60.
    expect(op.ganho).toBeCloseTo(0.81 + 0.6 * 0.04, 6);
    expect(op.difPrecoPct).toBeCloseTo(-3.015, 2);
  });

  it("preço muito diferente não conta, mesmo com repasse maior", () => {
    expect(oportunidadeDeMargem({ precoFinal: 19.9, recebe: 16.17 }, { precoFinal: 24.9, recebe: 19.5 }, 4)).toBeNull();
    expect(oportunidadeDeMargem({ precoFinal: 19.9, recebe: 16.17 }, { precoFinal: 15, recebe: 17 }, 4)).toBeNull();
  });

  it("lucro igual ou menor não é oportunidade", () => {
    // Boldo & Menta (23/11): ativa 19,90 → 16,70; relâmpago 19,69 → 15,13.
    expect(oportunidadeDeMargem({ precoFinal: 19.9, recebe: 16.7 }, { precoFinal: 19.69, recebe: 15.13 }, 4)).toBeNull();
    expect(oportunidadeDeMargem({ precoFinal: 19.9, recebe: 16.7 }, { precoFinal: 19.9, recebe: 16.72 }, 4)).toBeNull();
  });

  it("preço um pouco maior: desconta o imposto a mais", () => {
    const op = oportunidadeDeMargem({ precoFinal: 20, recebe: 16 }, { precoFinal: 21, recebe: 17 }, 10)!;
    expect(op.ganho).toBeCloseTo(1 - 0.1, 6);
  });

  it("situação pelo cabeçalho da promoção", () => {
    expect(situacaoDaPromocao("Com redução de tarifas | 23 a 30/nov | ATIVA", "Alterar")).toBe("ativa");
    expect(situacaoDaPromocao("Oferta relâmpago 27/nov PROGRAMADA", "Alterar")).toBe("programada");
    expect(situacaoDaPromocao("Nova proposta! Black Friday", "Participar")).toBe("oferecida");
    expect(situacaoDaPromocao("Oferta relâmpago", "Deixar de participar")).toBe("outra");
  });
});


describe("valor puro: só aceita texto que É um valor em reais", () => {
  it("aceita os formatos da tela", () => {
    expect(soReais("R$ 19,07")).toBe(19.07);
    expect(soReais(" R$ 23,47/u ")).toBe(23.47);
    expect(soReais("R$ 1.234,56")).toBe(1234.56);
    expect(soReais("-R$ 2,40")).toBe(-2.4);
    expect(soReais("R$ 40")).toBe(40);
  });

  it("recusa frase com valor dentro — era o erro da janela da promoção", () => {
    // 30/11/2026: lido como "Você recebe", dava lucro −R$ 13,54 (−56,6%) num anúncio de +R$ 5,22.
    expect(soReais("Inclui redução de R$ 0,30 nas suas tarifas de venda.")).toBeNull();
    expect(soReais("Reduzimos R$ 0,30 nas suas tarifas por cada venda")).toBeNull();
    expect(soReais("R$ 18,27 Preço*Preço original R$ 39,90")).toBeNull();
    expect(soReais("Sugerido: 14%")).toBeNull();
    expect(soReais("")).toBeNull();
  });

  it("a conta da janela da Pura Folha fecha com o valor certo", () => {
    const r = margemDaPromocao({ recebe: soReais("R$ 19,07")!, precoFinal: soReais("R$ 23,92")!, custo: 12.8874, impostoPct: 4 })!;
    expect(r.lucro).toBeCloseTo(5.2258, 3);
    expect(r.margem).toBeCloseTo(21.85, 1);
  });
});

describe("custo que não pode ser verdade", () => {
  it("R$ 0,01 não vira margem de 100%", () => {
    expect(custoSuspeito(0.01)).toBe(true);
    expect(custoSuspeito(3)).toBe(false);
    expect(custoSuspeito(0)).toBe(false); // zero é "sem custo", outra mensagem
    expect(margemDaPromocao({ recebe: 15, precoFinal: 20, custo: 0.01, impostoPct: 4 })).toBeNull();
  });
});

describe("frete da página × frete real (Sertanejo, 17/12/2026)", () => {
  // Texto real do ⓘ do "Você recebe", lido da página de promoções.
  const sertanejo = "Preço* Preço original R$ 95,92 R$ 74,83 Tarifa de venda** Clássico -R$ 4,19 Custo de envio do Mercado Livre Você oferece frete grátis -R$ 16,45 Você recebe R$ 54,19 *Calculamos os custos sobre o preço em promoção. **Você tem uma redução de R$ 6,29 aplicada aos seus custos.";
  const full = "Preço* R$ 22,90 Tarifa de venda Clássico -R$ 3,21 Custo de envio Full Você não oferece frete grátis -R$ 2,40 Você recebe R$ 17,29";

  it("lê o envio do detalhe, e não a tarifa nem o recebe", () => {
    expect(freteDoDetalhe(sertanejo)).toBe(16.45);
    expect(freteDoDetalhe(full)).toBe(2.4);
    expect(freteDoDetalhe("Preço* R$ 20,00 Tarifa de venda -R$ 2,00 Você recebe R$ 18,00")).toBeNull();
    expect(freteDoDetalhe("")).toBeNull();
  });

  it("troca o envio só quando a diferença é grande", () => {
    expect(ajusteDeFrete(16.45, 9.15)).toBe(7.3); // Sertanejo: recebe 54,19 → 61,49
    expect(ajusteDeFrete(7.15, 7.15)).toBe(0); // Agências bate
    expect(ajusteDeFrete(2.4, 2.38)).toBe(0); // Full bate
    expect(ajusteDeFrete(5.65, 6.68)).toBe(0); // meia: o envio da página muda com o preço
    expect(ajusteDeFrete(8.65, 8.14)).toBe(0);
    expect(ajusteDeFrete(2, 9)).toBe(-7); // página otimista: desce
    expect(ajusteDeFrete(null, 9)).toBe(0);
    expect(ajusteDeFrete(16.45, undefined)).toBe(0);
  });

  it("com o frete real, a margem do Sertanejo bate com as vendas (≈14%, não 4,6%)", () => {
    const pagina = margemDaPromocao({ recebe: 54.19, precoFinal: 74.83, custo: 47.7801, impostoPct: 4 })!;
    expect(pagina.lucro).toBeCloseTo(3.42, 2);
    const real = margemDaPromocao({ recebe: 54.19 + ajusteDeFrete(16.45, 9.15), precoFinal: 74.83, custo: 47.7801, impostoPct: 4 })!;
    expect(real.lucro).toBeCloseTo(10.72, 2);
    expect(real.margem).toBeCloseTo(14.3, 1);
  });
});

describe("colunas da janela da promoção", () => {
  it("contraproposta: uma margem na Atual e outra na Nova proposta (meia, 20/12/2026)", () => {
    // Preço final R$ 14,45 (Atual) e R$ 13,45 (Nova proposta); você recebe R$ 8,22 e R$ 7,00.
    const pares = parearColunas([{ x: 690, usavel: true }, { x: 1010, usavel: true }], [{ x: 690 }, { x: 1013 }]);
    expect(pares).toEqual([{ preco: 0, recebe: 0 }, { preco: 1, recebe: 1 }]);
    const atual = margemDaPromocao({ recebe: 8.22, precoFinal: 14.45, custo: 3, impostoPct: 4 })!;
    const proposta = margemDaPromocao({ recebe: 7, precoFinal: 13.45, custo: 3, impostoPct: 4 })!;
    expect(pct(atual.margem)).toBe("32,1%");
    expect(reais(atual.lucro)).toBe("R$ 4,64");
    expect(pct(proposta.margem)).toBe("25,7%");
    expect(reais(proposta.lucro)).toBe("R$ 3,46");
  });

  it("alterar promoção: a coluna meli+ com campo desabilitado não ganha margem", () => {
    expect(parearColunas([{ x: 400, usavel: true }, { x: 700, usavel: false }], [{ x: 400 }, { x: 700 }]))
      .toEqual([{ preco: 0, recebe: 0 }]);
  });

  it("'-' na coluna em uso: o você recebe da vizinha não vai parar nela", () => {
    expect(parearColunas([{ x: 400, usavel: true }, { x: 700, usavel: false }], [{ x: 702 }])).toEqual([]);
  });

  it("uma coluna só, ou nada na tela", () => {
    expect(parearColunas([{ x: 500, usavel: true }], [{ x: 520 }])).toEqual([{ preco: 0, recebe: 0 }]);
    expect(parearColunas([], [{ x: 520 }])).toEqual([]);
    expect(parearColunas([{ x: 500, usavel: true }], [])).toEqual([]);
  });
});

// ── O que dizer de cada anúncio na aba de promoções (25/12/2026) ──
// Números inventados: o repositório é público. O formato dos textos é o da página do ML.

const NATAL = new Date(2026, 11, 25, 14, 0);
const produto = { nome: "Produto de teste", custo: 40, impostoPct: 4 };

/** Uma promoção como o promocoes.js entrega. Tarifa de 12% e envio de R$ 10, salvo se o teste disser outra coisa. */
function promo(p: { situacao: string; preco: number; titulo?: string; periodo?: string; tarifa?: number; frete?: number; reducao?: number; competitividade?: boolean; relampago?: boolean }) {
  const tarifa = p.tarifa ?? Math.round(p.preco * 12) / 100;
  const frete = p.frete ?? 10;
  return {
    situacao: p.situacao, titulo: p.titulo ?? "Desconto por porcentagem", periodo: p.periodo ?? "16 a 31/dez",
    competitividade: p.competitividade ?? false, relampago: p.relampago ?? false,
    precoFinal: p.preco, tarifa, fretePagina: frete, reducao: p.reducao ?? 0,
    recebeML: Math.round((p.preco - tarifa - frete) * 100) / 100,
  };
}

describe("cabeçalho da promoção, um texto por nó da página", () => {
  it("ativa e programada, com o período separado do nome", () => {
    expect(lerCabecalho(["Desconto por porcentagem", "16 a 31/dez", "ATIVA"], "Alterar")).toMatchObject({ titulo: "Desconto por porcentagem", periodo: "16 a 31/dez", situacao: "ativa" });
    // O selo da campanha repete o nome dela.
    expect(lerCabecalho(["CAMPANHA", "CAMPANHA", "5 a 18/jan", "PROGRAMADA"], "Alterar")).toMatchObject({ titulo: "CAMPANHA", periodo: "5 a 18/jan", situacao: "programada" });
  });

  it("'Nova proposta!' é só o aviso; a de competitividade tem isso no nome", () => {
    expect(lerCabecalho(["Nova proposta!", "Com redução de tarifas", "25/dez a 24/jan"], "Participar")).toMatchObject({ titulo: "Com redução de tarifas", situacao: "oferecida", competitividade: false });
    expect(lerCabecalho(["Nova proposta para ganhar competitividade!", "16 a 31/dez"], "Melhorar")).toMatchObject({ titulo: "Nova proposta para ganhar competitividade!", situacao: "oferecida", competitividade: true });
  });

  it("oferta relâmpago vem com o nome partido e sem data", () => {
    expect(lerCabecalho(["Nova proposta!", "Oferta", "relâmpago"], "Participar")).toMatchObject({ titulo: "Oferta relâmpago", periodo: "", relampago: true });
  });

  it("status que a tela não diz fica 'outra' — não vira 'sem promoção'", () => {
    expect(lerCabecalho(["Desconto por porcentagem", "16 a 31/dez"], "Alterar").situacao).toBe("outra");
  });
});

describe("período sem ano: vale o mais perto de hoje", () => {
  it("janeiro lido em dezembro é o que vem", () => {
    expect(new Date(lerPeriodo("5 a 18/jan", NATAL)!.inicio).getFullYear()).toBe(2027);
    expect(quandoVale("5 a 18/jan", NATAL)).toBe("depois");
  });

  it("atravessa a virada do ano, dos dois lados dela", () => {
    expect(quandoVale("21/dez a 11/jan", NATAL)).toBe("agora");
    expect(quandoVale("21/dez a 11/jan", new Date(2027, 0, 3))).toBe("agora");
    expect(new Date(lerPeriodo("21/dez a 11/jan", new Date(2027, 0, 3))!.inicio).getFullYear()).toBe(2026);
  });

  it("o último dia ainda vale, o seguinte não", () => {
    expect(quandoVale("16 a 25/dez", new Date(2026, 11, 25, 23, 50))).toBe("agora");
    expect(quandoVale("16 a 25/dez", new Date(2026, 11, 26, 0, 10))).toBe("passou");
  });

  it("um dia só, 'até', 'a partir de', e texto que não é data", () => {
    expect(quandoVale("25/dez das 12 h às 0 h", NATAL)).toBe("agora");
    expect(quandoVale("até 31/dez", NATAL)).toBe("agora");
    expect(quandoVale("a partir de 2/jan", NATAL)).toBe("depois");
    expect(quandoVale("", NATAL)).toBe("semData");
    expect(lerPeriodo("Nova proposta!", NATAL)).toBeNull();
  });
});

describe("tarifa, redução e a margem mínima", () => {
  const detalhe = "Preço* Preço original R$ 100,00 R$ 80,00 Tarifa de venda** Clássico -R$ 6,00 Custo de envio do Mercado Livre Você oferece frete grátis -R$ 10,00 Você recebe R$ 64,00 *Calculamos os custos sobre o preço em promoção. **Você tem uma redução de R$ 3,60 aplicada aos seus custos.";

  it("lê a tarifa sem confundir com o envio, e a redução da campanha", () => {
    expect(tarifaDoDetalhe(detalhe)).toBe(6);
    expect(freteDoDetalhe(detalhe)).toBe(10);
    expect(reducaoDoDetalhe(detalhe)).toBe(3.6);
    expect(tarifaDoDetalhe("sem detalhe")).toBeNull();
    expect(reducaoDoDetalhe("sem detalhe")).toBe(0);
  });

  it("10% é o número escrito na tela, com uma casa", () => {
    expect(chegaNaMinima(9.96)).toBe(true); // aparece "10,0%"
    expect(chegaNaMinima(9.94)).toBe(false); // aparece "9,9%"
    expect(chegaNaMinima(null)).toBe(false);
  });

  it("a tarifa do desconto próprio é a cheia, sem a redução da campanha", () => {
    expect(amostraDaLinha([promo({ situacao: "oferecida", preco: 80, tarifa: 6, reducao: 3.6 })])!.tarifa).toBe(0.12);
    expect(amostraDaLinha([])).toBeNull();
  });
});

describe("o envio real é o da faixa de preço da promoção", () => {
  const item = { ...produto, fretes: [[49, 79, 9], [79, 100, 16]] as [number, number | null, number][] };
  it("abaixo de R$ 79 troca o da página; acima, os dois já batem", () => {
    expect(recebeDeVerdade({ recebeML: 50, fretePagina: 16, precoFinal: 75 }, item)).toEqual({ recebe: 57, ajuste: 7, freteReal: 9 });
    expect(recebeDeVerdade({ recebeML: 60, fretePagina: 16, precoFinal: 89.9 }, item)).toEqual({ recebe: 60, ajuste: 0, freteReal: 16 });
  });
  it("faixa em que nunca vendeu: fica o número da página", () => {
    expect(recebeDeVerdade({ recebeML: 30, fretePagina: 8, precoFinal: 40 }, item)).toEqual({ recebe: 30, ajuste: 0, freteReal: null });
    expect(recebeDeVerdade({ recebeML: 30, fretePagina: 8, precoFinal: 40 }, produto)).toEqual({ recebe: 30, ajuste: 0, freteReal: null });
  });
});

describe("até quanto dá pra baixar num desconto próprio", () => {
  const amostra = { tarifa: 0.12, pontos: [{ preco: 80, frete: 10 }] };
  const margemEm = (preco: number, frete: number) => margemDaPromocao({ recebe: preco * 0.88 - frete, precoFinal: preco, custo: 40, impostoPct: 4 })!.margem;

  it("o maior desconto inteiro que ainda deixa 10%", () => {
    const d = descontoProprio(amostra, produto, 100) as { cabe: true; pct: number; preco: number };
    expect(d).toEqual({ cabe: true, pct: 32, preco: 68 });
    expect(margemEm(68, 10)).toBeGreaterThanOrEqual(10);
    expect(margemEm(67, 10)).toBeLessThan(10);
  });

  it("usa o envio da faixa de preço em que o desconto cai", () => {
    const faixas = { tarifa: 0.12, pontos: [{ preco: 60, frete: 6 }, { preco: 90, frete: 12 }] };
    const d = descontoProprio(faixas, produto, 100) as { cabe: true; pct: number; preco: number };
    expect(d).toEqual({ cabe: true, pct: 37, preco: 63 });
    expect(margemEm(63, 6)).toBeGreaterThanOrEqual(10);
  });

  it("frete real no lugar do da página quando a diferença é grande", () => {
    expect(descontoProprio({ tarifa: 0.12, pontos: [{ preco: 80, frete: 16 }] }, { ...produto, fretes: [[0, null, 9]] }, 100)).toEqual({ cabe: true, pct: 33, preco: 67 });
  });

  it("não cabe, ou não dá pra saber", () => {
    expect(descontoProprio(amostra, { ...produto, custo: 70 }, 100)).toEqual({ cabe: false });
    expect(descontoProprio(amostra, { ...produto, custo: 0 }, 100)).toBeNull();
    expect(descontoProprio(null, produto, 100)).toBeNull();
  });
});

describe("anúncio SEM promoção ativa", () => {
  const reducao = promo({ situacao: "oferecida", titulo: "Com redução de tarifas", periodo: "25/dez a 24/jan", preco: 75, tarifa: 5 }); // lucro 17,00 · 22,7%
  const fraca = promo({ situacao: "oferecida", titulo: "Campanha", periodo: "20 a 30/dez", preco: 66 }); // lucro 5,44 · 8,2%
  const futura = promo({ situacao: "oferecida", titulo: "Campanha de janeiro", periodo: "2/jan a 8/fev", preco: 90 }); // lucro 25,60
  const programada = promo({ situacao: "programada", titulo: "ANIVERSÁRIO", periodo: "5 a 18/jan", preco: 80 });
  const analisar = (caixas: ReturnType<typeof promo>[], extra = {}, item: typeof produto | null = produto) => analisarAnuncio({ caixas, precoCheio: 100, ...extra }, item, NATAL);

  it("era o caso do dono: só uma programada pra janeiro conta como sem promoção hoje", () => {
    const r = analisar([fraca, reducao, programada]);
    expect(r.estado).toBe("semPromo");
    expect(frasesSemPromo(r, NATAL)).toEqual({
      oferta: 'Entre em "Com redução de tarifas": R$ 75,00, margem 22,7%, lucro R$ 17,00 · até 24/jan',
      desconto: "Desconto seu: até 32% (R$ 68,00) ainda deixa 10%",
      proxima: "Já programada: ANIVERSÁRIO, começa em 5/jan",
    });
  });

  it("a que já vale ganha da que só começa depois, mesmo rendendo menos", () => {
    expect(analisar([futura, reducao]).melhor!.caixa).toBe(reducao);
    const so = analisar([futura, fraca]);
    expect(so.melhor!.caixa).toBe(futura);
    expect(frasesSemPromo(so, NATAL).oferta).toMatch(/só começa em 2\/jan$/);
  });

  it("nenhuma deixa 10%: diz pra não entrar, e quanto a melhor deixa", () => {
    const r = analisar([fraca]);
    expect(r.melhor).toBeNull();
    expect(frasesSemPromo(r, NATAL).oferta).toBe('Não entre nas ofertas do ML: nenhuma deixa 10% (a melhor, "Campanha", deixa 8,2%)');
  });

  it("o ML não oferece nada: avisa, e o desconto próprio sai da amostra guardada", () => {
    const r = analisar([], { vazia: true, amostra: { tarifa: 0.12, pontos: [{ preco: 80, frete: 10 }] } });
    expect(frasesSemPromo(r, NATAL)).toEqual({
      oferta: "O ML não está oferecendo nenhuma promoção pra ele agora",
      desconto: "Desconto seu: até 32% (R$ 68,00) ainda deixa 10%",
      proxima: "",
    });
  });

  it("oferta que já passou não conta; relâmpago avisa que dura pouco", () => {
    expect(analisar([promo({ situacao: "oferecida", periodo: "1 a 10/dez", preco: 90 })]).ofertas).toBe(0);
    const r = analisar([promo({ situacao: "oferecida", titulo: "Oferta relâmpago", periodo: "", relampago: true, preco: 80 })]);
    expect(frasesSemPromo(r, NATAL).oferta).toMatch(/dura poucas horas$/);
  });

  it("sem custo no Dash, não escolhe oferta nem desconto", () => {
    const f = frasesSemPromo(analisar([reducao], {}, null), NATAL);
    expect(f.oferta).toMatch(/^Sem custo no Estoque do Dash/);
    expect(f.desconto).toBe("");
  });

  it("na dúvida, não afirma: tela carregando, caixa que não entendi, linha sem nada", () => {
    expect(analisar([reducao], { carregando: true }).estado).toBe("naoLido");
    expect(analisar([reducao, promo({ situacao: "outra", preco: 80 })]).estado).toBe("naoLido");
    expect(analisar([]).estado).toBe("naoLido");
    expect(analisar([], { vazia: true, pausado: true }).estado).toBe("pausado");
  });
});

describe("anúncio COM promoção ativa", () => {
  const ativa = promo({ situacao: "ativa", preco: 80 }); // recebe 60,40 · lucro 17,20
  const analisar = (caixas: ReturnType<typeof promo>[], item = produto) => analisarAnuncio({ caixas, precoCheio: 100 }, item, NATAL);
  const proposta = (preco: number) => promo({ situacao: "oferecida", titulo: "Nova proposta para ganhar competitividade!", competitividade: true, preco });

  it("proposta de competitividade: quanto se perde por venda, e se ainda deixa 10%", () => {
    const boa = analisar([ativa, proposta(78)]).proposta!;
    expect(boa.vale).toBe(true);
    expect(boa.perda).toBeCloseTo(17.2 - (78 - 9.36 - 10 - 40 - 3.12), 6);
    const ruim = analisar([ativa, proposta(66)]).proposta!;
    expect(ruim.vale).toBe(false);
    expect(ruim.conta!.margem).toBeCloseTo(8.24, 2);
    // Sem custo dá pra dizer a perda, mas não se vale.
    expect(analisar([ativa, proposta(78)], { ...produto, custo: 0 }).proposta).toMatchObject({ conta: null, vale: false });
  });

  it("outra de preço parecido que paga mais, e quando ela começa", () => {
    const melhor = promo({ situacao: "oferecida", titulo: "Com redução de tarifas", periodo: "2/jan a 8/fev", preco: 79, tarifa: 6 });
    const m = analisar([ativa, melhor]).margemMaior!;
    expect(m.caixa).toBe(melhor);
    expect(m.ganho).toBeCloseTo(63 - 60.4 + 0.04, 6);
    expect(m.comeca).toBe("2/jan");
    expect(analisar([ativa, { ...melhor, periodo: "20/dez a 5/jan" }]).margemMaior!.comeca).toBe("");
    expect(analisar([ativa, { ...melhor, periodo: "1 a 10/dez" }]).margemMaior).toBeNull();
  });
});

describe("promoção ativa que deixa menos de 10%", () => {
  // Custo 40, imposto 4%, tarifa 12%, envio 10, preço cheio 100: R$ 66 deixa 8,2%; R$ 68 já deixa 10,5%.
  const analisar = (caixas: ReturnType<typeof promo>[], item: typeof produto | null = produto) => analisarAnuncio({ caixas, precoCheio: 100 }, item, NATAL);
  const dizer = (caixas: ReturnType<typeof promo>[], item = produto) => frasesAbaixo(analisar(caixas, item).abaixo!, NATAL);
  const reducao = promo({ situacao: "oferecida", titulo: "Com redução de tarifas", periodo: "25/dez a 24/jan", preco: 75, tarifa: 5 });

  it("desconto do próprio vendedor: diz pra quanto subir o preço", () => {
    expect(dizer([promo({ situacao: "ativa", preco: 66 })])).toEqual({
      resumo: '"Desconto por porcentagem" a R$ 66,00: margem 8,2%, lucro R$ 5,44',
      acao: "Suba o preço final de R$ 66,00 pra R$ 68,00 (32% de desconto): volta a deixar 10%",
      extra: "",
    });
  });

  it("campanha do ML: sair dela", () => {
    expect(dizer([promo({ situacao: "ativa", titulo: "Campanha", preco: 66 })]).acao).toBe("Saia dela: um desconto seu de até 32% (R$ 68,00) deixa 10%");
  });

  it("vale o número escrito na tela: 9,96% aparece 10,0% e não avisa", () => {
    expect(analisar([promo({ situacao: "ativa", preco: 67.53 })]).abaixo).toBeNull();
    expect(analisar([promo({ situacao: "ativa", preco: 67.49 })]).abaixo!.conta.margem).toBeCloseTo(9.91, 2);
    expect(analisar([promo({ situacao: "ativa", preco: 80 })]).abaixo).toBeNull();
  });

  it("prejuízo é dito como prejuízo", () => {
    expect(dizer([promo({ situacao: "ativa", preco: 58 })]).resumo).toBe('"Desconto por porcentagem" a R$ 58,00: prejuízo de R$ 1,28 por venda (−2,2%)');
  });

  it("havendo oferta do ML que deixa 10% e rende mais, manda trocar", () => {
    expect(dizer([promo({ situacao: "ativa", preco: 66 }), reducao])).toMatchObject({
      acao: 'Troque por "Com redução de tarifas": R$ 75,00, margem 22,7%, lucro R$ 17,00 · até 24/jan',
      extra: "Ou suba o preço final de R$ 66,00 pra R$ 68,00 (32% de desconto)",
    });
    expect(dizer([promo({ situacao: "ativa", titulo: "Campanha", preco: 66 }), reducao]).extra).toBe("Ou um desconto seu de até 32% (R$ 68,00)");
  });

  it("não manda trocar por uma que só começa depois, que rende menos ou que também deixa pouco", () => {
    const ativa = promo({ situacao: "ativa", preco: 90, frete: 28 }); // lucro 7,60 · 8,4%
    const depois = { ...reducao, periodo: "2/jan a 8/fev" };
    const rendeMenos = promo({ situacao: "oferecida", titulo: "Outra", preco: 62, frete: 5 }); // lucro 7,08 · 11,4%
    const fraca = promo({ situacao: "oferecida", titulo: "Fraca", preco: 66 });
    expect(analisar([ativa, depois, rendeMenos, fraca]).abaixo!.melhor).toBeNull();
  });

  it("desconto nenhum cabe, ou o que cabe é mais barato que o de hoje: manda sair, sem inventar preço", () => {
    expect(dizer([promo({ situacao: "ativa", preco: 90 })], { ...produto, custo: 70 }).acao).toBe("Tire o desconto: qualquer desconto neste anúncio já deixa menos de 10%");
    const ativa = promo({ situacao: "ativa", titulo: "Campanha", preco: 90, frete: 30 });
    const caixas = [ativa, promo({ situacao: "programada", preco: 95, frete: 6 }), promo({ situacao: "oferecida", preco: 60, frete: 6 })];
    expect(analisar(caixas).abaixo!.desconto).toBeNull();
    expect(dizer(caixas).acao).toBe("Saia dela: abaixo de 10% não compensa");
  });

  it("duas ativas: vale a pior. Sem custo no Dash, não afirma nada", () => {
    expect(analisar([promo({ situacao: "ativa", preco: 67 }), promo({ situacao: "ativa", preco: 60 })]).abaixo!.caixa.precoFinal).toBe(60);
    expect(analisar([promo({ situacao: "ativa", preco: 60 })], null)).toMatchObject({ conta: null, abaixo: null });
  });

  it("ativa sem preço ou sem 'você recebe' não passa por certa", () => {
    expect(analisar([promo({ situacao: "ativa", preco: 80 })]).semNumeros).toBe(false);
    const semRecebe = { ...promo({ situacao: "ativa", preco: 80 }), recebeML: null as unknown as number };
    expect(analisar([semRecebe])).toMatchObject({ semNumeros: true, abaixo: null });
  });
});

describe("dados que o ML manda com a página (anúncio lido por fora)", () => {
  // Espaço que não quebra entre "R$" e o número, aspas e chaves dentro de texto, e outro comando depois: como vem do ML.
  const cobranca = (mlb: string, preco: string, tarifa: string, envio: string, recebe: string, extra: string[] = []) => ({
    lines: [{ totalCharges: { value: recebe, detail: { descriptions: ["*Calculamos os custos sobre o preço em promoção.", ...extra], costs: [{ id: "price", label: "Preço*", value: preco }, { id: "sale_fee", label: "Tarifa de venda**", value: `-${tarifa}`, description: "Clássico" }, { id: "shipping", label: "Custo de envio Full", value: `-${envio}` }], summary: { label: "Você recebe", value: recebe } } }, itemId: mlb }],
  });
  const dados = {
    aviso: 'texto com "aspas" e } solto',
    linhas: [
      { itemStatus: "active", isCoupon: false, columns: [cobranca("MLB1000000001", "R$\u00a080,00", "R$\u00a06,00", "R$\u00a010,00", "R$\u00a064,00", ["**Você tem uma redução de R$\u00a03,60 aplicada aos seus custos."])] },
      { itemStatus: "eligible", isCoupon: false, columns: [cobranca("MLB1000000002", "R$\u00a080,00", "R$\u00a09,60", "R$\u00a06,40", "R$\u00a064,00")] },
      { itemStatus: "active", isCoupon: true },
    ],
  };
  const lido = dadosDaPagina(`_n.ctx.r=${JSON.stringify(dados)};_n.ctx.s={scripts:new Set(["a.js"])};`)!;

  it("tarifa e envio de cada promoção, pelo anúncio, preço e 'você recebe'", () => {
    const um = lido.detalhes.get(chaveDoDetalhe("MLB1000000001", 80, 64))!;
    expect([tarifaDoDetalhe(um), freteDoDetalhe(um), reducaoDoDetalhe(um)]).toEqual([6, 10, 3.6]);
    const dois = lido.detalhes.get(chaveDoDetalhe("MLB1000000002", 80, 64))!;
    expect([tarifaDoDetalhe(dois), freteDoDetalhe(dois), reducaoDoDetalhe(dois)]).toEqual([9.6, 6.4, 0]);
  });

  it("conta as ativas pelo status do ML, sem os cupons", () => {
    expect(lido.ativas).toBe(1);
    expect(dadosDaPagina('x={"linhas":[]};')!.ativas).toBeNull();
  });

  it("bloco cortado ou diferente não derruba a leitura", () => {
    expect(dadosDaPagina('_n.ctx.r={"linhas":[{"a":1}')).toBeNull();
    expect(dadosDaPagina("nada aqui")).toBeNull();
  });

  it("sem o bloco, vale o envio já visto no preço mais perto", () => {
    const amostra = { tarifa: 0.12, pontos: [{ preco: 60, frete: 6 }, { preco: 90, frete: 12 }] };
    expect(freteDaAmostra(amostra, 88)).toBe(12);
    expect(freteDaAmostra(null, 88)).toBeNull();
  });
});
