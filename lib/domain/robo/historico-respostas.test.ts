import { describe, expect, it } from "vitest";
import type { PerguntaDeHistorico } from "./entender-historico";
import type { Faixa, Janela, MudancaMedida, ResumoDoHistorico } from "./historico";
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
  ritmo: [[0, 0, 0.5], [1, 2, -1], [3, 5, 1], [6, 7, 4], [8, 10, 3]].map(([de, ate, margem]) => ({ de, ate, vezes: 15, margem })),
  campanhas: {
    c1: { nome: "Chá - Full", recente: j({ produto: 16 }), diagnostico: null, melhor: { roas: 18, de: "2030-02-01", ate: "2030-02-12", j: j({ dias: 10, margem: 9, lucro: 45 }) }, fases: [{ roas: 18, de: "2030-02-01", ate: "2030-02-12", j: j() }, { roas: 15, de: "2030-02-14", ate: "2030-03-09", j: j() }] },
    c2: { nome: "Café - Full", recente: j({ produto: 9 }), diagnostico: null, melhor: null, fases: [{ roas: 12, de: "2030-01-20", ate: "2030-03-09", j: j() }] },
  },
  cheios: [], meses: [{ mes: "2030-01", dias: 12, gasto: 100, venda: 1000, lucro: -50, margem: -5 }, { mes: "2030-02", dias: 28, gasto: 300, venda: 3000, lucro: 120, margem: 4 }, { mes: "2030-03", dias: 9, gasto: 90, venda: 1000, lucro: 60, margem: 6 }],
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
    expect(texto).toContain("• O resultado demora a aparecer: era 0,5%, ficou em −1,0% nos 2 primeiros dias e em 4,0% do 6º dia em diante.");
    expect(seguintes).toContain("Subir o ROAS funciona?");
  });
  it("subir o ROAS: depende da margem; com a margem na pergunta, responde sim ou não e o que a regra manda", () => {
    expect(perguntar({ sobre: "subir" }).texto).toContain("• −5% ou pior: funciona, deu certo em 7 de 10 vezes.\n• De −5% a 0%: meio a meio, deu certo em 4 de 10 vezes.");
    expect(perguntar({ sobre: "subir", margem: 8 }).texto).toMatch(/^Não funciona\. Com margem acima de 6%, subir o ROAS não deu certo em nenhuma das 10 vezes\.[\s\S]*O que a regra manda: com 8,0% de margem na venda direta dos últimos 5 dias, não mexa\./);
    expect(perguntar({ sobre: "subir", margem: -8 }).texto).toMatch(/^Sim, costuma funcionar\.[\s\S]*suba o ROAS objetivo 1,5 e espere 5 dias\.$/);
  });
  it("o que nunca foi feito, ele diz que não sabe", () => {
    expect(perguntar({ sobre: "baixar" }).texto).toMatch(/^Ainda não dá para dizer: desde 20\/01 o ROAS não foi baixado nenhuma vez\.\n\nA regra: com margem acima de 10%/);
    expect(perguntar({ sobre: "cheio" }).texto).toBe(`Ainda não tem caso no histórico.\n\n${REGRA_DO_PRECO_CHEIO}`);
  });
  it("a verba: o placar de cada lado e quando ela importa", () => {
    const { texto } = perguntar({ sobre: "verba" });
    expect(texto).toMatch(/^Quase nunca faz diferença\./);
    expect(texto).toContain("• Aumentar: 1 vez, não deu em 1.\n• Cortar: ainda não foi feito.");
    expect(texto).toContain("isso aconteceu em 6% dos dias");
  });
  it("quanto tempo demora: a margem trecho a trecho", () => {
    const { texto } = perguntar({ sobre: "tempo" });
    expect(texto).toMatch(/^A margem costuma melhorar do 6º dia em diante\./);
    expect(texto).toContain("• Antes de subir: 0,5%\n• 1º e 2º dia: −1,0%\n• Do 3º ao 5º dia: 1,0%\n• 6º e 7º dia: 4,0%");
    expect(perguntar({ sobre: "tempo" }, { ...H, ritmo: [] }).texto).toBe("Ainda não dá para dizer pelo histórico. Depois de mexer no ROAS, espere 5 dias antes de mexer de novo.");
  });
  it("preço cheio com o estoque acabando", () => {
    const c = { mlb: "M", campanha: "c1", de: "2030-02-20", ate: "2030-02-21", precoAntes: 20, preco: 30, dias: 2, unidades: 4, porUnidade: 9, porUnidadeAntes: 3, margem: 30, margemAntes: 15, porDia: 18, porDiaAntes: 6 };
    const h = { ...H, cheios: [c, c, c, c] };
    expect(perguntar({ sobre: "cheio" }, h).texto).toMatch(/^Sim, quando o estoque está acabando\.[\s\S]*Em 4 vezes que o preço voltou ao cheio por poucos dias, cada unidade deixou R\$ 9,00 no lugar de R\$ 3,00\.\n\nA regra:/);
    expect(perguntar({ sobre: "cheio", alvos: ["c1"] }, h).texto).toContain("• 20/02 a 21/02: de R$ 20,00 para R$ 30,00, 4 unidades. Cada uma deixou R$ 9,00, e antes deixava R$ 3,00.");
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
    expect(perguntar({ sobre: "mudancas" }).texto).toMatch(/^Das 4 mudanças desde 20\/01: deu certo em 1, não deu em 2 e 1 ainda não dá para dizer\./);
    expect(placarDe(H.mudancas)).toEqual({ certo: 1, nao: 2, meio: 0, medidas: 3, resto: 1 });
  });
  it("quem melhorou e quem piorou, pelo lucro por dia, com a ficha de cada uma", () => {
    const d = (antes: number, agora: number, margem: number | null) => ({ antes: j({ dias: 15, margem: 5, lucro: antes * 15 }), agora: j({ margem, lucro: agora * 5 }), efeitos: { produto: 0, clique: 0, conversao: 0, preco: 0 }, conversao: null, preco: null, produto: null });
    const h = { ...H, campanhas: { c1: { ...H.campanhas.c1, diagnostico: d(1, 4, 9) }, c2: { ...H.campanhas.c2, diagnostico: d(2, -3, null) }, c3: { ...H.campanhas.c2, nome: "Mel - Full", diagnostico: d(2, 2.1, 5) } } };
    expect(perguntar({ sobre: "quem", tom: "certo" }, h)).toMatchObject({ texto: "Quem mais melhorou nos últimos 5 dias, contra os 15 de antes:\n\n• Chá - Full: margem de 5,0% para 9,0%, R$ 3,00 a mais por dia.", decisoes: [{ id: "c1" }] });
    expect(perguntar({ sobre: "quem", tom: "nao" }, h).texto).toContain("• Café - Full: parou de vender pelo clique (a margem era 5,0%), R$ 5,00 a menos por dia.");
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
    expect(perguntar({ sobre: "roas_para", alvos: ["c2"], margem: 10 }).texto).toMatch(/^Nenhum ROAS chega a 10,0%: o produto deixa 9,0% antes do Ads\. É preço ou custo\./);
    expect(perguntar({ sobre: "roas_para", alvos: ["c1"], margem: 2 }).texto).toMatch(/^Já está bom: com o ROAS de hoje, 15,0, ela tende a dar 5,3%\. Para 2,0% bastaria 11,4\./);
    expect(perguntar({ sobre: "roas_para", alvos: ["c1"], roas: 20 }).texto).toMatch(/^Com ROAS 20,0 ela tende a dar 8,0%\. Com o de hoje, 15,0, tende a dar 5,3%\./);
    expect(perguntar({ sobre: "roas_para", margem: 10 }).texto).toContain("• Produto que deixa 15%: ROAS 32,0.\n• Produto que deixa 18%: ROAS 20,0.");
  });
  it("por que mudou: com motivo, sem motivo e com venda de menos", () => {
    const d = { antes: j({ unidades: 30, cliques: 200, margem: 7 }), agora: j({ unidades: 6, cliques: 100, margem: -3 }), efeitos: { produto: 0, clique: 0, conversao: -9, preco: 1 }, conversao: "caiu" as const, preco: { de: 20, para: 22, desde: "2030-02-28" }, produto: null };
    const com = (diagnostico: ResumoDoHistorico["campanhas"][string]["diagnostico"]) => perguntar({ sobre: "porque", alvos: ["c1"] }, { ...H, campanhas: { ...H.campanhas, c1: { ...H.campanhas.c1, diagnostico } } }).texto;
    expect(com(d)).toBe("Nos últimos 5 dias, até ontem, a margem foi de −3,0%. Nos 15 dias antes, a margem foi de 7,0%.\n\nEstá vendendo menos por clique: 15,0% dos cliques viravam venda, e agora 6,0%. Isso veio junto com o preço: o preço foi de R$ 20,00 para R$ 22,00 em 28/02. Preço e custo são com o Cauã.");
    expect(com({ ...d, conversao: null, preco: null })).toContain("Não achei um motivo claro. Foram só 6 unidades em 5 dias: com tão pouca venda, a margem sobe e desce por sorte.");
    expect(com(null)).toBe("Ela vendeu ou gastou pouco demais nos últimos 20 dias para eu apontar o motivo.");
  });
  it("subir o ROAS nela e as mudanças dela", () => {
    expect(perguntar({ sobre: "subir", alvos: ["c1"] }).texto).toBe("O ROAS dela já subiu 2 vezes: deu certo em 1 e 1 ainda não dá para dizer. Na loja toda, com a margem que ela tem agora: com margem de 0% a 6%, subir o ROAS deu certo em 5 de 10 vezes.");
    expect(perguntar({ sobre: "mudancas", alvos: ["c1"] }).texto).toMatch(/^Ela mudou 3 vezes desde 20\/01: deu certo em 1, não deu em 1 e 1 ainda não dá para dizer\.\n\n• 20\/02: ROAS de 14,0 para 15,0\./);
  });
  it("duas campanhas: cada uma com o nome", () => {
    expect(perguntar({ sobre: "melhor", alvos: ["c1", "c2"] }).texto).toMatch(/^Chá - Full: o melhor foi o ROAS 18,0[\s\S]*\n\nCafé - Full: nenhum ROAS dela/);
    // Sem a leitura do Ads não há ficha embaixo: o nome vai na frase.
    expect(perguntar({ sobre: "melhor", alvos: ["c1"] }, H, null).texto).toMatch(/^Chá - Full\. O melhor foi/);
  });
});
