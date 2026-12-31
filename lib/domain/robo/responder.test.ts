import { describe, expect, it } from "vitest";
import type { Entendimento } from "./entender";
import { analisarAds, momentoDe, REGRAS_ADS, type CampanhaDoRobo } from "./regras-ads";
import { responderCampanha, responderFaixa, responderLista, resumoDaAnalise, totaisDoAds, type LeituraPronta } from "./responder";

const HOJE = "2026-03-20";
const c = (id: string, x: Partial<CampanhaDoRobo> = {}): CampanhaDoRobo => ({
  id, nome: `Caneca ${id}`, produtos: ["Caneca"], status: "ativa", canal: "full", anuncios: 1, verba: 30, roasAlvo: 15, gasto: 20, cliques: 60, impressoes: 5000,
  receitaDireta: 200, vendasDiretas: 5, lucroDireto: 8, margemDireta: 4, margemAntesAds: 14, lucroDeUmaVenda: 5, semCusto: false, faltaOntem: false,
  mudouRoas: null, mudouVerba: null, diasDoProduto: 300, estoque: { unidades: 100, dias: 40, chegando: null }, ...x,
});
const CAMPANHAS = [
  c("ruim"), c("preju", { margemDireta: -5, lucroDireto: -10 }), c("ok", { margemDireta: 8, lucroDireto: 16 }), c("boa", { margemDireta: 18, lucroDireto: 36, vendasDiretas: 12 }),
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
  it("sem estoque, com mais chegando: ainda não, e o porquê é o estoque", () => {
    const l = pronta([c("zerada", { estoque: { unidades: 0, dias: 0, chegando: { dia: "2026-03-28", unidades: 40 } } })]), pedir = (x: object) => responderCampanha({ assunto: "campanha", alvos: ["zerada"], acao: "subir_roas", jaFez: false, certeza: true, ...x }, l).texto;
    expect(pedir({})).toBe("Ainda não. Espere o estoque chegar em 28/03.");
    expect(pedir({ porque: true })).toBe("Porque o estoque acabou, e sem estoque ela nem aparece.");
  });
  it("estoque acabando no preço cheio: o motivo é o estoque, e não a margem", () => {
    const l = pronta([c("curta", { margemDireta: 2, promocao: null, estoque: { unidades: 5, dias: 1, chegando: null } })]);
    const pedir = (acao: Extract<Entendimento, { assunto: "campanha" }>["acao"], porque?: true) => responderCampanha({ assunto: "campanha", alvos: ["curta"], acao, jaFez: false, certeza: true, ...(porque ? { porque } : {}) }, l).texto;
    expect(pedir("subir_roas")).toBe("Não suba o ROAS. O estoque acaba antes de dar para ver o resultado.");
    expect(pedir("subir_roas", true)).toBe("Porque o estoque acaba antes de dar para ver o resultado.");
    expect(pedir("pausar")).toMatch(/^Não pause\. .*o Ads continua ligado\./);
    expect(pedir(null)).toBe("Não mexa: o preço já está cheio.");
  });
  it("pediu outra coisa: diz por que não e o que fazer", () => {
    const r = camp("ruim", "pausar");
    expect(r.texto).toMatch(/^Não pause\. Campanha não se pausa\./);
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
    expect(camp("ok", "ativar").texto).toBe("A campanha já está ativa.");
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
  it("mexeu diferente da regra: avisa na hora", () => {
    const fez = (x: Partial<CampanhaDoRobo>, e: object = {}) => responderCampanha({ assunto: "campanha", alvos: ["ruim"], acao: null, jaFez: true, certeza: true, ...e }, pronta([c("ruim", x)]));
    // Antes de a mudança aparecer, o número que ela disse já dá para conferir.
    expect(fez({}, { valor: { de: "roas", n: 20 } }).texto).toMatch(/Mas confira o número: a regra manda 15,5, e não 20,0\.$/);
    expect(fez({}, { valor: { de: "roas", n: 15.5 } }).texto).not.toContain("confira o número");
    // Nenhuma regra sobe mais de 1,5, nem desce mais de 0,5, nem mexe mais de R$ 10 na verba.
    expect(fez({ mudouRoas: { dia: HOJE, de: 15, para: 25 } })).toMatchObject({ texto: expect.stringContaining("É mais do que a regra manda: o ROAS sobe no máximo 3,0 de uma vez."), perguntarAoDono: true });
    expect(fez({ mudouRoas: { dia: HOJE, de: 15, para: 14 } }).texto).toContain("o ROAS desce no máximo 0,5 de uma vez.");
    expect(fez({ mudouVerba: { dia: HOJE, de: 30, para: 60 } }).texto).toContain("a verba sobe no máximo R$ 10 de uma vez.");
    expect(fez({ mudouRoas: { dia: HOJE, de: 13.5, para: 15 } }).perguntarAoDono).toBeUndefined();
    expect(fez({ mudouRoas: { dia: HOJE, de: 15, para: 16 } }, { engano: true })).toMatchObject({ texto: expect.stringMatching(/fale com o Cauã agora, antes de mexer de novo\.$/), perguntarAoDono: true });
    expect(fez({ status: "pausada" }).texto).toBe("Vi que ela está pausada. Quando o estoque voltar, fale com o Cauã antes de ativar.");
  });
  it("por quê: o motivo do que a regra manda, ou de não poder o que ela queria", () => {
    expect(camp("ruim", null, { porque: true }).texto).toBe("Porque a venda do clique deixa pouco ou dá prejuízo. Com o ROAS mais alto, a campanha gasta menos.");
    expect(camp("ruim", "pausar", { porque: true }).texto).toMatch(/^Campanha não se pausa\..*Agora ela pede outra coisa: suba o ROAS objetivo de 15,0 para 15,5\.$/);
    expect(camp("nova", "subir_roas", { porque: true }).texto).toBe("Porque os números ainda não servem para decidir.");
    expect(camp("ok", null, { porque: true }).texto).toBe("Porque nenhuma regra manda mexer nela agora.");
  });
  it("quando mudou, e quem mudou", () => {
    expect(camp("nova", null, { mudou: "quando" }).texto).toBe("Mudou ROAS de 14,0 para 15,0 em 18/03.");
    expect(camp("ok", null, { mudou: "quando" }).texto).toBe("Não vi mudança nos últimos 20 dias.");
    expect(camp("nova", null, { mudou: "quem" }).texto).toMatch(/^O Mercado Livre não conta quem mexeu\. Mudou ROAS/);
  });
  it("mexeu há pouco e a regra tem uma exceção: ela vem na resposta", () => {
    const perto = [c("limite", { margemDireta: 2, lucroDireto: 4, gasto: 130, mudouRoas: { dia: "2026-03-18", de: 14, para: 15 } })];
    const r = responderCampanha({ assunto: "campanha", alvos: ["limite"], acao: null, jaFez: true, certeza: true }, pronta(perto));
    expect(r.decisoes?.[0].acao).toBe("subir_roas");
    expect(r.texto).toMatch(/Mesmo assim, tem uma coisa para fazer agora: suba o ROAS objetivo de 15,0 para 17,0/);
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
    expect(totaisDoAds(CAMPANHAS)).toMatchObject({ gasto: 100, vendas: 32, receita: 1000, lucro: 54, semLucro: 0 });
    expect(lista("total").texto).toContain("o Ads gastou R$ 100,00 e vendeu 32 unidades pelo clique, somando R$ 1.000,00. Deu lucro de R$ 54,00, margem de 5,4%.");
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
    expect(por("pausar").texto).toBe("Nenhuma campanha para pausar agora. Campanha não se pausa. Com o estoque acabando, o produto fica no preço cheio e o Ads continua ligado. Margem ruim se resolve subindo o ROAS.");
    expect(por("ativar")).toMatchObject({ texto: "Ativar campanha pausada é só depois de falar com o Cauã.", decisoes: [{ id: "parada" }] });
  });
  it("quem deu lucro, e quem está na frente em cada número", () => {
    expect(lista("lucro")).toMatchObject({ texto: "4 campanhas deram lucro na venda direta nos últimos 5 dias (16/03 a 20/03), somando R$ 64,00. O maior lucro vem primeiro.", decisoes: [{ id: "boa" }, { id: "ok" }, { id: "ruim" }, { id: "nova" }] });
    const ranking = (x: object) => responderLista({ assunto: "lista", recorte: "ranking", dia: null, ...x }, pronta()).texto;
    expect(ranking({ por: "margem" })).toMatch(/^As maiores margens da venda direta, nos últimos 5 dias \(16\/03 a 20\/03\):\n\n1\. Caneca boa: 18,0%\n2\. Caneca ok: 8,0%\n/);
    expect(ranking({ por: "lucro", menor: true })).toContain("1. Caneca preju: −R$ 10,00");
    expect(ranking({ por: "gasto" })).not.toContain("Caneca parada");
  });
  it("quantas são, e o que mudou nelas", () => {
    expect(lista("situacao")).toMatchObject({ texto: "5 campanhas ativas e 1 pausada. Ativar campanha pausada é só depois de falar com o Cauã.", decisoes: [{ id: "parada" }] });
    expect(lista("mudancas").texto).toBe("1 mudança nos últimos 5 dias (16/03 a 20/03):\n\n• Caneca nova: ROAS de 14,0 para 15,0 em 18/03");
    expect(lista("mudancas", "2026-03-19").texto).toBe("Não vi nenhuma mudança de ROAS nem de verba em 19/03.");
    expect(responderLista({ assunto: "lista", recorte: "mudancas", dia: "2026-03-17", desde: true, quem: true }, pronta()).texto).toMatch(/^1 mudança desde 17\/03:[^]*O Mercado Livre não conta quem mexeu\.$/);
  });
  it("amanhã: a lista sai amanhã, e diz quem termina a espera", () => {
    const amanha = (dia: string) => responderLista({ assunto: "lista", recorte: "esperar", dia: null, amanha: true }, pronta([CAMPANHAS[0], c("quase", { mudouRoas: { dia, de: 14, para: 15 } })]));
    expect(amanha("2026-03-16")).toMatchObject({ texto: "A lista de amanhã sai amanhã: a conta muda todo dia. 1 campanha termina a espera até lá. Para hoje ainda tem 1.", decisoes: [{ id: "quase" }] });
    expect(amanha("2026-03-19").texto).toContain("Nenhuma campanha termina a espera até lá.");
  });
  it("outro período: avisa que são sempre os 5 dias", () => {
    expect(responderLista({ assunto: "lista", recorte: "total", dia: null, periodo: true }, pronta()).texto).toContain("Eu olho sempre os últimos 5 dias. Para outro período, escolha as datas no alto da aba Ads.");
  });
});

describe("um dia só, e as que não venderam", () => {
  it("os números são dos 5 dias, e ele diz onde ver o dia", () => {
    expect(camp(CAMPANHAS[0].id, null, { numeros: true, dia: "2026-03-19" }).texto).toMatch(/\n\nEu olho sempre os 5 dias juntos\. Para ver só 19\/03, escolha o dia no alto da aba Ads\.$/);
    expect(camp(CAMPANHAS[0].id, null, { numeros: true }).texto).not.toContain("Para ver só");
  });
  it("lista quem gastou e não vendeu, a que mais gastou primeiro", () => {
    const sem = (l: LeituraPronta) => responderLista({ assunto: "lista", recorte: "prejuizo", dia: null, semVenda: true }, l);
    const parada = (id: string, gasto: number) => c(id, { gasto, receitaDireta: 0, lucroDireto: null, margemDireta: null });
    expect(sem(pronta([parada("p1", 5), parada("p2", 12), CAMPANHAS[0]]))).toMatchObject({ texto: expect.stringMatching(/^2 campanhas gastaram e não venderam pelo clique nos últimos 5 dias .*somando R\$\s17,00 de gasto/), decisoes: [{ id: "p2" }, { id: "p1" }] });
    expect(sem(pronta([CAMPANHAS[0]])).texto).toMatch(/^Toda campanha que gastou vendeu/);
  });
});

describe("uma margem solta, sem o nome da campanha", () => {
  const metas = { liquida: 10, bruta: 15 };
  const faixa = (x: object, nosPedidos = false) => responderFaixa({ assunto: "faixa", margem: 10, ...x }, metas, nosPedidos);
  it("10% não é o mesmo que mais de 10%", () => {
    expect(faixa({})).toMatch(/^No Ads: com 10,0% de margem na venda direta dos últimos 5 dias, não mexa\./);
    expect(faixa({ lado: "acima" })).toMatch(/^No Ads: com mais de 10,0% de margem na venda direta dos últimos 5 dias, a campanha está boa: mantenha o ROAS\. Só baixa 0,5 a partir de 12%/);
    expect(responderFaixa({ assunto: "faixa", margem: 12 }, metas, false)).toMatch(/dá para baixar o ROAS objetivo 0,5/);
    expect(faixa({ lado: "acima" })).toContain("Numa promoção: pode entrar.");
  });
  it("na aba Pedidos ela avisa que a margem dali é a bruta", () => {
    expect(faixa({ margem: 12 }, true)).toMatch(/^Aqui nos Pedidos a margem é a bruta, antes do Ads, e a meta dela é 15%\./);
    expect(faixa({ margem: 12 })).not.toContain("bruta");
  });
  it("a margem que uma promoção deixa responde só da promoção", () => {
    expect(faixa({ margem: 9, promocao: true })).toBe("Não entre. O mínimo é 10%.");
    expect(faixa({ margem: 12, promocao: true })).toMatch(/^Pode entrar\. O mínimo é 10%, depois da tarifa/);
    expect(faixa({ lado: "abaixo", promocao: true })).toBe("Não entre. O mínimo é 10%.");
    // "Mais de 8%" pode ser 9% ou 12%, e "menos de 15%" também.
    for (const x of [{ margem: 8, lado: "acima" }, { margem: 15, lado: "abaixo" }]) expect(faixa({ ...x, promocao: true })).toMatch(/^Só entre se sobrar 10% ou mais/);
  });
});
