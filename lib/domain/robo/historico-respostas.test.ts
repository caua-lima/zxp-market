import { describe, expect, it } from "vitest";
import type { PerguntaDeHistorico } from "./entender-historico";
import type { ComAjuda, Faixa, Janela, MudancaMedida, ResumoDoHistorico } from "./historico";
import { placarDe, REGRA_DO_PRECO_CHEIO, responderHistorico, SEM_HISTORICO } from "./historico-respostas";
import { analisarAds, momentoDe, REGRAS_ADS, type CampanhaDoRobo } from "./regras-ads";
import type { LeituraPronta } from "./responder";

/** Tudo inventado: os números daqui não são de loja nenhuma. */
const j = (o: Partial<Janela> = {}): Janela => ({ dias: 5, gasto: 50, cliques: 100, venda: 500, unidades: 25, produto: 16, lucro: 25, margem: 5, ...o });
const faixa = (o: Partial<Faixa>): Faixa => ({ id: "boa", vezes: 10, medidas: 10, certo: 0, nao: 9, antes: j({ margem: 8, lucro: 40 }), depois: j({ margem: 2, lucro: 10 }), parada: null, ...o });
const muda = (n: number, o: Partial<MudancaMedida> = {}): MudancaMedida => ({ id: `m${n}`, campanha: "c1", nome: "Chá - Full", em: n, dia: `2030-02-${String(n).padStart(2, "0")}`, campo: "roas", de: 14, para: 15, antes: j({ margem: -2, lucro: -10 }), depois: j({ margem: 6, lucro: 30 }), veredito: "certo", fecha: "2030-02-28", ...o });
const H: ResumoDoHistorico = {
  de: "2030-01-20", ate: "2030-03-09", entrega: 0.625, verbaNoLimite: { dias: 12, total: 200 },
  mudancas: [muda(20), muda(15, { campanha: "c2", nome: "Café - Full", veredito: "nao", antes: j({ margem: 8 }), depois: j({ margem: 1 }) }), muda(10, { veredito: "cedo" }), muda(5, { campo: "verba", de: 30, para: 40, veredito: "nao" })],
  subir: [faixa({ id: "prejuizo", certo: 7, nao: 2 }), faixa({ id: "zero", certo: 4, nao: 5 }), faixa({ id: "pouca", certo: 5, nao: 5 }), faixa({}), faixa({ id: "sem_venda", vezes: 0, medidas: 0 })],
  ritmo: [{ de: 1, ate: 2, vezes: 15, antes: 0.5, margem: -0.2 }, { de: 3, ate: 5, vezes: 12, antes: -0.5, margem: 2.5 }],
  campanhas: {
    c1: { nome: "Chá - Full", recente: j({ produto: 16 }), diagnostico: null, melhor: { roas: 18, de: "2030-02-01", ate: "2030-02-12", j: j({ dias: 10, margem: 9, lucro: 45 }) }, fases: [{ roas: 18, de: "2030-02-01", ate: "2030-02-12", j: j() }, { roas: 15, de: "2030-02-14", ate: "2030-03-09", j: j() }] },
    c2: { nome: "Café - Full", recente: j({ produto: 9 }), diagnostico: null, melhor: null, fases: [{ roas: 12, de: "2030-01-20", ate: "2030-03-09", j: j() }] },
  },
  cheios: [], ajudas: [], meses: [{ mes: "2030-01", dias: 12, gasto: 100, venda: 1000, lucro: -50, margem: -5 }, { mes: "2030-02", dias: 28, gasto: 300, venda: 3000, lucro: 120, margem: 4 }, { mes: "2030-03", dias: 9, gasto: 90, venda: 1000, lucro: 60, margem: 6 }],
};
const HOJE = "2030-03-10";
const camp = (o: Partial<CampanhaDoRobo> = {}): CampanhaDoRobo => ({
  id: "c1", nome: "Chá - Full", produtos: ["Chá"], status: "ativa", canal: "full", anuncios: 1, verba: 50, roasAlvo: 15, gasto: 40, cliques: 90, impressoes: 9000, receitaDireta: 400, vendasDiretas: 20, lucroDireto: 16,
  margemDireta: 4, margemAntesAds: 14, lucroDeUmaVenda: 3, semCusto: false, faltaOntem: false, mudouRoas: null, mudouVerba: null, diasDoProduto: 200, estoque: { unidades: 300, dias: 60, chegando: null }, ...o,
});
const campanhas = [camp(), camp({ id: "c2", nome: "Café - Full", produtos: ["Café"], roasAlvo: 12 })];
const L: LeituraPronta = { campanhas, analise: analisarAds(campanhas, momentoDe(HOJE, 12)), regras: REGRAS_ADS, hoje: HOJE, de: "2030-03-06", ate: HOJE };
const perguntar = (e: Partial<PerguntaDeHistorico>, h: ResumoDoHistorico | null = H, l: LeituraPronta | null = L) => { const r = responderHistorico({ assunto: "historico", sobre: "geral", alvos: [], ...e }, h, l); return { ...r, texto: r.texto.replace(/\u00a0/g, " ") }; };

describe("a loja inteira", () => {
  it("o que deu certo: uma linha por conclusão, com o número que prova", () => {
    const { texto, seguintes } = perguntar({});
    expect(texto).toContain("Olhei as 4 mudanças de ROAS e de verba desde 20/01:");
    expect(texto).toContain("• Com prejuízo grande, subir o ROAS funciona: 7 de 10 vezes.");
    expect(texto).toContain("• Perto do zero, subir o ROAS é meio a meio: 9 de 20 vezes.");
    expect(texto).toContain("• Acima de 6%, não suba o ROAS: não deu certo em nenhuma das 10 vezes.");
    expect(texto).toContain("• Os 2 primeiros dias não dizem nada: depois de subir o ROAS, a melhora só aparece do 3º dia em diante (de −0,5% para 2,5%).");
    expect(seguintes).toContain("Subir o ROAS funciona?");
  });
  it("subir o ROAS: depende da margem; com a margem na pergunta, responde sim ou não e o que a regra manda", () => {
    expect(perguntar({ sobre: "subir" }).texto).toContain("• −5% ou pior: funciona, deu certo em 7 de 10 vezes.\n• De −5% a 0%: meio a meio, deu certo em 4 de 10 vezes.");
    expect(perguntar({ sobre: "subir", margem: 8 }).texto).toMatch(/^Não funciona\. Com margem acima de 6%, subir o ROAS não deu certo em nenhuma das 10 vezes\.[\s\S]*O que a regra manda: com 8,0% de margem na venda direta dos últimos 5 dias, não mexa\./);
    expect(perguntar({ sobre: "subir", margem: -8 }).texto).toMatch(/^Sim, costuma funcionar\.[\s\S]*suba o ROAS objetivo 1,5 e espere 5 dias\. Se ela gasta 70% da verba do dia ou mais, suba 3,0 e deixe a verba como está\.$/);
  });
  it("o que nunca foi feito, ele diz que não sabe", () => {
    expect(perguntar({ sobre: "baixar" }).texto).toMatch(/^Ainda não dá para dizer: desde 20\/01 o ROAS não foi baixado nenhuma vez\.\n\nA regra: com margem de 12% ou mais e 8 vendas ou mais em 5 dias, baixa 0,5 e olha de novo em 7 dias/);
    expect(perguntar({ sobre: "cheio" }).texto).toBe(`Ainda não tem caso no histórico.\n\n${REGRA_DO_PRECO_CHEIO}`);
  });
  it("a verba: o placar de cada lado e quando ela importa", () => {
    const { texto } = perguntar({ sobre: "verba" });
    expect(texto).toMatch(/^Quase nunca faz diferença\./);
    expect(texto).toContain("• Aumentar: 1 vez, não deu certo.\n• Cortar: ainda não foi feito.");
    expect(texto).toContain("isso aconteceu em 6% dos dias");
  });
  it("quanto tempo demora: o antes e o depois das mesmas vezes, em cada trecho", () => {
    const { texto } = perguntar({ sobre: "tempo" });
    expect(texto).toBe("A melhora costuma aparecer do 3º dia em diante. A margem, antes e depois de subir o ROAS:\n\n• Do 1º ao 2º dia: de 0,5% para −0,2%.\n• Do 3º ao 5º dia: de −0,5% para 2,5%.\n\nNo começo quase nada muda, então não volte atrás. Depois de mexer no ROAS, espere 5 dias antes de mexer de novo, ou 7 se a margem está acima de 10%.");
    expect(perguntar({ sobre: "tempo" }, { ...H, ritmo: [] }).texto).toBe("Ainda não dá para dizer pelo histórico. Depois de mexer no ROAS, espere 5 dias antes de mexer de novo, ou 7 se a margem está acima de 10%.");
  });
  it("preço cheio com o estoque acabando", () => {
    const c = { mlb: "M", campanha: "c1", de: "2030-02-20", ate: "2030-02-21", precoAntes: 20, preco: 30, dias: 2, unidades: 4, porUnidade: 9, porUnidadeAntes: 3, margem: 30, margemAntes: 15, porDia: 18, porDiaAntes: 6 };
    const h = { ...H, cheios: [c, c, c, c] };
    expect(perguntar({ sobre: "cheio" }, h).texto).toMatch(/^Sim, quando o estoque está acabando\.[\s\S]*Em 4 vezes que o preço voltou ao cheio por poucos dias, cada unidade deixou R\$ 9,00 no lugar de R\$ 3,00\.\n\nA regra:/);
    expect(perguntar({ sobre: "cheio", alvos: ["c1"] }, h).texto).toContain("• 20/02 a 21/02: de R$ 20,00 para R$ 30,00, 4 unidades. Cada uma deixou R$ 9,00, e antes deixava R$ 3,00.");
  });
  it("promoção em que o ML paga parte: rende mais ou não, e a regra continua a mesma", () => {
    const a: ComAjuda = { mlb: "MLB1", campanha: "c1", de: "2030-02-01", ate: "2030-02-08", tarifa: 4, normal: 14, antes: { preco: 20, unidades: 5, lucro: 15 }, durante: { preco: 18, unidades: 9, lucro: 30 }, depois: { preco: 20, unidades: 5, lucro: 18 } }, h = { ...H, ajudas: [a, a, a, { ...a, durante: { ...a.durante, lucro: 9 } }, a] };
    expect(perguntar({ sobre: "ajuda" }, h).texto).toBe("Sim, costuma funcionar. Nas 5 vezes em que a tarifa caiu por uma promoção assim, o lucro por dia de cada anúncio subiu em 4: de R$ 15,00 para R$ 25,80, antes do Ads. Quando ela acabou, foi para R$ 18,00.\n\nA regra não muda: só entre na que deixa pelo menos 10% de margem. Na conta que eu faço, a tarifa menor já entra.");
    expect(perguntar({ sobre: "ajuda", alvos: ["c1"] }, { ...H, ajudas: [a] }).texto).toContain("Teve promoção assim 1 vez:\n\n• 01/02 a 08/02, a R$ 18,00: tarifa de 4,0%, e a normal é 14,0%. O lucro por dia foi de R$ 15,00 para R$ 30,00, antes do Ads.");
    expect(perguntar({ sobre: "ajuda", alvos: ["c2"] }, h).texto).toBe("Não achei promoção dela em que o Mercado Livre pagou parte desde 20/01.");
    expect(perguntar({ sobre: "ajuda" }).texto).toMatch(/^Ainda não tem caso no histórico\. A regra não muda/);
  });
  it("onde é preço, e não ROAS: quanto o produto deixa e quanto precisaria deixar", () => {
    // Café: deixa 9%. Com ROAS 12 o clique leva 100 ÷ (0,625 × 12) = 13,3%, então precisaria de 23,3%.
    expect(perguntar({ sobre: "preco" }).texto).toBe("Em 1 de 2 campanhas, só com ROAS não chega a 10%, porque o produto deixa pouco antes do Ads:\n\n• Café - Full: deixa 9,0%, e com o ROAS de hoje precisaria deixar 23,3%.\n\nNessas, o que resolve é o preço, o custo ou uma promoção em que o Mercado Livre paga parte. Preço e custo são com o Cauã.");
    const c2 = { ...H.campanhas.c2, diagnostico: { antes: j(), agora: j(), efeitos: { produto: -9, clique: 0, conversao: 0, preco: 0 }, conversao: null, preco: null, produto: null, tarifa: { de: 4.6, para: 14, desde: "2030-03-01" } } };
    expect(perguntar({ sobre: "preco" }, { ...H, campanhas: { ...H.campanhas, c2 } }).texto).toContain("precisaria deixar 23,3%. A tarifa do ML foi de 4,6% para 14,0% em 01/03.");
    expect(perguntar({ sobre: "preco" }, { ...H, campanhas: { ...H.campanhas, c2: { ...H.campanhas.c2, recente: j({ produto: 20 }) } } }).texto).toMatch(/^Em nenhuma\./);
    // De uma só: sim ou não, e por quê.
    expect(perguntar({ sobre: "preco", alvos: ["c2"] }).texto).toBe("Sim. Só com ROAS ela não chega a 10%: o produto deixa 9,0% antes do Ads, e com o ROAS de hoje precisaria deixar 23,3%. Preço e custo são com o Cauã.");
    expect(perguntar({ sobre: "preco", alvos: ["c2"] }, { ...H, campanhas: { ...H.campanhas, c2 } }).texto).toContain("em 01/03: veja se tem outra promoção em que ele paga parte. Preço e custo são com o Cauã.");
    expect(perguntar({ sobre: "preco", alvos: ["c1"] }).texto).toBe("Não: o ROAS ainda resolve. Com ROAS 15,0 ela tende a dar 5,3%. Para 10%, o ROAS teria que ser 26,7.");
    expect(perguntar({ sobre: "preco", alvos: ["c1"] }, { ...H, campanhas: { ...H.campanhas, c1: { ...H.campanhas.c1, recente: j({ produto: 25 }) } } }).texto).toBe("Não. Com o ROAS de hoje, 15,0, ela já tende a dar 14,3%.");
    expect(perguntar({ sobre: "preco" }, { ...H, entrega: null }).texto).toBe("Ainda falta venda pelo Ads para fazer essa conta.");
  });
  it("o mês, dizendo quantos dias entram quando não fechou", () => {
    expect(perguntar({ sobre: "mes", mes: "2030-02" }).texto).toBe("Em fevereiro, o Ads gastou R$ 300,00 e vendeu R$ 3.000,00 pelo clique. Deu lucro de R$ 120,00, margem de 4,0%. Em janeiro a margem tinha sido −5,0%.");
    expect(perguntar({ sobre: "mes", mes: "2030-03" }).texto).toContain("Em março (9 dias), o Ads gastou");
    expect(perguntar({ sobre: "mes", mes: "2029-08" }).texto).toBe("Não tenho o Ads de agosto: o que eu guardo começa em 20/01.");
    expect(perguntar({ sobre: "mes", mes: "" }).texto).toContain("• Janeiro (12 dias): −5,0% de margem, prejuízo de R$ 50,00.\n• Fevereiro: 4,0% de margem, lucro de R$ 120,00.");
  });
  it("as mudanças que deram certo, as que não, e todas", () => {
    expect(perguntar({ sobre: "mudancas", tom: "certo" }).texto).toMatch(/^1 de 3 deram certo\. As mais novas:\n\n• 20\/02, Chá - Full: ROAS de 14,0 para 15,0\. Deu certo\. Margem: −2,0% → 6,0%\./);
    expect(perguntar({ sobre: "mudancas", tom: "nao" }).texto).toMatch(/^2 de 3 não deram certo\./);
    expect(perguntar({ sobre: "mudancas" }).texto).toMatch(/^Das 4 mudanças desde 20\/01: deu certo em 1 e não deu em 2\. Uma não dá para dizer\./);
    expect(placarDe(H.mudancas)).toEqual({ certo: 1, nao: 2, meio: 0, medidas: 3, resto: 1 });
  });
  it("quem melhorou e quem piorou: a margem e o lucro por dia para o mesmo lado, com a ficha de cada uma", () => {
    const d = (antes: number, agora: number, margem: number | null) => ({ tarifa: null, antes: j({ dias: 15, margem: 5, lucro: antes * 15 }), agora: j({ margem, lucro: agora * 5 }), efeitos: { produto: 0, clique: 0, conversao: 0, preco: 0 }, conversao: null, preco: null, produto: null });
    const h = { ...H, campanhas: { c1: { ...H.campanhas.c1, diagnostico: d(1, 4, 9) }, c2: { ...H.campanhas.c2, diagnostico: d(2, -3, null) }, c3: { ...H.campanhas.c2, nome: "Mel - Full", diagnostico: d(2, 2.1, 5) } } };
    expect(perguntar({ sobre: "quem", tom: "certo" }, h)).toMatchObject({ texto: "Quem mais melhorou nos últimos 5 dias, contra os 15 de antes:\n\n• Chá - Full: margem de 5,0% para 9,0%, R$ 3,00 a mais por dia.", decisoes: [{ id: "c1" }] });
    expect(perguntar({ sobre: "quem", tom: "nao" }, h).texto).toContain("• Café - Full: parou de vender pelo clique (a margem era 5,0%), R$ 5,00 a menos por dia.");
    // Vendeu mais com margem menor: não é melhora nem piora.
    const misto = { ...H, campanhas: { c1: { ...H.campanhas.c1, diagnostico: d(1, 4, 3) }, c2: { ...H.campanhas.c2, diagnostico: d(4, 1, 7) } } };
    expect(["certo", "nao"].map((tom) => perguntar({ sobre: "quem", tom: tom as "certo" | "nao" }, misto).texto.slice(0, 16))).toEqual(["Nenhuma campanha", "Nenhuma campanha"]);
    expect(perguntar({ sobre: "quem", tom: "certo" }).texto).toBe("Nenhuma campanha melhorou de verdade nos últimos 5 dias, contra os 15 de antes.");
  });
  it("sem o histórico, diz que não leu", () => { expect(perguntar({}, null)).toEqual({ texto: SEM_HISTORICO }); });
});

describe("uma campanha", () => {
  it("o melhor ROAS dela, o de hoje e o que esse ROAS tende a dar agora", () => {
    const r = perguntar({ sobre: "melhor", alvos: ["c1"] });
    // 16% do produto − 100 ÷ (0,625 × 18) = 7,1%.
    expect(r.texto).toBe("O melhor foi o ROAS 18,0, de 01/02 a 12/02: margem de 9,0% e lucro de R$ 4,50 por dia. Hoje está em 15,0. Com o que o produto deixa hoje, ROAS 18,0 tende a dar 7,1%.");
    expect(r.decisoes?.map((d) => d.id)).toEqual(["c1"]);
    expect(perguntar({ sobre: "melhor", alvos: ["c2"] }).texto).toBe("Nenhum ROAS dela deu lucro com venda bastante para servir de exemplo. Hoje está em 12,0.");
  });
  it("que ROAS ela precisa, ou por que nenhum resolve", () => {
    expect(perguntar({ sobre: "roas_para", alvos: ["c1"], margem: 10 }).texto).toMatch(/^Para 10,0%, o ROAS dela teria que ser 26,7\. Hoje está em 15,0, que tende a dar 5,3%\.\n\nÉ uma estimativa/);
    // Sem ROAS para subir, não fala em subir aos poucos.
    expect(perguntar({ sobre: "roas_para", alvos: ["c2"], margem: 10 }).texto).toMatch(/^Nenhum ROAS chega a 10,0%: o produto deixa 9,0% antes do Ads\. É preço ou custo\.\n\nÉ uma estimativa pelo que o produto deixa hoje\.$/);
    expect(perguntar({ sobre: "roas_para", alvos: ["c1"], margem: 2 }).texto).toMatch(/^Já está bom: com o ROAS de hoje, 15,0, ela tende a dar 5,3%\. Para 2,0% bastaria 11,4\./);
    expect(perguntar({ sobre: "roas_para", alvos: ["c1"], roas: 20 }).texto).toMatch(/^Com ROAS 20,0 ela tende a dar 8,0%\. Com o de hoje, 15,0, tende a dar 5,3%\./);
    expect(perguntar({ sobre: "roas_para", margem: 10 }).texto).toContain("• Produto que deixa 15%: ROAS 32,0.\n• Produto que deixa 18%: ROAS 20,0.");
  });
  it("por que mudou: com motivo, sem motivo e com venda de menos", () => {
    const d = { antes: j({ unidades: 30, cliques: 200, margem: 7 }), agora: j({ unidades: 6, cliques: 100, margem: -3 }), efeitos: { produto: 0, clique: 0, conversao: -9, preco: 1 }, conversao: "caiu" as const, preco: { de: 20, para: 22, desde: "2030-02-28" }, produto: null, tarifa: null };
    const com = (diagnostico: ResumoDoHistorico["campanhas"][string]["diagnostico"]) => perguntar({ sobre: "porque", alvos: ["c1"] }, { ...H, campanhas: { ...H.campanhas, c1: { ...H.campanhas.c1, diagnostico } } }).texto;
    expect(com(d)).toBe("Nos últimos 5 dias, até ontem, a margem foi de −3,0%. Nos 15 dias antes, a margem foi de 7,0%.\n\nEstá vendendo menos por clique: 15,0% dos cliques viravam venda, e agora 6,0%. Isso veio junto com o preço: o preço foi de R$ 20,00 para R$ 22,00 em 28/02. Preço e custo são com o Cauã.");
    expect(com({ ...d, conversao: null, preco: null, tarifa: { de: 4, para: 14, desde: "2030-03-04" } })).toContain("A tarifa do ML foi de 4,0% para 14,0% da venda em 04/03. Costuma ser o fim de uma promoção em que ele paga parte. Veja se tem outra promoção que deixa pelo menos 10%.");
    expect(com({ ...d, conversao: null, preco: null })).toContain("Não achei um motivo claro. Foram só 6 unidades em 5 dias: com tão pouca venda, a margem sobe e desce por sorte.");
    expect(com(null)).toBe("Ela vendeu ou gastou pouco demais nos últimos 20 dias para eu apontar o motivo.");
  });
  it("subir o ROAS nela e as mudanças dela", () => {
    expect(perguntar({ sobre: "subir", alvos: ["c1"] }).texto).toBe("O ROAS dela já subiu 2 vezes: deu certo em 1. Uma não dá para dizer. Na loja toda, com a margem que ela tem agora: com margem de 0% a 6%, subir o ROAS deu certo em 5 de 10 vezes.");
    expect(perguntar({ sobre: "mudancas", alvos: ["c1"] }).texto).toMatch(/^Ela mudou 3 vezes desde 20\/01: deu certo em 1 e não deu em 1\. Uma não dá para dizer\.\n\n• 20\/02: ROAS de 14,0 para 15,0\./);
  });
  it("duas campanhas: cada uma com o nome", () => {
    expect(perguntar({ sobre: "melhor", alvos: ["c1", "c2"] }).texto).toMatch(/^Chá - Full: o melhor foi o ROAS 18,0[\s\S]*\n\nCafé - Full: nenhum ROAS dela/);
    // Sem a leitura do Ads não há ficha embaixo: o nome vai na frase.
    expect(perguntar({ sobre: "melhor", alvos: ["c1"] }, H, null).texto).toMatch(/^Chá - Full\. O melhor foi/);
  });
});
