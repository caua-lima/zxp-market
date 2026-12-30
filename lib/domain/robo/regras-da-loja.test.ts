import { describe, expect, it } from "vitest";
import { entender, explicada } from "./entender";
import { REGRAS_ADS } from "./regras-ads";
import { REGRAS_DA_LOJA } from "./regras-da-loja";
import { regrasEscritas } from "./regras-escritas";

const regras = regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 });
const CAMPANHAS = [{ id: "tg", nome: "Tigela - Full", produtos: ["Tigela"], canal: "full" as const }];
const ler = (q: string, aba = "dashboard", saber: { id: string; pergunta: string }[] = []) => entender(q, { hoje: "2026-03-20", aba, campanhas: aba === "ads" ? CAMPANHAS : [], produtos: ["Caneca Preta", "Tigela", "Garfo"], regras, saber, antes: null });
const vai = (id: string, ...perguntas: string[]) => { for (const p of perguntas) for (const aba of ["dashboard", "ads"]) expect(ler(p, aba), `${aba}: ${p}`).toEqual({ assunto: "regra", id }); };
const naoVai = (...perguntas: string[]) => { for (const p of perguntas) for (const aba of ["dashboard", "ads"]) { const e = ler(p, aba); expect(e.assunto === "regra" && REGRAS_DA_LOJA.has(e.id), `${aba}: ${p} → ${JSON.stringify(e)}`).toBe(false); } };
const texto = (id: string) => regras.find((r) => r.id === id)!.resposta;

describe("as regras da loja, fora do Ads", () => {
  it("cada regra tem quem a reconheça, e o título dela chega nela", () => {
    const daqui = regras.filter((r) => r.pelaFrase);
    expect(new Set(daqui.map((r) => r.id))).toEqual(REGRAS_DA_LOJA);
    for (const r of daqui) vai(r.id, r.pergunta);
    expect(new Set(regras.map((r) => r.id)).size).toBe(regras.length);
  });
  it("cliente: 30 minutos, uma resposta só, e desconto é com o dono", () => {
    // Respondia 5 dias, a espera do Ads.
    vai("tempo-de-resposta", "em quanto tempo eu respondo uma pergunta?", "quanto tempo tenho pra responder o cliente?");
    vai("resposta-unica", "posso responder duas vezes a mesma pergunta?", "não sei responder a pergunta do cliente");
    vai("desconto-do-cliente", "o cliente pediu desconto, o que eu falo?", "pediram desconto", "o cliente quer um brinde", "posso dar desconto pro cliente?");
    vai("produto-errado", "cliente recebeu produto errado, o que eu faço?", "veio faltando uma unidade, o que faço?", "o cliente recebeu quebrado", "a tigela chegou quebrada");
    vai("cancelamento", "o cliente quer cancelar, o que eu faço?", "cancelo a venda?");
    vai("entrega-atrasada", "cliente perguntou cadê o pedido", "o pedido está atrasado, o que eu faço?");
    vai("nunca-dizer", "passo o whatsapp pro cliente?", "o cliente ameaçou avaliar mal");
    expect(texto("tempo-de-resposta")).toContain("até 30 minutos");
    expect(texto("responder-cliente")).toContain("até 30 minutos");
  });
  it("venda, preço e promoção", () => {
    vai("venda-caiu", "a venda caiu, o que eu olho?", "as vendas caíram, o que eu faço?", "vendeu pouco essa semana, o que eu faço?");
    vai("concorrente", "o concorrente está mais barato, baixo o preço?", "o concorrente baixou o preço");
    vai("mudar-preco", "posso mudar o preço?", "posso baixar o preço?", "aumento o preço da tigela?");
    vai("menor-preco", "como calculo o menor preço?");
    // Caía no estoque acabando, e mandava tirar.
    vai("promocao-abaixo", "a promoção ativa está abaixo de 10%, tiro?");
    vai("meta-e-margem", "entro numa promoção de 6% pra bater a meta?", "bateu a meta com margem ruim, vale?");
    vai("campanha-nova", "campanha nova começa com quanto de roas?", "qual verba coloco numa campanha nova?", "qual roas uso para começar?", "quanto de roas eu coloco num produto novo?");
    expect(texto("menor-preco")).toContain("18 ÷ 0,72 = R$ 25,00");
  });
  it("compra, contagem e financeiro", () => {
    vai("comprar", "quando eu peço pro fornecedor?", "preciso de quantos dias pra comprar?");
    vai("contagem-diferente", "contaram diferente do sistema, e agora?");
    vai("lancar-despesa", "como lanço uma despesa?");
    vai("compra-nao-e-despesa", "boleto do fornecedor é despesa?");
    vai("pagou-registra", "paguei o boleto, o que eu faço?", "o saldo não bate com o banco");
    vai("boleto-estranho", "chegou um boleto que não conheço", "pago um boleto que não estava previsto?");
    vai("quem-paga", "quem paga os boletos?", "eu posso pagar o boleto?", "pago o boleto hoje?", "vence um boleto hoje, o que eu faço?", "como eu pago um boleto?");
    naoVai("quais boletos vencem hoje?", "quanto tenho para pagar de boleto?", "qual a taxa do boleto?");
    vai("reserva", "posso tirar dinheiro do cofrinho?", "antecipo o empréstimo?");
  });
  it("não toma a pergunta de ninguém", () => {
    naoVai("quem está esperando resposta?", "tem reclamação aberta?", "como está a meta?", "qual a meta de margem?", "quais promoções valem a pena?", "tiro a tigela da promoção?", "posso vender a tigela a 19,90?", "baixo o preço da tigela?", "qual o preço mínimo da tigela?",
      "por que a tigela está melhor que o concorrente?", "a venda caiu ontem?", "por que a margem caiu ontem?", "quantos dias eu espero depois de mexer?", "por que a tigela vende pouco no ads?", "subo o preço ou o roas da tigela?", "quando chega o aviso de boleto?", 
      "o que mando pro full?", "quando chega a tigela?", "qual a diferença entre cancelado e devolvido?", "a campanha nova não aparece", "quantas vendas canceladas teve?", "quem é você?");
  });
  it("a palavra do dono vem antes, e palavra desconhecida não vira um porém", () => {
    expect(ler("o cliente pediu desconto, o que eu falo?", "dashboard", [{ id: "s", pergunta: "O cliente pediu desconto, o que eu falo?" }])).toEqual({ assunto: "saber", id: "s" });
    for (const p of ["whatsapp", "brinde", "cofrinho"]) expect(explicada(p, { assunto: "regra", id: "reserva" })).toBe(true);
    expect(explicada("whatsapp", { assunto: "regra", id: "subir-roas" })).toBe(false);
  });
});
