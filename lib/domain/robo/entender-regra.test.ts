import { describe, expect, it } from "vitest";
import { entender, type Entendimento } from "./entender";
import { REGRAS_ADS } from "./regras-ads";
import { regrasEscritas } from "./regras-escritas";

/** Perguntas que têm regra e chegam com as palavras da lista do dia. O erro aqui era responder outra coisa com convicção. */
const CAMPANHAS = [
  { id: "cg", nome: "Caneca Grande - Full", produtos: ["Caneca Grande"], canal: "full" as const },
  { id: "tg", nome: "Tigela - Agências", produtos: ["Tigela Funda"], canal: "agencias" as const },
];
const regras = regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 });
const ler = (p: string, aba: string) => entender(p, { campanhas: CAMPANHAS, produtos: ["Caneca Grande", "Tigela Funda", "Garfo de Mesa"], hoje: "2026-03-20", regras, saber: [], aba });
const nasAbas = (p: string, espero: Partial<Entendimento>, abas = ["ads", "dashboard"]) => { for (const aba of abas) expect(ler(p, aba), `${aba}: ${p}`).toMatchObject(espero); };

describe("a pergunta vai direto para a regra dela", () => {
  it("ACOS, CPC e conversão não decidem, e o número deles não é margem", () => {
    for (const p of ["o acos tá 12%, tá bom?", "o tacos tá 6%, tá bom?", "qual acos é bom?", "acos de 5% é ruim?"]) nasAbas(p, { assunto: "regra", id: "acos-e-tacos" });
    for (const p of ["o cpc tá alto, o que eu faço?", "a conversão caiu, o que eu faço?", "a taxa de conversão tá em 5%, tá bom?", "ctr baixo, mexo?"]) nasAbas(p, { assunto: "regra", id: "outros-numeros" });
    nasAbas("o que é cpc?", { assunto: "regra", id: "cliques-e-conversao" });
    nasAbas("tem impressão mas não tem clique", { assunto: "regra", id: "nao-aparece" });
  });
  it("por que 5 dias, e que margem olhar", () => {
    for (const p of ["por que 5 dias?", "posso usar 7 dias?", "e se eu olhar 30 dias?", "quantos dias eu olho?", "analiso o mês inteiro?"]) nasAbas(p, { assunto: "regra", id: "o-que-olhar" });
    for (const p of ["olho a margem do anúncio ou da campanha?", "por que não usa a margem total?", "venda indireta conta?", "a venda orgânica conta?"]) nasAbas(p, { assunto: "regra", id: "o-que-olhar" });
    // Quem já mexeu quer saber quanto esperar.
    for (const p of ["quantos dias eu espero pra olhar de novo?", "mudei o roas, espero quantos dias?"]) nasAbas(p, { assunto: "regra", id: "esperar" });
  });
  it("mexeu e não gostou: ainda não deu tempo", () => {
    for (const p of ["subi o roas e parou de vender, e agora?", "baixei o roas e gastou muito, volto?"]) nasAbas(p, { assunto: "regra", id: "esperar" });
    nasAbas("subi o roas da caneca grande e parou de vender", { assunto: "campanha", alvos: ["cg"], jaFez: true });
  });
  it("voltar a campanha, o estoque que chegou, a recomendação do Mercado Livre e o horário", () => {
    for (const p of ["quando volto a campanha que pausei?", "chegou estoque, o que eu faço?", "o estoque chegou, volto a campanha?"]) nasAbas(p, { assunto: "regra", id: "reativar" });
    for (const p of ["o ml recomendou baixar o roas, faço?", "apareceu uma recomendação do mercado livre, aceito?", "o mercado livre mandou aumentar a verba, aceito?"]) nasAbas(p, { assunto: "regra", id: "autonomia" });
    for (const p of ["mexo de manhã ou de tarde?", "posso mexer em várias campanhas no mesmo dia?"]) nasAbas(p, { assunto: "regra", id: "rotina" });
    nasAbas("você tem certeza?", { assunto: "regra", id: "confiar" });
    // Com o nome da campanha, quem responde é a ficha dela.
    nasAbas("o ml recomendou baixar o roas da caneca grande, faço?", { assunto: "campanha", alvos: ["cg"], acao: "baixar_roas" });
    nasAbas("quando volto a campanha da tigela?", { assunto: "campanha", alvos: ["tg"] });
  });
  it("o que entra em cada margem", () => {
    for (const p of ["bruta ou líquida?", "o imposto entra na margem?", "o ads entra na margem?", "a margem já desconta o frete?", "margem bruta de 12%, tá bom?"]) nasAbas(p, { assunto: "regra", id: "metas-de-margem" });
  });
  it("estratégia da campanha não tem regra, e o Ads de um modo geral é o total", () => {
    for (const p of ["posso mudar a estratégia da campanha?", "por que 6%?"]) nasAbas(p, { assunto: "outro" });
    for (const p of ["quanto o ads deu de lucro?", "o ads tá valendo a pena?", "o ads se paga?"]) nasAbas(p, { assunto: "lista", recorte: "total" });
    nasAbas("o cauã mexeu em alguma coisa hoje?", { assunto: "lista", recorte: "mudancas", dia: "2026-03-20" });
    nasAbas("o que você faria no lugar do cauã?", { assunto: "lista", recorte: "tudo" });
  });
});

describe("onde clicar, quem mexe, e ROAS ou verba", () => {
  it("como se muda no Mercado Livre não é a lista do dia", () => {
    for (const p of ["como eu mudo o roas no mercado livre?", "onde eu mudo a verba?", "como altero o orçamento da campanha?"]) nasAbas(p, { assunto: "regra", id: "como-mudar" });
    // "Como eu sei" quer a regra.
    nasAbas("como eu sei quando subir o roas?", { assunto: "regra", id: "subir-roas" });
    nasAbas("como eu subo o roas da caneca grande?", { assunto: "campanha", alvos: ["cg"] });
  });
  it("o robô não mexe sozinho", () => {
    for (const p of ["você pode mexer pra mim?", "o robô muda sozinho?", "você mexe nas campanhas?"]) nasAbas(p, { assunto: "regra", id: "quem-mexe" });
    nasAbas("o que você faria?", { assunto: "lista", recorte: "tudo" });
  });
  it("ROAS ou verba, e o tamanho do passo", () => {
    nasAbas("é melhor subir o roas ou cortar a verba?", { assunto: "regra", id: "cortar-verba" });
    nasAbas("é melhor baixar o roas ou aumentar a verba?", { assunto: "regra", id: "subir-verba" });
    nasAbas("mexo no roas ou na verba?", { assunto: "regra", id: "roas-ideal" });
    nasAbas("subo 0,5 ou 1?", { assunto: "regra", id: "subir-roas" });
    nasAbas("baixo meio?", { assunto: "regra", id: "baixar-roas" });
  });
  it("gastou e vendeu, sem o nome: a regra, e não a lista das boas", () => {
    nasAbas("gastou 50 reais e vendeu 1, tá bom?", { assunto: "regra", id: "roas-ideal" });
    nasAbas("gastou 50 reais e não vendeu nada, o que eu faço?", { assunto: "regra", id: "sem-venda" });
    for (const p of ["vendeu 3 no ads hoje, tá bom?", "o ads tá gastando demais hoje"]) nasAbas(p, { assunto: "lista", recorte: "total" });
    nasAbas("quais campanhas estão sem vender?", { assunto: "lista", recorte: "prejuizo", semVenda: true });
    nasAbas("vendeu pouco hoje, o que eu faço?", { assunto: "lista", recorte: "tudo" }, ["ads"]);
  });
  it("esqueceu, terminou, e o dia diferente", () => {
    nasAbas("esqueci de mexer ontem, e agora?", { assunto: "regra", id: "rotina" });
    for (const p of ["já fiz tudo da lista, e agora?", "fiz o que a lista mandou", "mexi em todas, e agora?"]) nasAbas(p, { assunto: "lista", recorte: "tudo", reler: true });
    for (const p of ["no feriado eu mexo?", "ano novo muda alguma coisa nas campanhas?"]) nasAbas(p, { assunto: "outro" });
    // Pausar tem regra em qualquer dia: só por estoque.
    nasAbas("posso parar todas as campanhas no fim de semana?", { assunto: "regra", id: "pausar" });
    nasAbas("o que significa mexer agora?", { assunto: "regra", id: "grupos-da-lista" });
  });
});

describe("com o nome da campanha", () => {
  it("a comparação e o limite não são um porém", () => {
    nasAbas("a margem da caneca grande passou de 10%, o que eu faço?", { assunto: "campanha", alvos: ["cg"], certeza: true });
    nasAbas("a caneca grande tá batendo no limite, aumento a verba?", { assunto: "campanha", alvos: ["cg"], acao: "subir_verba", certeza: true });
    nasAbas("a caneca grande tá com margem de 3%, subo quanto?", { assunto: "campanha", alvos: ["cg"], certeza: true });
    expect(ler("a caneca grande tá com margem de 3%, subo quanto?", "ads")).not.toHaveProperty("numeros");
    nasAbas("o roas da caneca grande tá em quanto?", { assunto: "campanha", alvos: ["cg"], numeros: true });
  });
  it("colocou um número no lugar do outro: é engano, e não preço", () => {
    nasAbas("coloquei 20 na caneca grande em vez de 19, tem problema?", { assunto: "campanha", alvos: ["cg"], jaFez: true, engano: true });
    nasAbas("posso vender a caneca grande por 19,90?", { assunto: "promocao", preco: 19.9 });
  });
  it("por que não vende, ou caiu depois do preço: o que mudou na conta dela", () => {
    for (const p of ["por que a margem da caneca grande tá baixa?", "por que a caneca grande não vendeu hoje?", "aumentei o preço da caneca grande e parou de vender"]) nasAbas(p, { assunto: "historico", sobre: "porque", alvos: ["cg"] }, ["ads"]);
  });
  it("quem deu prejuízo, lucro ou venda num dia: quer os nomes", () => {
    nasAbas("qual produto deu prejuízo ontem?", { assunto: "margem_do_dia", dia: "2026-03-19", quem: "prejuizo" });
    nasAbas("quem deu mais lucro hoje?", { assunto: "margem_do_dia", dia: "2026-03-20", quem: "lucro" });
    nasAbas("qual produto vendeu mais ontem?", { assunto: "margem_do_dia", quem: "venda" });
    for (const p of ["qual o prejuízo de ontem?", "qual foi o lucro de ontem?"]) expect(ler(p, "dashboard"), p).toEqual({ assunto: "margem_do_dia", dia: "2026-03-19", produto: "" });
    // O que derrubou a margem é outra conta, e sem o dia são os 5 dias do Ads.
    expect(ler("qual produto derrubou a margem ontem?", "dashboard")).toEqual({ assunto: "margem_do_dia", dia: "2026-03-19", produto: "" });
    nasAbas("quais campanhas estão dando prejuízo?", { assunto: "lista", recorte: "prejuizo" });
  });
  it("um dia só: os números são dos 5 dias, e ele avisa", () => {
    nasAbas("qual a margem da caneca grande ontem?", { assunto: "campanha", numeros: true, dia: "2026-03-19" }, ["ads"]);
    nasAbas("quanto a gente vendeu ontem?", { assunto: "margem_do_dia", dia: "2026-03-19" });
  });
});

describe("um número com % nem sempre é a margem do Ads", () => {
  it("o que o Mercado Livre paga, a tarifa e quanto falta", () => {
    nasAbas("o ml paga 3%, entro?", { assunto: "regra", id: "promocao" });
    nasAbas("a tarifa foi pra 14%, o que eu faço?", { assunto: "regra", id: "tarifa" });
    nasAbas("quanto falta pra 10%?", { assunto: "lista", recorte: "total" }, ["ads"]);
    nasAbas("quanto falta pra 10%?", { assunto: "margem_do_dia" }, ["dashboard"]);
    nasAbas("a margem de hoje tá 8%, tá ruim?", { assunto: "margem_do_dia", dia: "2026-03-20" });
    nasAbas("margem de 4%, o que eu faço?", { assunto: "faixa", margem: 4 });
  });
  it("acima e abaixo não são o número exato", () => {
    nasAbas("margem acima de 10%, o que faço?", { assunto: "faixa", margem: 10, lado: "acima" });
    nasAbas("a margem passou de 10%, mexo?", { assunto: "faixa", margem: 10, lado: "acima" });
    nasAbas("margem abaixo de 6%, o que eu faço?", { assunto: "regra", id: "subir-roas" });
    for (const p of ["margem acima de 6%, mexo?", "margem abaixo de 10%, mexo?", "a margem não chega a 10%, mexo?"]) nasAbas(p, { assunto: "regra", id: "roas-ideal" });
  });
  it("promoção com a margem dita. \"Promoção de 12%\" é o desconto, e não o que sobra", () => {
    nasAbas("entro numa promoção que sobra 9%?", { assunto: "faixa", margem: 9, promocao: true });
    nasAbas("entro na promoção que deixa menos de 10%?", { assunto: "faixa", margem: 10, lado: "abaixo", promocao: true });
    nasAbas("entro na promoção de 12%?", { assunto: "regra", id: "promocao" });
  });
});
