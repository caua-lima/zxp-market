import { describe, expect, it } from "vitest";
import { entender, type Entendimento } from "./entender";
import { REGRAS_ADS } from "./regras-ads";
import { regrasEscritas } from "./regras-escritas";

/** A mesma loja inventada de entender.test.ts. */
const ctx = {
  hoje: "2026-03-20", saber: [], produtos: ["Caneca Grande", "Tigela", "Garfo"], regras: regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 }),
  campanhas: [
    { id: "cg-f", nome: "Caneca Grande - Full", produtos: ["Caneca Grande"], canal: "full" as const },
    { id: "tg-f", nome: "Tigela - Full", produtos: ["Tigela"], canal: "full" as const },
  ],
};
const ler = (p: string, aba = "ads") => entender(p, { ...ctx, aba });
const seguir = (aba: string, ...ps: string[]) => { let antes: Entendimento | null = null; for (const p of ps) antes = entender(p, { ...ctx, aba, antes }); return antes; };
const historico = (casos: [string, object][], abas = ["ads"]) => { for (const [p, e] of casos) for (const aba of abas) expect(ler(p, aba), `${aba}: ${p}`).toEqual({ assunto: "historico", alvos: [], ...e }); };

describe("o que já deu certo", () => {
  it("em geral, em qualquer aba", () => {
    historico([
      ["o que deu certo?", { sobre: "geral" }], ["o que deu certo até hoje?", { sobre: "geral" }], ["o que mais funcionou?", { sobre: "geral" }], ["quais os padrões?", { sobre: "geral" }],
      ["o que o histórico mostra?", { sobre: "geral" }], ["o que você aprendeu com o histórico?", { sobre: "geral" }], ["o que você aprendeu com as mudanças?", { sobre: "geral" }], ["o que costuma funcionar?", { sobre: "geral" }],
      ["qual estratégia deu mais certo?", { sobre: "geral" }], ["tem padrão nas mudanças?", { sobre: "geral" }], ["o que não deu certo?", { sobre: "mudancas", tom: "nao" }],
    ], ["ads", "dashboard"]);
  });
  it("subir, baixar e mexer na verba", () => {
    historico([
      ["subir o ROAS funciona?", { sobre: "subir" }], ["adianta subir o roas?", { sobre: "subir" }], ["vale a pena subir o roas?", { sobre: "subir" }], ["subir o roas costuma dar certo?", { sobre: "subir" }],
      ["com 3% de margem subir o roas funciona?", { sobre: "subir", margem: 3 }], ["subir o roas resolve com -8%?", { sobre: "subir", margem: -8 }], ["por que subir o roas não funciona acima de 6%?", { sobre: "subir", margem: 7 }],
      ["baixar o roas dá certo?", { sobre: "baixar" }], ["aumentar a verba adianta?", { sobre: "verba" }], ["cortar a verba funciona?", { sobre: "verba" }], ["vale a pena aumentar a verba?", { sobre: "verba" }],
    ], ["ads", "dashboard"]);
  });
  it("quanto tempo leva, e o preço cheio com o estoque no fim", () => {
    historico([
      ["quanto tempo demora para fazer efeito?", { sobre: "tempo" }], ["demora quanto para dar resultado?", { sobre: "tempo" }], ["quando aparece o resultado?", { sobre: "tempo" }], ["em quantos dias o roas faz efeito?", { sobre: "tempo" }], ["subi o roas ontem, já dá pra ver resultado?", { sobre: "tempo" }], ["já subi o roas e não melhorou, o que eu faço?", { sobre: "tempo" }],
      ["tiro da promoção quando o estoque está acabando?", { sobre: "cheio" }], ["com o estoque acabando eu saio da promoção?", { sobre: "cheio" }], ["preço cheio vale a pena?", { sobre: "cheio" }],
    ]);
  });
  it("\"fazer efeito\" é do ROAS em qualquer aba, e nunca da promoção ou do preço", () => {
    historico([["quanto tempo demora pra fazer efeito?", { sobre: "tempo" }]], ["ads", "dashboard", "pedidos"]);
    for (const p of ["quanto tempo a promoção demora pra fazer efeito?", "o preço novo demora quanto pra fazer efeito?"]) for (const aba of ["ads", "dashboard"]) expect(ler(p, aba).assunto, `${aba}: ${p}`).not.toBe("historico");
  });
  it("as mudanças, só as boas ou só as ruins", () => {
    historico([
      ["quais mudanças deram certo?", { sobre: "mudancas", tom: "certo" }], ["quais mudanças deram errado?", { sobre: "mudancas", tom: "nao" }], ["o que eu mudei que não funcionou?", { sobre: "mudancas", tom: "nao" }],
      ["a última mudança da tigela deu certo?", { sobre: "mudancas", alvos: ["tg-f"] }], ["subir o roas da tigela deu certo?", { sobre: "mudancas", alvos: ["tg-f"] }],
      ["histórico da tigela", { sobre: "mudancas", alvos: ["tg-f"] }], ["o que já fiz na tigela?", { sobre: "mudancas", alvos: ["tg-f"] }], ["quantas vezes subi o roas da tigela?", { sobre: "mudancas", alvos: ["tg-f"] }], ["subi o roas da tigela e não adiantou", { sobre: "mudancas", alvos: ["tg-f"] }],
    ]);
  });
  it("quem melhorou, quem piorou, e a loja inteira mês a mês", () => {
    historico([["qual campanha mais melhorou?", { sobre: "quem", tom: "certo" }], ["quais campanhas pioraram?", { sobre: "quem", tom: "nao" }], ["o ads melhorou?", { sobre: "mes", mes: "" }], ["a gente tá melhorando no ads?", { sobre: "mes", mes: "" }], ["qual foi o melhor mês?", { sobre: "mes", mes: "" }]]);
  });
  it("o mês, com o ano certo", () => {
    historico([
      ["como foi o ads em fevereiro?", { sobre: "mes", mes: "2026-02" }], ["como foi o ads em outubro?", { sobre: "mes", mes: "2025-10" }], ["como foi o ads no mês passado?", { sobre: "mes", mes: "2026-02" }],
      ["quanto gastei de ads no mês?", { sobre: "mes", mes: "2026-03" }], ["me mostra o ads mês a mês", { sobre: "mes", mes: "" }], ["como foi janeiro?", { sobre: "mes", mes: "2026-01" }],
    ]);
    // Fora do Ads, o mês é o da loja, e quem mostra é o Dashboard.
    expect(ler("qual a margem do mês?", "dashboard")).toEqual({ assunto: "regra", id: "margem-do-mes" });
    expect(ler("quanto vendemos em fevereiro?", "dashboard")).toEqual({ assunto: "regra", id: "margem-do-mes" });
  });
});

describe("a promoção que o ML ajuda a pagar, e onde é preço", () => {
  it("se esse tipo de promoção rende", () => {
    historico([
      ["promoção com ajuda do ML funciona?", { sobre: "ajuda" }], ["promoção que o ML paga parte vale a pena?", { sobre: "ajuda" }], ["promoção em que o mercado livre paga parte rende mais?", { sobre: "ajuda" }], ["vale a pena promoção com tarifa reduzida?", { sobre: "ajuda" }],
      ["quando o ML ajuda na promoção vende mais?", { sobre: "ajuda" }], ["promoção que o ML ajuda a pagar rende?", { sobre: "ajuda" }], ["promoção com ajuda do ML deu certo na tigela?", { sobre: "ajuda", alvos: ["tg-f"] }],
    ], ["ads", "dashboard"]);
  });
  it("em quais campanhas o ROAS não resolve", () => {
    historico([
      ["onde é preço, e não ROAS?", { sobre: "preco" }], ["onde o problema é preço ou custo?", { sobre: "preco" }], ["quais campanhas o ROAS não resolve?", { sobre: "preco" }], ["em quais campanhas subir o ROAS não adianta?", { sobre: "preco" }],
      ["quais campanhas não chegam a 10% só com ROAS?", { sobre: "preco" }], ["quais campanhas não têm margem pra 10%?", { sobre: "preco" }], ["quais produtos o problema é o custo?", { sobre: "preco" }],
      ["o preço da tigela é o problema?", { sobre: "preco", alvos: ["tg-f"] }], ["na tigela é preço ou ROAS?", { sobre: "preco", alvos: ["tg-f"] }], ["qual o problema da tigela?", { sobre: "porque", alvos: ["tg-f"] }],
    ], ["ads", "dashboard"]);
  });
  it("as promoções de agora, o preço e o custo continuam onde estavam", () => {
    for (const p of ["qual promoção vale a pena?", "quais promoções valem a pena?", "vale a pena entrar na promoção?", "quais promoções o ML paga parte?"]) expect(ler(p), p).toMatchObject({ assunto: "promocao", todos: true });
    for (const p of ["onde eu mudo o preço?", "onde vejo o custo do produto?", "qual o custo da tigela?", "posso baixar o preço?", "quais produtos estão sem custo?", "o que é tarifa?", "qual a taxa do boleto?", "por que a taxa do boleto subiu?"]) expect(ler(p), p).toEqual({ assunto: "outro" });
    for (const p of ["o ROAS não resolve, o que faço?", "subir o ROAS não adianta?"]) expect(ler(p), p).toMatchObject({ assunto: "historico", sobre: "subir" });
  });
  it("por que a tarifa mudou é regra", () => {
    for (const p of ["por que a tarifa subiu?", "a taxa do ML aumentou?", "por que a tarifa do mercado livre mudou?", "a tarifa subiu, por quê?", "por que o ML tá cobrando mais tarifa?"]) for (const aba of ["ads", "dashboard"]) expect(ler(p, aba), `${aba}: ${p}`).toEqual({ assunto: "regra", id: "tarifa" });
  });
});

describe("de uma campanha", () => {
  const TG = { alvos: ["tg-f"] };
  it("o melhor ROAS, o que falta para uma margem e quanto dá com outro", () => {
    historico([
      ["qual o melhor roas da tigela?", { sobre: "melhor", ...TG }], ["qual roas deu mais lucro na tigela?", { sobre: "melhor", ...TG }], ["qual o roas ideal da tigela?", { sobre: "melhor", ...TG }],
      ["que roas eu preciso para dar 10% na tigela?", { sobre: "roas_para", margem: 10, ...TG }], ["qual roas a tigela precisa pra chegar em 12,5%?", { sobre: "roas_para", margem: 12.5, ...TG }],
      ["com roas 20 quanto a tigela dá de margem?", { sobre: "roas_para", roas: 20, ...TG }], ["roas 20 na tigela dá quanto?", { sobre: "roas_para", roas: 20, ...TG }], ["que roas dá 10%?", { sobre: "roas_para", margem: 10 }],
    ], ["ads", "dashboard"]);
  });
  it("por que caiu, só quando não é de um dia", () => {
    historico([["por que a margem da tigela caiu?", { sobre: "porque", ...TG }], ["por que a tigela está ruim?", { sobre: "porque", ...TG }], ["o que aconteceu com a tigela?", { sobre: "porque", ...TG }], ["por que a tigela não vende?", { sobre: "porque", ...TG }]]);
    expect(ler("por que a margem da tigela caiu hoje?", "dashboard")).toEqual({ assunto: "margem_do_dia", dia: "2026-03-20", produto: "tigela" });
    expect(ler("por que a margem da tigela caiu?", "dashboard")).toMatchObject({ assunto: "margem_do_dia" });
  });
  it("depois de falar de uma campanha, \"isso funciona?\" é dela, e \"e a caneca?\" troca", () => {
    expect(seguir("ads", "posso subir o roas da tigela?", "isso funciona?")).toEqual({ assunto: "historico", sobre: "subir", alvos: ["tg-f"] });
    expect(seguir("ads", "aumento a verba da tigela?", "costuma dar certo?")).toEqual({ assunto: "historico", sobre: "verba", alvos: ["tg-f"] });
    expect(seguir("ads", "qual o melhor roas da tigela?", "e a caneca grande?")).toEqual({ assunto: "historico", sobre: "melhor", alvos: ["cg-f"] });
    expect(seguir("ads", "subir o roas funciona?", "e a verba?")).toEqual({ assunto: "historico", sobre: "verba", alvos: [] });
    expect(seguir("ads", "como foi o ads em fevereiro?", "e em janeiro?")).toEqual({ assunto: "historico", sobre: "mes", alvos: [], mes: "2026-01" });
  });
});

describe("não rouba o que a regra responde", () => {
  it("decisão, espera, estoque, ROAS ideal e a conta de agora continuam onde estavam", () => {
    const casos: [string, object][] = [
      ["posso subir o roas da tigela?", { assunto: "campanha", acao: "subir_roas" }], ["vale a pena subir o roas da tigela?", { assunto: "campanha", acao: "subir_roas" }], ["quanto tempo eu espero depois de mexer?", { assunto: "regra", id: "esperar" }],
      ["quando eu subo o roas?", { assunto: "regra", id: "subir-roas" }], ["qual o roas ideal?", { assunto: "regra", id: "roas-ideal" }], ["margem de 4%, qual roas eu ponho?", { assunto: "faixa", margem: 4 }], ["qual o roas da tigela?", { assunto: "campanha", numeros: true }],
      ["quanto tempo dura o estoque da tigela?", { assunto: "estoque" }], ["o que mudou desde ontem?", { assunto: "lista", recorte: "mudancas" }], ["tiro a promoção da tigela?", { assunto: "promocao", sair: true }], ["quanto gastei nos últimos 30 dias?", { assunto: "lista", periodo: true }],
      ["por que o robô mandou pausar a tigela?", { assunto: "campanha", porque: true }], ["o que tá bom?", { assunto: "lista", recorte: "boas" }], ["mudo o roas de 18,9 para 20 da tigela?", { assunto: "campanha", valor: { de: "roas", n: 20 } }],
      ["subi o roas da tigela e piorou", { assunto: "campanha", jaFez: true }], ["o que eu mexi ontem?", { assunto: "lista", recorte: "mudancas" }], ["quantas vezes por dia eu olho?", { assunto: "regra", id: "rotina" }], ["quando mexeram na tigela?", { assunto: "campanha", mudou: "quando" }],
    ];
    for (const [p, e] of casos) expect(ler(p), p).toMatchObject(e);
  });
  it("com uma palavra que ele não conhece, não arrisca", () => {
    for (const p of ["o que deu certo na black friday?", "o papelão novo funciona?", "vale a pena abrir outra loja?", "quanto tempo demora a entrega?", "o que o contador aprendeu?"]) for (const aba of ["ads", "dashboard"]) expect(ler(p, aba).assunto, `${aba}: ${p}`).not.toBe("historico");
  });
});
