import { describe, expect, it } from "vitest";
import { acaoPedida, acharCampanhas, campanhasCitadas, citamOProduto, diaNaPergunta, entender, falamDisso, mesmaPergunta, palavrasSoltas, parecidas, precoNaPergunta, QUASE_IGUAL, respostaGuardada, valorPedido, type Entendimento } from "./entender";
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
    for (const p of ["qual a capital da França?", "como eu cadastro um fornecedor?"]) expect(ler(p, "dashboard")).toEqual({ assunto: "outro" });
  });
});

describe("produto sem campanha, para onde ele vai e quando chega", () => {
  const com = { ...ctx, produtos: [...ctx.produtos, "Caneca Preta", "Tigela Preta Funda"] };
  const nas2 = (p: string, x = {}) => (["ads", "dashboard"] as const).map((aba) => entender(p, { ...com, aba, ...x }));
  it("uma palavra em comum não traz a campanha de outro produto", () => {
    expect(acharCampanhas("o que eu faço com a tigela preta funda?", CAMPANHAS)).toEqual(["cp-f", "mix"]);
    expect(campanhasCitadas("o que eu faço com a tigela preta funda?", com)).toEqual([]);
    for (const [p, ids] of [["o que eu faço com a caneca preta?", ["cp-f", "mix"]], ["e a tigela?", ["mix"]], ["mexo na CP, TG?", ["mix"]], ["tigela preta funda ou prato e faca?", ["pf"]]] as [string, string[]][]) expect(campanhasCitadas(p, com), p).toEqual(ids);
    expect(nas2("o que eu faço com a tigela preta funda?")[0]).toMatchObject({ assunto: "campanha", alvos: [] });
  });
  it("mandar para o Full ou para as agências é da operação, e não vira resposta de ROAS", () => {
    for (const p of ["a tigela pode ir pro full?", "por que a tigela não vai pro full?", "coloco a tigela no full?", "boto a tigela nas agências?", "a tigela vai para as agências?"]) for (const e of nas2(p)) expect(e, p).toEqual({ assunto: "outro" });
    // Falar do canal sem mandar nada para lá continua sendo da campanha, da promoção ou do histórico.
    expect(nas2("como vai a tigela no full?")[0]).toMatchObject({ assunto: "campanha", numeros: true });
    expect(nas2("coloco a tigela do full na promoção?")[0]).toMatchObject({ assunto: "promocao", produto: "tigela", canal: "full" });
    expect(nas2("tem algum problema na tigela no full?")[0]).toMatchObject({ assunto: "historico", sobre: "porque" });
  });
  it("quando chega é do estoque, e voltar para a campanha não é", () => {
    for (const p of ["quando chega a tigela?", "a tigela vai voltar?", "vai chegar mais tigela?", "tem tigela a caminho?", "chega quando a tigela?"]) for (const e of nas2(p)) if (p !== "chega quando a tigela?") expect(e, p).toEqual({ assunto: "acabando", produto: "tigela", chega: true });
    for (const p of ["tem tigela no full?", "ainda tem tigela nas agências?", "tem garfo em casa?"]) for (const e of nas2(p)) expect(e, p).toEqual({ assunto: "estoque" });
    expect(nas2("quando a tigela volta para a campanha?")[0]).toMatchObject({ assunto: "campanha" });
    expect(nas2("quando a tigela volta para a promoção?")[0].assunto).not.toBe("acabando");
    // Logo depois de falar de um produto, é o dele.
    for (const antes of [{ assunto: "acabando", produto: "tigela" }, { assunto: "campanha", alvos: ["pf"], acao: null, jaFez: false, certeza: true }] as Entendimento[]) expect(nas2("e quando chega mais?", { antes })[0]).toEqual({ assunto: "acabando", produto: antes.assunto === "campanha" ? "prato e faca" : "tigela", chega: true });
  });
  it("produto novo só é a campanha que não aparece quando a pergunta é de Ads", () => {
    for (const p of ["qual a margem de um produto novo?", "produto novo vai pro full?"]) for (const e of nas2(p)) expect(e, p).not.toMatchObject({ id: "nao-aparece" });
    for (const p of ["produto novo não aparece, o que eu faço?", "campanha de produto novo quase não aparece"]) expect(nas2(p)[0], p).toEqual({ assunto: "regra", id: "nao-aparece" });
  });
});

describe("a palavra do dono vem antes da regra que casou por acaso", () => {
  const saber = [{ id: "m", pergunta: "Qual a margem mínima de um produto novo?" }, { id: "f", pergunta: "Posso mandar a tigela para o Full?" }, { id: "k", pergunta: "Posso fazer kit?" }, { id: "t", pergunta: "Quando eu pauso uma campanha de teste?" }];
  const com = (p: string) => entender(p, { ...ctx, saber, aba: "ads" });
  it("quase a mesma pergunta não vira ficha de campanha nem regra", () => {
    for (const p of ["qual margem pro produto novo?", "tigela no full?", "a tigela vai pro full?"]) expect(com(p), p).toEqual({ assunto: "outro" });
    expect(com("o que eu faço com a tigela?")).toMatchObject({ assunto: "campanha", alvos: ["mix"] });
    expect(com("quando eu pauso uma campanha?")).toEqual({ assunto: "regra", id: "pausar" });
  });
  it("a pergunta dele inteira dentro da que ela fez é parecida, se tiver uma palavra só dela", () => {
    expect(parecidas("vale a pena montar um kit?", saber)).toEqual(["k"]);
    // Com uma palavra só, é parecida e não quase igual: não passa na frente de regra nem de campanha.
    expect(parecidas("vale a pena montar um kit?", saber, QUASE_IGUAL)).toEqual([]);
    expect(parecidas("vale a pena montar um kit de natal?", [{ id: "n", pergunta: "Posso fazer kit de Natal?" }], QUASE_IGUAL)).toEqual(["n"]);
    expect(parecidas("posso mexer na verba da tigela?", [{ id: "x", pergunta: "Posso mexer?" }])).toEqual([]);
    expect(mesmaPergunta("Devolução que o Mercado Livre pagou é prejuízo?", "devolução que o ml pagou é prejuízo?")).toBe(true);
    expect(mesmaPergunta("Devolução que o Mercado Livre pagou é prejuízo?", "devolução que o cliente pagou é prejuízo?")).toBe(false);
  });
  it("acha o que ele disse citando o produto, só se falar da mesma coisa", () => {
    const ditos = [{ id: "l", pergunta: "Quais produtos estão fora de linha?", resposta: "Tigela Preta Funda, Garfo de Mesa e Prato Raso." }], produtos = ["Tigela Preta Funda", "Caneca Preta", "Garfo de Mesa", "Prato Raso", "Tigela"];
    const cita = (p: string) => citamOProduto(p, ditos, produtos).map((x) => x.id);
    for (const p of ["tigela preta funda", "tigela preta", "garfo mesa", "garfo", "prato raso"]) expect(cita(p), p).toEqual(["l"]);
    // "Funda, Garfo" não é um produto, e "preta" é de dois.
    for (const p of ["funda garfo", "preta", "tigela", "caneca preta", ""]) expect(cita(p), p).toEqual([]);
    expect(falamDisso("o garfo de mesa saiu de linha?", "garfo mesa", ditos, produtos)).toHaveLength(1);
    expect(falamDisso("posso trocar a foto do garfo de mesa?", "garfo mesa", ditos, produtos)).toEqual([]);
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

/** Do jeito que se pergunta no dia a dia. Cada linha já foi respondida errado, ou podia ser. */
describe("perguntas do dia a dia", () => {
  const TIGELA = { assunto: "campanha", alvos: ["mix"] };
  it("na aba Ads", () => {
    const casos: [string, Partial<Entendimento>][] = [
      ["boa tarde, o que eu faço?", { assunto: "lista", recorte: "tudo" }], ["o que tá ruim?", { assunto: "lista", recorte: "prejuizo" }], ["o que tá bom?", { assunto: "lista", recorte: "boas" }], ["tem algo urgente?", { assunto: "lista", recorte: "mexer" }],
      ["qual campanha eu olho primeiro?", { assunto: "lista", recorte: "mexer" }], ["quais eu pauso?", { assunto: "lista", recorte: "mexer", acao: "pausar" }], ["qual campanha eu aumento a verba?", { assunto: "lista", acao: "subir_verba" }],
      ["subo o roas de todas?", { assunto: "lista", acao: "subir_roas", todas: true }], ["posso aumentar todas as verbas?", { assunto: "lista", acao: "subir_verba", todas: true }], ["quanto vendeu hoje?", { assunto: "lista", recorte: "total", dia: HOJE }],
      ["quanto gastei de ads no mês?", { assunto: "historico", sobre: "mes", mes: "2026-03" }], ["quanto gastei nos últimos 30 dias?", { assunto: "lista", recorte: "total", periodo: true }], ["ontem foi bom?", { assunto: "lista", recorte: "tudo", dia: "2026-03-19" }],
      ["vendemos bem ontem?", { assunto: "margem_do_dia", dia: "2026-03-19" }], ["quem puxou a margem pra baixo?", { assunto: "margem_do_dia", dia: HOJE }], ["quanto tempo dura o estoque da tigela?", { assunto: "estoque" }], ["quanto tem de tigela?", { assunto: "estoque" }],
      ["por que o robô mandou pausar a tigela?", { ...TIGELA, acao: "pausar", porque: true, certeza: true } as Partial<Entendimento>], ["não mexo na tigela?", { ...TIGELA, acao: null } as Partial<Entendimento>], ["quanto a tigela gastou?", { ...TIGELA, numeros: true } as Partial<Entendimento>],
      ["margem da tigela hoje", { ...TIGELA, numeros: true } as Partial<Entendimento>], ["posso subir o roas da tigela pra 25?", { ...TIGELA, acao: "subir_roas", valor: { de: "roas", n: 25 } } as Partial<Entendimento>],
      ["campanha com margem abaixo de 6, o que faço?", { assunto: "lista", recorte: "tudo" }], ["o que eu faço com o garfo?", { assunto: "campanha", alvos: [] }], ["margem de 4% o que eu faço?", { assunto: "faixa", margem: 4 }], ["-2,5% é ruim?", { assunto: "faixa", margem: -2.5 }],
    ];
    for (const [p, e] of casos) expect(ler(p), p).toMatchObject(e);
  });
  it("em qualquer aba, o nome do produto e o assunto bastam", () => {
    const casos: [string, Partial<Entendimento>][] = [
      ["o que eu faço hoje?", { assunto: "lista", recorte: "tudo" }], ["por onde eu começo?", { assunto: "lista", recorte: "mexer" }], ["pauso todas?", { assunto: "lista", acao: "pausar" }], ["posso subir a tigela?", TIGELA as Partial<Entendimento>],
      ["quanto vendeu ontem?", { assunto: "margem_do_dia", dia: "2026-03-19", produto: "" }], ["quantos pedidos teve hoje?", { assunto: "margem_do_dia", dia: HOJE }], ["resumo do dia", { assunto: "margem_do_dia", dia: HOJE }], ["qual minha margem?", { assunto: "margem_do_dia", dia: HOJE }],
      ["tigela a 39,90", { assunto: "promocao", preco: 39.9, produto: "tigela" }], ["a 34,90 a tigela dá quanto?", { assunto: "promocao", preco: 34.9, produto: "tigela" }], ["entro na campanha do Mercado Livre com a tigela?", { assunto: "promocao", produto: "tigela" }], ["tiro a promoção da tigela?", { assunto: "promocao", sair: true }],
    ];
    for (const [p, e] of casos) expect(ler(p, "dashboard"), p).toMatchObject(e);
  });
  it("o que tem regra escrita", () => {
    const casos: [string, string][] = [
      ["o que é roas?", "o-que-e-roas"], ["qual a diferença de roas e margem?", "o-que-e-roas"], ["o que é acos?", "acos-e-tacos"], ["por que o roas daqui é diferente do mercado livre?", "roas-do-ml"], ["o que é venda direta?", "o-que-olhar"], ["qual o roas ideal?", "roas-ideal"], ["roas 12 é bom?", "roas-ideal"],
      ["o que significa aprendendo?", "aprendizado"], ["posso mexer em campanha aprendendo?", "aprendizado"], ["quantas vezes por dia eu olho?", "rotina"], ["quando olho de novo?", "rotina"], ["posso subir 2 pontos de uma vez?", "subir-roas"], ["qual o máximo de roas?", "roas-ideal"], ["acabou o estoque, pauso?", "pausar"], ["produto sem estoque no full continua com ads?", "pausar"], ["posso confiar em você?", "confiar"], ["o cauã concorda?", "confiar"],
      ["qual a margem do mês?", "margem-do-mes"], ["posso mexer no roas de novo?", "esperar"], ["a campanha tá há 3 dias sem vender", "sem-venda"], ["as vendas de ontem não entraram, mexo?", "vendas-de-ontem"], ["quem é você?", "o-que-sei"], ["me ajuda", "o-que-sei"],
    ];
    for (const [p, id] of casos) for (const aba of ["ads", "dashboard"]) expect([p, aba, ler(p, aba)]).toEqual([p, aba, { assunto: "regra", id }]);
  });
  it("sem regra do dono, não encaixa numa parecida", () => {
    for (const p of ["aumento o preço da tigela?", "o preço da tigela tá bom?", "crio uma campanha nova pra tigela?", "coloco a tigela em outra campanha?", "tiro o anúncio da tigela da campanha?", "qual roas uso para começar?", "quanto de roas eu coloco num produto novo?", "posso mudar o título da tigela?", "quanto sobra por venda da tigela?"])
      for (const aba of ["ads", "dashboard"]) expect([p, aba, ler(p, aba)]).toEqual([p, aba, { assunto: "outro" }]);
  });
  it("a lista do robô em qualquer aba: o que falta, o que esperar, amanhã", () => {
    const casos: [string, Partial<Entendimento>][] = [
      ["me dá as sugestões", { recorte: "tudo" }], ["tem alguma coisa pra fazer?", { recorte: "tudo" }], ["tem mais alguma coisa?", { recorte: "tudo" }], ["só isso?", { recorte: "tudo" }], ["qual o próximo passo?", { recorte: "tudo" }], ["o que o cauã faria?", { recorte: "tudo" }],
      ["terminei, e agora?", { recorte: "tudo", reler: true }], ["já fiz tudo", { recorte: "tudo", reler: true }], ["quais tão esperando?", { recorte: "esperar" }], ["quais eu não mexo?", { recorte: "deixar" }], ["me mostra o que mexer", { recorte: "mexer" }],
      ["quem tá no prejuízo?", { recorte: "prejuizo" }], ["quem tá dando lucro?", { recorte: "lucro" }], ["o que eu faço amanhã?", { recorte: "esperar", amanha: true }], ["o que eu mexi ontem?", { recorte: "mudancas", dia: "2026-03-19" }],
    ];
    for (const [p, e] of casos) for (const aba of ["ads", "dashboard"]) expect(ler(p, aba), `${aba}: ${p}`).toMatchObject({ assunto: "lista", ...e });
  });
  it("quem está na frente, quantas são e o que mudou", () => {
    const casos: [string, Partial<Entendimento>][] = [
      ["qual campanha mais gasta?", { recorte: "ranking", por: "gasto" }], ["qual campanha vende menos?", { recorte: "ranking", por: "venda", menor: true }], ["qual campanha tem a maior margem?", { recorte: "ranking", por: "margem" }], ["qual campanha tem o menor roas?", { recorte: "ranking", por: "roas", menor: true }],
      ["o ads tá dando lucro?", { recorte: "total" }], ["tem campanha pausada?", { recorte: "situacao" }], ["quantas campanhas tem?", { recorte: "situacao" }], ["o que mudou desde ontem?", { recorte: "mudancas", dia: "2026-03-19", desde: true }], ["quem mexeu nas campanhas?", { recorte: "mudancas", quem: true }],
    ];
    for (const [p, e] of casos) expect(ler(p), p).toMatchObject({ assunto: "lista", ...e });
    // Vender mais é o que ela quer, não um ranking. E fora do Ads a venda não é a do clique.
    expect(ler("baixo o roas para vender mais?")).toEqual({ assunto: "regra", id: "baixar-roas" });
    expect(ler("qual produto vende mais?", "dashboard")).toEqual({ assunto: "outro" });
  });
  it("da campanha citada: por quê, quando mudou, já mexi, mexi errado", () => {
    const casos: [string, object][] = [
      ["por que a tigela tá esperando?", { porque: true, acao: null }], ["por que não posso subir a verba da tigela?", { porque: true, acao: "subir_verba" }], ["quando mexeram na tigela?", { mudou: "quando" }], ["quem mexeu na tigela?", { mudou: "quem" }],
      ["coloquei 20 no roas da tigela, tá certo?", { jaFez: true, valor: { de: "roas", n: 20 } }], ["mexi errado na tigela", { jaFez: true, engano: true }], ["qual roas eu ponho na tigela?", { acao: null, jaFez: false }],
      ["a tigela não vendeu hoje, pauso?", { acao: "pausar" }], ["não é melhor pausar a tigela?", { acao: null }], ["desisto da tigela?", { acao: "pausar" }], ["tiro a tigela do ads?", { acao: "pausar" }], ["invisto mais na tigela?", { acao: "subir_verba" }], ["tiro dinheiro da tigela?", { acao: "cortar_verba" }],
      ["a tigela se paga?", { numeros: true }], ["ainda compensa anunciar a tigela?", { numeros: true }], ["a tigela tá acabando, o que eu faço?", { acao: null }], ["posso mexer na tigela amanhã?", { acao: "mexer" }],
    ];
    for (const [p, e] of casos) for (const aba of ["ads", "dashboard"]) expect(ler(p, aba), `${aba}: ${p}`).toMatchObject({ ...TIGELA, certeza: true, ...e });
  });
  it("erro de digitação e o que o ditado do celular entende", () => {
    expect(ler("paussa a tigela")).toMatchObject({ ...TIGELA, acao: "pausar" });
    expect(ler("subo o roaz da tijela?")).toMatchObject({ ...TIGELA, acao: "subir_roas" });
    expect(ler("qual capanha mais gasta?")).toMatchObject({ recorte: "ranking", por: "gasto" });
    // Palavra de verdade a uma letra de outra não é consertada: "caixa" não é "baixa".
    expect(palavrasSoltas("a caixa da tigela", ctx)).toEqual(["caixa"]);
    expect(palavrasSoltas("esperando, mexendo, subiria, pausassem", ctx)).toEqual([]);
  });
  it("não concorda com a resposta", () => {
    for (const p of ["você errou", "isso tá errado", "não concordo", "tá errado o da tigela"]) expect(ler(p), p).toEqual({ assunto: "conversa", qual: "errou" });
    expect(ler("o roas da tigela tá errado?")).toMatchObject(TIGELA);
  });
  it("só tem palavra conhecida, e mesmo assim não é da campanha", () => {
    for (const p of ["posso mandar a tigela pro full?", "tiro a tigela do full?", "o anúncio da tigela foi pausado pelo mercado livre, o que eu faço?", "o anúncio da tigela tá pausado, ativo?", "a tigela perdeu a primeira página, o que eu faço?", "que horas eu entro amanhã?", "quanto tem no caixa?"])
      for (const aba of ["ads", "dashboard"]) expect([p, aba, ler(p, aba)]).toEqual([p, aba, { assunto: "outro" }]);
    // Metade da pergunta é de Ads: mostra a ficha, sem dizer sim nem não.
    for (const p of ["subo o preço ou o roas da tigela?", "chegou a tigela, o que eu faço?"]) expect(ler(p), p).toMatchObject({ ...TIGELA, certeza: false });
    expect(ler("chegou a tigela, volto a campanha?")).toMatchObject({ ...TIGELA, acao: "ativar", certeza: true });
    expect(ler("o robô mandou esperar na tigela, por quê?")).toMatchObject({ ...TIGELA, certeza: true });
    expect(ler("quando a campanha entra no prejuízo eu faço o quê?")).toMatchObject({ assunto: "lista", recorte: "prejuizo" });
  });
  it("cumprimento e pergunta pela metade", () => {
    for (const p of ["oi", "Bom dia!", "oi, tudo bem?", "olá, Cauã"]) expect(ler(p), p).toEqual({ assunto: "conversa", qual: "oi" });
    for (const p of ["obrigada!", "ok, valeu", "tá bom", "pronto"]) expect(ler(p), p).toEqual({ assunto: "conversa", qual: "obrigado" });
    for (const p of ["por quê?", "tem certeza?", "explica melhor", "não entendi"]) expect(ler(p), p).toEqual({ assunto: "incompleta" });
    expect(ler("oi, tudo bem? posso pausar a tigela?")).toMatchObject({ ...TIGELA, acao: "pausar", certeza: true });
    expect(palavrasSoltas("boa tarde, posso pausar a tigela?", ctx)).toEqual([]);
  });
  it("o número que ela propõe", () => {
    expect(valorPedido("subo o roas de 18,9 para 20?")).toEqual({ de: "roas", n: 20 });
    expect(valorPedido("coloco a verba em R$ 50?")).toEqual({ de: "verba", n: 50 });
    // "Em 1" é quanto subir; dias e % não são ROAS.
    expect(valorPedido("coloquei 20 no roas da tigela")).toEqual({ de: "roas", n: 20 });
    expect(valorPedido("ponho 15,5 de roas?")).toEqual({ de: "roas", n: 15.5 });
    for (const p of ["subo o roas em 1?", "o roas mudou em 5 dias", "margem de 6%, subo o roas?", "subo a tigela para 20?"]) expect(valorPedido(p), p).toBeNull();
  });
});

describe("a pergunta que continua a de antes", () => {
  const seguir = (aba: string, ...ps: string[]) => { let antes: Entendimento | null = null; for (const p of ps) antes = entender(p, { ...ctx, aba, antes }); return antes; };
  it("campanha: outra ação, outro canal, outro produto", () => {
    const base = "posso subir a verba da caneca grande do full?";
    expect(seguir("ads", base, "e se eu pausar?")).toMatchObject({ assunto: "campanha", alvos: ["cg-f"], acao: "pausar" });
    expect(seguir("ads", base, "posso pausar então?")).toMatchObject({ alvos: ["cg-f"], acao: "pausar" });
    expect(seguir("ads", base, "e a verba?")).toMatchObject({ alvos: ["cg-f"], acao: null });
    expect(seguir("ads", base, "e na agência?")).toMatchObject({ alvos: ["cg-a"], acao: "subir_verba" });
    expect(seguir("ads", base, "e a tigela?")).toMatchObject({ alvos: ["mix"], acao: "subir_verba" });
    expect(seguir("ads", base, "já subi")).toMatchObject({ alvos: ["cg-f"], jaFez: true });
    expect(seguir("ads", base, "coloco o roas em 20?")).toMatchObject({ alvos: ["cg-f"], valor: { de: "roas", n: 20 } });
  });
  it("campanha: o motivo, o depois e o que falta", () => {
    expect(seguir("ads", "posso pausar a tigela?", "por quê?")).toMatchObject({ assunto: "campanha", alvos: ["mix"], acao: "pausar", porque: true });
    expect(seguir("ads", "posso pausar a tigela?", "não entendi")).toMatchObject({ alvos: ["mix"], porque: true });
    expect(seguir("ads", "posso subir o roas da tigela?", "e depois?")).toEqual({ assunto: "regra", id: "esperar" });
    expect(seguir("ads", "quando mexeram na tigela?", "e a caneca grande do full?")).toMatchObject({ alvos: ["cg-f"], mudou: "quando" });
    expect(seguir("dashboard", "posso pausar a tigela?", "e agora?")).toMatchObject({ assunto: "lista", recorte: "tudo" });
    // Depois da margem do dia, "e agora?" não é sobre o Ads.
    expect(seguir("dashboard", "por que a margem caiu hoje?", "e agora?")).toEqual({ assunto: "incompleta" });
  });
  it("promoção: outro preço mantém o produto, outro produto larga o preço", () => {
    expect(seguir("dashboard", "posso vender a tigela a 39,90?", "e a 35?")).toMatchObject({ assunto: "promocao", produto: "tigela", preco: 35 });
    expect(seguir("dashboard", "posso vender a tigela a 39,90?", "e o garfo?")).toMatchObject({ assunto: "promocao", produto: "garfo", preco: null });
    expect(seguir("dashboard", "qual promoção vale para a tigela?", "e no full?")).toMatchObject({ assunto: "promocao", produto: "tigela", canal: "full" });
  });
  it("margem: outro dia e outro produto", () => {
    expect(seguir("dashboard", "por que a margem caiu hoje?", "e ontem?")).toEqual({ assunto: "margem_do_dia", dia: "2026-03-19", produto: "" });
    expect(seguir("dashboard", "por que a margem caiu ontem?", "e a tigela?")).toEqual({ assunto: "margem_do_dia", dia: "2026-03-19", produto: "tigela" });
  });
  it("pergunta que se explica sozinha não herda nada", () => {
    expect(seguir("ads", "posso pausar a tigela?", "quando eu pauso?")).toEqual({ assunto: "regra", id: "pausar" });
    expect(seguir("ads", "posso pausar a tigela?", "quais eu pauso?")).toMatchObject({ assunto: "lista", acao: "pausar" });
    expect(seguir("ads", "por que a margem caiu hoje?", "posso pausar a tigela?")).toMatchObject({ assunto: "campanha", alvos: ["mix"] });
    expect(seguir("dashboard", "por que a margem caiu hoje?", "e a promoção da tigela?")).toMatchObject({ assunto: "promocao", produto: "tigela" });
  });
});
