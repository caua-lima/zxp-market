import { describe, expect, it } from "vitest";
import { acaoPedida, acharCampanhas, diaNaPergunta, entender, mesmaPergunta, parecidas, precoNaPergunta, respostaGuardada } from "./entender";
import { REGRAS_ADS } from "./regras-ads";
import { regrasEscritas } from "./regras-escritas";

/** Loja inventada. */
const CAMPANHAS = [
  { id: "cg-f", nome: "Caneca Grande - Full", produtos: ["Caneca Grande"], canal: "full" as const },
  { id: "cg-a", nome: "Caneca Grande - Agências", produtos: ["Caneca Grande"], canal: "agencias" as const },
  { id: "cp-f", nome: "Caneca Preta - Full", produtos: ["Caneca Preta"], canal: "full" as const },
  { id: "pf", nome: "P&F - Full", produtos: ["Prato e Faca"], canal: "full" as const },
  { id: "mix", nome: "CP, TG - Agências", produtos: ["Caneca Preta", "Tigela"], canal: "agencias" as const },
];
const HOJE = "2026-03-20"; // sexta-feira
const ctx = { hoje: HOJE, campanhas: CAMPANHAS, produtos: ["Caneca Preta Agências", "Tigela", "Garfo"], regras: regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 }), saber: [{ id: "s1", pergunta: "Posso fazer kit de duas canecas?" }] };
const ler = (p: string, aba = "ads") => entender(p, { ...ctx, aba });

describe("de qual campanha ela fala", () => {
  it("o nome inteiro escolhe, e o canal desempata", () => {
    expect(acharCampanhas("o que faço com a caneca grande?", CAMPANHAS)).toEqual(["cg-f", "cg-a"]);
    expect(acharCampanhas("posso subir a caneca grande do full", CAMPANHAS)).toEqual(["cg-f"]);
    expect(acharCampanhas("Caneca Grande - Agências", CAMPANHAS)).toEqual(["cg-a"]);
  });
  it("sigla, produto dentro da campanha e erro de digitação", () => {
    expect(acharCampanhas("mexo na P&F?", CAMPANHAS)).toEqual(["pf"]);
    expect(acharCampanhas("e o prato e faca?", CAMPANHAS)).toEqual(["pf"]);
    expect(acharCampanhas("a tigela tá ruim", CAMPANHAS)).toEqual(["mix"]);
    expect(acharCampanhas("canecca pretta no full", CAMPANHAS)).toEqual(["cp-f"]);
    expect(acharCampanhas("CP, TG", CAMPANHAS)).toEqual(["mix"]);
  });
  it("produto que está em duas campanhas traz as duas, sem misturar nomes", () => {
    expect(acharCampanhas("a caneca preta", CAMPANHAS).sort()).toEqual(["cp-f", "mix"]);
    // "Caneca" e "Tigela" são de produtos diferentes da mesma campanha: não formam um nome.
    expect(acharCampanhas("caneca grande", [...CAMPANHAS, { id: "x", nome: "XY - Full", produtos: ["Caneca Azul", "Prato Grande"], canal: "full" }]).sort()).toEqual(["cg-a", "cg-f"]);
  });
  it("duas campanhas na mesma pergunta", () => {
    expect(acharCampanhas("é melhor a tigela ou a caneca grande do full?", CAMPANHAS).sort()).toEqual(["cg-f"]);
    expect(acharCampanhas("é melhor a tigela ou a caneca grande?", CAMPANHAS).sort()).toEqual(["cg-a", "cg-f", "mix"]);
  });
  it("nome que não existe não vira outra campanha", () => {
    expect(acharCampanhas("o que faço com o garfo?", CAMPANHAS)).toEqual([]);
    expect(acharCampanhas("posso subir o roas?", CAMPANHAS)).toEqual([]);
  });
});

describe("o que ela quer fazer", () => {
  it("separa ROAS, verba e pausa", () => {
    expect(acaoPedida("posso subir o ROAS?")).toBe("subir_roas");
    expect(acaoPedida("abaixo o roas dela?")).toBe("baixar_roas");
    expect(acaoPedida("aumento a verba?")).toBe("subir_verba");
    expect(acaoPedida("posso cortar o orçamento")).toBe("cortar_verba");
    expect(acaoPedida("desligo essa campanha?")).toBe("pausar");
    expect(acaoPedida("posso ativar de novo?")).toBe("ativar");
    expect(acaoPedida("mexo nela?")).toBe("mexer");
  });
  it("contar que está baixo não é pedir para baixar", () => {
    expect(acaoPedida("o roas está baixo")).toBeNull();
    expect(acaoPedida("a margem caiu")).toBeNull();
  });
});

describe("preço e dia na frase", () => {
  it("lê o preço nos jeitos que se escreve", () => {
    expect(precoNaPergunta("posso entrar a R$ 45,90?")).toBe(45.9);
    expect(precoNaPergunta("promoção de 39,99 na caneca")).toBe(39.99);
    expect(precoNaPergunta("vender por 50 reais")).toBe(50);
    expect(precoNaPergunta("vendo por 1.250,00?")).toBe(1250);
    expect(precoNaPergunta("R$ 45.90")).toBe(45.9);
  });
  it("número que não é preço fica de fora", () => {
    expect(precoNaPergunta("nos últimos 5 dias")).toBeNull();
    expect(precoNaPergunta("margem de 10%")).toBeNull();
    expect(precoNaPergunta("promoção de 20/03")).toBeNull();
  });
  it("hoje, ontem, dia da semana e data", () => {
    expect(diaNaPergunta("por que caiu?", HOJE)).toEqual({ dia: HOJE, disse: false });
    expect(diaNaPergunta("margem de ontem", HOJE).dia).toBe("2026-03-19");
    expect(diaNaPergunta("e na quarta?", HOJE).dia).toBe("2026-03-18");
    expect(diaNaPergunta("na sexta passada", HOJE).dia).toBe("2026-03-13");
    expect(diaNaPergunta("margem do dia 12", HOJE).dia).toBe("2026-03-12");
    expect(diaNaPergunta("em 28/12", HOJE).dia).toBe("2025-12-28");
  });
});

describe("o assunto", () => {
  it("campanha com o que ela quer fazer", () => {
    expect(ler("posso pausar a caneca preta do full?")).toEqual({ assunto: "campanha", alvos: ["cp-f"], acao: "pausar", jaFez: false, certeza: true });
    expect(ler("caneca grande full", "dashboard")).toEqual({ assunto: "campanha", alvos: ["cg-f"], acao: null, jaFez: false, certeza: true });
    expect(ler("o que eu faço com a campanha da tigela?", "dashboard")).toMatchObject({ assunto: "campanha", alvos: ["mix"] });
  });
  it("quem já mexeu não está pedindo para mexer", () => {
    expect(ler("já subi o roas da tigela, e agora?")).toMatchObject({ assunto: "campanha", alvos: ["mix"], acao: null, jaFez: true });
  });
  it("palavra que ele não conhece tira a certeza", () => {
    expect(ler("posso subir o roas da tigela na black friday?")).toMatchObject({ assunto: "campanha", certeza: false });
    expect(ler("posso fazer um kit com a tigela?")).toEqual({ assunto: "outro" });
    expect(ler("posso fazer um kit com a tigela?", "dashboard")).toEqual({ assunto: "outro" });
    expect(ler("devolução paga pelo ML entra como prejuízo?")).toEqual({ assunto: "outro" });
  });
  it("lista do dia", () => {
    for (const p of ["o que eu faço agora?", "me dá um resumo dos últimos 5 dias", "como estão as campanhas?"]) expect(ler(p)).toEqual({ assunto: "lista", recorte: "tudo", dia: null });
    expect(ler("em qual campanha eu mexo?")).toEqual({ assunto: "lista", recorte: "mexer", dia: null });
    expect(ler("o que está dando prejuízo?")).toEqual({ assunto: "lista", recorte: "prejuizo", dia: null });
    expect(ler("quanto gastei em ads?")).toEqual({ assunto: "lista", recorte: "total", dia: null });
    expect(ler("quanto gastei em ads ontem?")).toEqual({ assunto: "lista", recorte: "total", dia: "2026-03-19" });
    expect(ler("o que eu faço no ads hoje?", "dashboard")).toEqual({ assunto: "lista", recorte: "tudo", dia: null });
  });
  it("pergunta sobre a regra", () => {
    const casos: [string, string][] = [
      ["quando eu subo o ROAS?", "subir-roas"], ["quanto eu subo o roas?", "subir-roas"], ["quando eu pauso uma campanha?", "pausar"], ["quando aumentar a verba?", "subir-verba"],
      ["quando cortar a verba?", "cortar-verba"], ["quantos dias eu espero depois de mexer?", "esperar"], ["quando entro numa promoção?", "promocao"], ["gastou e não vendeu nada, o que eu faço?", "sem-venda"],
      ["a campanha quase não aparece, o que faço?", "nao-aparece"], ["qual margem é boa?", "metas-de-margem"], ["o que eu posso fazer sozinha?", "autonomia"], ["quando eu baixo o ROAS?", "baixar-roas"],
    ];
    for (const [p, id] of casos) expect([p, ler(p)]).toEqual([p, { assunto: "regra", id }]);
  });
  it("margem do dia, com ou sem produto", () => {
    expect(ler("por que a margem caiu hoje?", "dashboard")).toEqual({ assunto: "margem_do_dia", dia: HOJE, produto: "" });
    expect(ler("qual produto puxou a margem de ontem?")).toEqual({ assunto: "margem_do_dia", dia: "2026-03-19", produto: "" });
    expect(ler("por que a margem da caneca preta caiu ontem?", "pedidos")).toEqual({ assunto: "margem_do_dia", dia: "2026-03-19", produto: "caneca preta" });
  });
  it("promoção, com e sem preço", () => {
    expect(ler("posso entrar na promoção da caneca preta a R$ 45,90?")).toEqual({ assunto: "promocao", preco: 45.9, produto: "caneca preta", canal: null, todos: false });
    expect(ler("qual o menor preço da tigela?", "custos")).toEqual({ assunto: "promocao", preco: null, produto: "tigela", canal: null, todos: false });
    expect(ler("posso baixar o preço da tigela?", "pedidos")).toEqual({ assunto: "promocao", preco: null, produto: "tigela", canal: null, todos: false });
    expect(ler("posso vender a tigela por 30 reais?", "pedidos")).toEqual({ assunto: "promocao", preco: 30, produto: "tigela", canal: null, todos: false });
  });
  it("promoção de um canal só, e a lista de todos os anúncios", () => {
    expect(ler("qual promoção eu entro na tigela full?")).toEqual({ assunto: "promocao", preco: null, produto: "tigela", canal: "full", todos: false });
    for (const p of ["quais promoções eu entro?", "tem promoção boa hoje?", "promoções", "o que eu faço nas promoções?", "olha as ofertas"]) expect([p, ler(p, "dashboard")]).toEqual([p, { assunto: "promocao", preco: null, produto: "", canal: null, todos: true }]);
    expect(ler("posso entrar a R$ 19,90?", "dashboard")).toEqual({ assunto: "promocao", preco: 19.9, produto: "", canal: null, todos: false });
  });
  it("cupom e desconto por quantidade não têm regra: não responde outra coisa no lugar", () => {
    for (const p of ["posso criar um cupom de 10%?", "faço desconto por quantidade na tigela?", "leve 2 pague 1 na caneca preta?"]) expect([p, ler(p, "dashboard")]).toEqual([p, { assunto: "outro" }]);
    expect(ler("o cupom entra na conta da promoção?", "dashboard")).toEqual({ assunto: "regra", id: "promocao" });
  });
  it("produto fora do Ads também vale para promoção", () => {
    expect(ler("dá para pôr o garfo na oferta relâmpago por R$ 19,90?")).toEqual({ assunto: "promocao", preco: 19.9, produto: "garfo", canal: null, todos: false });
  });
  it("estoque continua sendo estoque", () => {
    expect(ler("quanto tem de estoque da tigela?", "estoque")).toEqual({ assunto: "estoque" });
  });
  it("o que o dono já respondeu vem primeiro, e só com a pergunta quase igual", () => {
    expect(ler("posso fazer kit de duas canecas?")).toEqual({ assunto: "saber", id: "s1" });
    expect(respostaGuardada("posso fazer kit com a tigela e a faca?", ctx.saber)).toBeNull();
  });
  it("fora do que ele sabe, não inventa", () => {
    for (const p of ["qual a capital da França?", "oi", "como eu cadastro um fornecedor?"]) expect(ler(p, "dashboard")).toEqual({ assunto: "outro" });
  });
});

describe("a pergunta que ele já respondeu", () => {
  it("é a mesma com outras palavras em volta e com erro de digitação", () => {
    for (const [a, b] of [
      ["Posso mandar a caneca grande para o Full?", "Oi, eu posso mandar a caneca grande pro full"],
      ["Quando chega o pedido da fábrica?", "quando chega o pedidoo da fabrica"],
      ["Posso vender a tigela a R$ 19,90?", "pode vender a tigela a 19,90?"],
    ]) expect(mesmaPergunta(a, b), a).toBe(true);
  });
  it("trocar produto, preço, canal, o não ou o quando é outra pergunta", () => {
    for (const [a, b] of [
      ["Posso mandar a caneca grande para o Full na sexta?", "Posso mandar a caneca preta para o Full na sexta?"],
      ["Posso vender a tigela a R$ 19,90?", "Posso vender a tigela a R$ 29,90?"],
      ["Posso mandar a tigela para o Full?", "Posso mandar a tigela para as agências?"],
      ["Posso trocar a foto do anúncio?", "Posso não trocar a foto do anúncio?"],
      ["Quando mando a tigela para o Full?", "Como mando a tigela para o Full?"],
      ["Posso subir o preço do kit de natal?", "Posso baixar o preço do kit de natal?"],
    ]) expect(mesmaPergunta(a, b), a).toBe(false);
    expect(mesmaPergunta("", "")).toBe(false);
  });
  it("a parecida aparece como parecida, nunca como resposta", () => {
    const saber = [{ id: "a", pergunta: "Posso mandar a caneca grande para o Full na sexta?" }, { id: "b", pergunta: "Quem embala os pedidos?" }];
    expect(respostaGuardada("posso mandar a caneca preta para o full na sexta?", saber)).toBeNull();
    expect(parecidas("posso mandar a caneca preta para o full na sexta?", saber)).toEqual(["a"]);
    expect(parecidas("que horas a loja abre?", saber)).toEqual([]);
  });
});

describe("pergunta de outra coisa com o nome do produto", () => {
  it("na aba Ads, não vira resposta de campanha", () => {
    for (const p of ["posso trocar a foto principal da tigela?", "a foto da caneca grande ficou boa?", "quem embala a caneca preta?", "qual o tamanho da caixa da tigela?", "o título da caneca grande está bom?", "o cliente reclamou da tigela, e agora?"]) expect(ler(p).assunto, p).toBe("outro");
  });
  it("com o assunto do Ads ou uma ação dele, continua sendo", () => {
    for (const p of ["posso subir o roas da tigela no natal?", "e a caneca grande?", "tigela", "o que faço com a tigela?", "a tigela tá ruim", "pauso a caneca grande por causa da reforma?"]) expect(ler(p).assunto, p).toBe("campanha");
  });
});
