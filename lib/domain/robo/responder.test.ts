import { describe, expect, it } from "vitest";
import type { Entendimento } from "./entender";
import { analisarAds, momentoDe, REGRAS_ADS, type CampanhaDoRobo } from "./regras-ads";
import { responderCampanha, responderLista, resumoDaAnalise, totaisDoAds, type LeituraPronta } from "./responder";

const HOJE = "2026-03-20";
const c = (id: string, x: Partial<CampanhaDoRobo> = {}): CampanhaDoRobo => ({
  id, nome: `Caneca ${id}`, produtos: ["Caneca"], status: "ativa", canal: "full", anuncios: 1, verba: 30, roasAlvo: 15, gasto: 20, cliques: 60, impressoes: 5000,
  receitaDireta: 200, vendasDiretas: 5, lucroDireto: 8, margemDireta: 4, margemAntesAds: 14, lucroDeUmaVenda: 5, semCusto: false, faltaOntem: false,
  mudouRoas: null, mudouVerba: null, diasDoProduto: 300, estoque: { unidades: 100, dias: 40, chegando: null }, ...x,
});
const CAMPANHAS = [
  c("ruim"), c("preju", { margemDireta: -5, lucroDireto: -10 }), c("ok", { margemDireta: 8, lucroDireto: 16 }), c("boa", { margemDireta: 18, lucroDireto: 36 }),
  c("nova", { margemDireta: 2, lucroDireto: 4, mudouRoas: { dia: "2026-03-18", de: 14, para: 15 } }), c("parada", { status: "pausada", gasto: 0, receitaDireta: 0, vendasDiretas: 0, lucroDireto: null, margemDireta: null }),
];
const pronta = (campanhas = CAMPANHAS): LeituraPronta => ({ campanhas, analise: analisarAds(campanhas, momentoDe(HOJE, 12)), regras: REGRAS_ADS, hoje: HOJE, de: "2026-03-16", ate: HOJE });
const camp = (alvo: string | string[], acao: Extract<Entendimento, { assunto: "campanha" }>["acao"], x: Partial<Extract<Entendimento, { assunto: "campanha" }>> = {}) =>
  responderCampanha({ assunto: "campanha", alvos: [alvo].flat(), acao, jaFez: false, certeza: true, ...x }, pronta());

describe("sim ou não, e sempre a decisão da regra", () => {
  it("pediu o que a regra manda", () => {
    expect(camp("ruim", "subir_roas").texto).toBe("Pode. Suba o ROAS objetivo de 15,0 para 15,5.");
    expect(camp("ruim", "mexer").texto).toMatch(/^Sim\. Suba/);
    expect(camp("ruim", null).texto).toBe("Suba o ROAS objetivo de 15,0 para 15,5.");
  });
  it("pediu outra coisa: diz por que não e o que fazer", () => {
    const r = camp("ruim", "pausar");
    expect(r.texto).toMatch(/^Não pause\. Só se pausa por estoque/);
    expect(r.texto).toContain("O certo agora é outra coisa: suba o ROAS objetivo de 15,0 para 15,5.");
    expect(camp("ok", "subir_verba").texto).toBe("Não aumente a verba. A verba só aumenta com margem acima de 10% e a campanha batendo no limite do dia.");
    expect(camp("ok", "subir_roas").texto).toMatch(/^Não suba o ROAS\./);
  });
  it("ainda está nos 5 dias", () => {
    expect(camp("nova", "subir_roas").texto).toBe("Ainda não. Espere até 23/03.");
    expect(camp("nova", null).texto).toBe("Ainda não. Espere até 23/03.");
  });
  it("pausada é assunto do dono", () => {
    expect(camp("parada", "ativar").texto).toBe("Só depois de falar com o Cauã.");
    expect(camp("ok", "ativar").texto).toBe("Ela já está ativa.");
  });
  it("duas campanhas: uma linha para cada", () => {
    const r = camp(["ruim", "ok"], "subir_roas");
    expect(r.texto.split("\n")).toHaveLength(2);
    expect(r.texto).toContain("Caneca ruim: pode. Suba");
    expect(r.decisoes?.map((d) => d.id)).toEqual(["ruim", "ok"]);
  });
  it("sem certeza, não diz sim nem não e oferece perguntar ao dono", () => {
    const r = camp("ruim", "subir_roas", { certeza: false });
    expect(r.texto).toMatch(/^Não entendi a pergunta toda, então não vou dizer sim nem não\./);
    expect(r).toMatchObject({ perguntarAoDono: true, decisoes: [{ id: "ruim" }] });
    expect(camp("ruim", null).perguntarAoDono).toBeUndefined();
  });
  it("propôs um número: o sim é para o número da regra", () => {
    const para = (n: number, acao: "subir_roas" | "mexer" = "subir_roas") => camp("ruim", acao, { valor: { de: "roas", n } }).texto;
    expect(para(15.5)).toBe("Pode. Suba o ROAS objetivo de 15,0 para 15,5.");
    expect(para(25)).toBe("Pode, mas para 15,5, e não 25,0. Suba o ROAS objetivo de 15,0 para 15,5.");
    // Pediu para "subir" para um número menor: é baixar.
    expect(para(10)).toMatch(/^Não baixe o ROAS\./);
    expect(para(25, "mexer")).toMatch(/^Pode, mas para 15,5/);
    expect(camp("ok", "subir_verba", { valor: { de: "verba", n: 50 } }).texto).toMatch(/^Não aumente a verba\./);
  });
  it("quer saber quanto deu: os números, com o período", () => {
    expect(camp("preju", null, { numeros: true }).texto).toBe("Nos últimos 5 dias (16/03 a 20/03):\nGastou R$ 20,00 e vendeu 5 unidades pelo clique, somando R$ 200,00. Deu prejuízo de R$ 10,00, margem de −5,0%. O ROAS objetivo é 15,0 e a verba é R$ 30 por dia.");
    expect(camp("parada", null, { numeros: true }).texto).toContain("Não gastou nem vendeu.");
  });
  it("produto que não está em campanha nenhuma", () => {
    expect(camp([], null)).toEqual({ texto: "Não achei campanha com esse produto. Colocar um produto no Ads é com o Cauã.", perguntarAoDono: true });
  });
  it("já mexeu: manda esperar, e diz se a mudança apareceu", () => {
    expect(camp("ruim", null, { jaFez: true }).texto).toBe("Ainda não vi a mudança no Mercado Livre. Toque em Atualizar daqui a pouco. Depois de mexer, espere 5 dias e olhe de novo em 25/03.");
    const hoje = [c("ruim", { mudouRoas: { dia: HOJE, de: 15, para: 15.5 } })];
    expect(responderCampanha({ assunto: "campanha", alvos: ["ruim"], acao: null, jaFez: true, certeza: true }, pronta(hoje)).texto).toMatch(/^Vi a mudança de hoje em Caneca ruim: de 15,0 para 15,5\. Depois/);
    // "Subi antes de ontem" também conta, e a data sai do dia da mudança.
    expect(camp("nova", null, { jaFez: true }).texto).toBe("Vi a mudança de 18/03 em Caneca nova: de 14,0 para 15,0. Depois de mexer, espere 5 dias e olhe de novo em 23/03.");
  });
  it("mexeu há pouco e a regra tem uma exceção: ela vem na resposta", () => {
    const perto = [c("limite", { margemDireta: 2, lucroDireto: 4, gasto: 130, mudouRoas: { dia: "2026-03-18", de: 14, para: 15 } })];
    const r = responderCampanha({ assunto: "campanha", alvos: ["limite"], acao: null, jaFez: true, certeza: true }, pronta(perto));
    expect(r.decisoes?.[0].acao).toBe("cortar_verba");
    expect(r.texto).toMatch(/Mesmo assim, tem uma coisa para fazer agora: (corte|baixe) /);
  });
});

describe("a lista dos 5 dias", () => {
  const lista = (recorte: Extract<Entendimento, { assunto: "lista" }>["recorte"], dia: string | null = null, l = pronta()) => responderLista({ assunto: "lista", recorte, dia }, l);
  it("resumo por grupo", () => {
    expect(resumoDaAnalise(pronta().analise)).toBe("3 para mexer agora, 1 para esperar e 1 para não mexer.");
    expect(lista("tudo")).toMatchObject({ lista: ["mexer"], texto: "Nos últimos 5 dias (16/03 a 20/03): 3 para mexer agora, 1 para esperar e 1 para não mexer." });
    // A pausada sem gasto só aparece se perguntarem por ela. Se gastou nos 5 dias, entra.
    expect(resumoDaAnalise(pronta([...CAMPANHAS, c("gastou", { status: "pausada" })]).analise)).toMatch(/ e 1 para conferir\.$/);
  });
  it("prejuízo: só quem perdeu, a maior perda primeiro", () => {
    const semVenda = c("zero", { receitaDireta: 0, vendasDiretas: 0, lucroDireto: null, margemDireta: null, gasto: 25 });
    const r = lista("prejuizo", null, pronta([...CAMPANHAS, semVenda]));
    expect(r.decisoes?.map((d) => d.id)).toEqual(["zero", "preju"]);
    expect(r.texto).toContain("2 campanhas deram prejuízo");
    expect(r.texto).toContain("somando R$ 35,00");
  });
  it("total com o lucro da venda direta", () => {
    expect(totaisDoAds(CAMPANHAS)).toMatchObject({ gasto: 100, vendas: 25, receita: 1000, lucro: 54, semLucro: 0 });
    expect(lista("total").texto).toContain("o Ads gastou R$ 100,00 e vendeu 25 unidades pelo clique, somando R$ 1.000,00. Deu lucro de R$ 54,00, margem de 5,4%.");
    expect(lista("total", "2026-03-19").texto).toContain("Para ver só 19/03, escolha o dia no alto da aba Ads.");
  });
  it("sem custo, não inventa o lucro total", () => {
    expect(lista("total", null, pronta([c("x", { lucroDireto: null, margemDireta: null, semCusto: true })])).texto).toContain("O lucro não fecha");
  });
  it("nada para mexer: diz quando libera a próxima", () => {
    expect(lista("mexer", null, pronta([CAMPANHAS[2], CAMPANHAS[4]])).texto).toBe("Nada para mexer agora. A próxima campanha libera em 23/03.");
    expect(lista("esperar", null, pronta([CAMPANHAS[2]])).texto).toBe("Nenhuma campanha para esperar agora.");
  });
  it("só as campanhas em que a regra manda aquilo", () => {
    const por = (acao: NonNullable<Extract<Entendimento, { assunto: "lista" }>["acao"]>, x: object = {}) => responderLista({ assunto: "lista", recorte: "mexer", dia: null, acao, ...x }, pronta());
    expect(por("subir_roas").texto).toBe("2 campanhas para subir o ROAS agora.");
    expect(por("subir_roas").decisoes?.every((d) => d.acao === "subir_roas")).toBe(true);
    expect(por("subir_roas", { todas: true }).texto).toMatch(/^Não faça igual em todas: cada campanha é decidida pela margem dela\. 2 campanhas/);
    expect(por("pausar").texto).toBe("Nenhuma campanha para pausar agora. Só se pausa por estoque: menos de 5 dias de venda e nada chegando antes. Por resultado ruim, nunca.");
    expect(por("ativar")).toMatchObject({ texto: "Ativar campanha pausada é só depois de falar com o Cauã.", decisoes: [{ id: "parada" }] });
  });
  it("outro período: avisa que são sempre os 5 dias", () => {
    expect(responderLista({ assunto: "lista", recorte: "total", dia: null, periodo: true }, pronta()).texto).toContain("Eu olho sempre os últimos 5 dias. Para outro período, escolha as datas no alto da aba Ads.");
  });
});
