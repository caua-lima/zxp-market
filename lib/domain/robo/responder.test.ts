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
const camp = (alvo: string | string[], acao: Extract<Entendimento, { assunto: "campanha" }>["acao"], x: Partial<{ jaFez: boolean; certeza: boolean }> = {}) =>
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
  it("sem certeza, oferece perguntar ao dono", () => {
    expect(camp("ruim", null, { certeza: false }).perguntarAoDono).toBe(true);
    expect(camp("ruim", null).perguntarAoDono).toBeUndefined();
  });
  it("já mexeu: manda esperar, e diz se a mudança apareceu", () => {
    expect(camp("ruim", null, { jaFez: true }).texto).toBe("Ainda não vi a mudança no Mercado Livre. Toque em Atualizar daqui a pouco. Depois de mexer, espere 5 dias e olhe de novo em 25/03.");
    const hoje = [c("ruim", { mudouRoas: { dia: HOJE, de: 15, para: 15.5 } })];
    expect(responderCampanha({ assunto: "campanha", alvos: ["ruim"], acao: null, jaFez: true, certeza: true }, pronta(hoje)).texto).toMatch(/^Vi a mudança de hoje em Caneca ruim: de 15,0 para 15,5\. Depois/);
  });
});

describe("a lista dos 5 dias", () => {
  const lista = (recorte: Extract<Entendimento, { assunto: "lista" }>["recorte"], dia: string | null = null, l = pronta()) => responderLista({ assunto: "lista", recorte, dia }, l);
  it("resumo por grupo", () => {
    expect(resumoDaAnalise(pronta().analise)).toBe("3 para mexer agora, 1 para esperar, 1 para não mexer e 1 para conferir.");
    expect(lista("tudo")).toMatchObject({ lista: ["mexer"], texto: "Nos últimos 5 dias (16/03 a 20/03): 3 para mexer agora, 1 para esperar, 1 para não mexer e 1 para conferir." });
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
    expect(lista("total").texto).toContain("o Ads gastou R$ 100,00 e trouxe 25 vendas diretas, somando R$ 1.000,00. Deu lucro de R$ 54,00, margem de 5,4%.");
    expect(lista("total", "2026-03-19").texto).toContain("Para ver só 19/03, escolha o dia no alto da aba Ads.");
  });
  it("sem custo, não inventa o lucro total", () => {
    expect(lista("total", null, pronta([c("x", { lucroDireto: null, margemDireta: null, semCusto: true })])).texto).toContain("O lucro não fecha");
  });
  it("nada para mexer: diz quando libera a próxima", () => {
    expect(lista("mexer", null, pronta([CAMPANHAS[2], CAMPANHAS[4]])).texto).toBe("Nada para mexer agora. A próxima campanha libera em 23/03.");
    expect(lista("esperar", null, pronta([CAMPANHAS[2]])).texto).toBe("Nenhuma campanha para esperar agora.");
  });
});
