import { describe, expect, it } from "vitest";
import { entender, palavrasSoltas, type Entendimento } from "./entender";
import { acabaramDe, responderAcabando } from "./estoque-acabando";
import type { EstoqueNoCanal } from "./montar-ads";
import { analisarAds, momentoDe, REGRAS_ADS, type CampanhaDoRobo } from "./regras-ads";
import { regrasEscritas } from "./regras-escritas";
import type { LeituraPronta } from "./responder";

/** Loja inventada: a Tigela acaba amanhã e está em promoção, a Caneca acaba e está no preço cheio, o Prato tem estoque. */
const HOJE = "2030-03-10", promocao = { preco: 20, cheio: 30, anuncios: 1 };
const e = (produto: string, x: Partial<EstoqueNoCanal> = {}): EstoqueNoCanal => ({ produto, canal: "full", estoque: { unidades: 60, dias: 30, chegando: null }, promocao: null, ...x });
const TIGELA = e("Tigela", { estoque: { unidades: 5, dias: 1.4, chegando: { dia: "2030-03-15", unidades: 40 } }, promocao }), CANECA = e("Caneca", { canal: "agencias", estoque: { unidades: 6, dias: 3, chegando: null } }), PRATO = e("Prato", { promocao });
const camp = (id: string, nome: string, produtos: string[], x: Partial<CampanhaDoRobo> = {}): CampanhaDoRobo => ({
  id, nome, produtos, status: "ativa", canal: "full", anuncios: 1, verba: 50, roasAlvo: 15, gasto: 40, cliques: 90, impressoes: 9000, receitaDireta: 400, vendasDiretas: 20, lucroDireto: 32, margemDireta: 8, margemAntesAds: 18, lucroDeUmaVenda: 3,
  semCusto: false, faltaOntem: false, mudouRoas: null, mudouVerba: null, diasDoProduto: 200, estoque: { unidades: 60, dias: 30, chegando: null }, ...x,
});
const CAMPANHAS = [camp("t", "Tigela - Full", ["Tigela"], { estoque: TIGELA.estoque, promocao }), camp("p", "Prato - Full", ["Prato"])];
const leitura = (estoques?: EstoqueNoCanal[]): LeituraPronta => ({ campanhas: CAMPANHAS, analise: analisarAds(CAMPANHAS, momentoDe(HOJE, 12)), regras: REGRAS_ADS, hoje: HOJE, de: "2030-03-06", ate: HOJE, estoques });
const perguntar = (x: Partial<Extract<Entendimento, { assunto: "acabando" }>> = {}, estoques = [PRATO, CANECA, TIGELA]) => {
  const r = responderAcabando({ assunto: "acabando", produto: "", ...x }, leitura(estoques));
  return { texto: r.texto.replace(/\u00a0/g, " "), fichas: (r.fichas ?? []).map((f) => ({ ...f, porque: f.porque.replace(/\u00a0/g, " ") })) };
};

describe("o que está acabando", () => {
  it("a lista: primeiro quem está em promoção, com o preço cheio e o Ads ligado", () => {
    const { texto, fichas } = perguntar();
    expect(texto).toBe("2 produtos acabam antes de chegar mais. 1 está em promoção: tire e deixe no preço cheio.");
    expect(fichas.map((f) => [f.nome, f.titulo, f.grupo])).toEqual([["Tigela - Full", "Tire da promoção e deixe no preço cheio", "mexer"], ["Caneca - Agências", "Deixe no preço cheio", "deixar"]]);
    expect(fichas[0].porque).toBe("O estoque do Full dá para 1 dia (5 un) e a reposição só chega em 15/03. Hoje está a R$ 20,00 na promoção, e o preço cheio é R$ 30,00. No preço cheio, se vender, a margem é bem maior. Se não vender, o estoque dura até chegar mais.");
    expect(fichas[0].avisos).toEqual(["Deixe o Ads ligado, sem mexer na campanha Tigela - Full."]);
  });
  it("um só, e já no preço cheio", () => { expect(perguntar({}, [PRATO, CANECA]).texto).toBe("1 produto acaba antes de chegar mais. Ele não está em promoção."); });
  it("só os de tirar da promoção", () => {
    expect(perguntar({ tirar: true })).toMatchObject({ texto: "1 produto para tirar da promoção: o estoque acaba antes de chegar mais.", fichas: [{ nome: "Tigela - Full" }] });
    expect(perguntar({ tirar: true }, [PRATO, CANECA])).toMatchObject({ texto: "Nenhum produto para tirar da promoção agora. Só se tira quando o estoque acaba antes de chegar mais.", fichas: [] });
  });
  it("de um produto: o que fazer, ou quanto ainda dá", () => {
    expect(perguntar({ produto: "tigela" })).toMatchObject({ texto: "Tire da promoção e deixe no preço cheio.", fichas: [{ nome: "Tigela - Full" }] });
    expect(perguntar({ produto: "caneca" }).texto).toBe("Deixe no preço cheio.");
    expect(perguntar({ produto: "prato" })).toEqual({ texto: "Não está acabando.\n\n• Prato - Full: dá para 30 dias (60 un).", fichas: [] });
    expect(perguntar({ produto: "garfo" }).texto).toBe("Não achei anúncio no ar desse produto.");
  });
  it("o que já acabou: na lista e na pergunta do produto, com o dia em que chega mais", () => {
    const zerado = (produto: string, x: Partial<NonNullable<EstoqueNoCanal["estoque"]>> = {}) => e(produto, { estoque: { unidades: 0, dias: 0, chegando: null, ...x }, promocao: undefined }), MEIA = zerado("Meia", { chegando: { dia: "2030-03-13", unidades: 45 }, emCasa: 50 }), MEIA_AG = e("Meia", { canal: "agencias", estoque: { unidades: 50, dias: null, chegando: null } });
    expect(perguntar({}, [PRATO, CANECA, MEIA]).texto).toBe("1 produto acaba antes de chegar mais. Ele não está em promoção.\n\nJá acabou:\n\n• Meia - Full: chegam 45 un em 13/03.");
    // Primeiro o que chega antes. O que não tem nada a caminho fica numa linha só.
    expect(perguntar({}, [PRATO, zerado("Garfo"), MEIA, zerado("Faca", { emCasa: 8 }), zerado("Pires", { chegando: { dia: "2030-03-12", unidades: 9 } }), zerado("Bule")]).texto).toBe("Nenhum produto acaba antes de a reposição chegar.\n\nJá acabaram:\n\n• Pires - Full: chegam 9 un em 12/03.\n• Meia - Full: chegam 45 un em 13/03.\n• Faca - Full: tem 8 un em casa para mandar ao Full.\n• Sem nada a caminho: Garfo - Full e Bule - Full.");
    expect(perguntar({}, Array.from({ length: 8 }, (_, i) => zerado(`Item${i}`))).texto).toMatch(/Item4 - Full, Item5 - Full e mais 2\.$/);
    expect(perguntar({ produto: "meia" }, [PRATO, MEIA, MEIA_AG]).texto).toBe("Já acabou no Full.\n\n• Meia - Full: já acabou, e chegam 45 un em 13/03.\n• Meia - Agências: tem 50 un e não vendeu nos últimos 30 dias.");
    expect(perguntar({ produto: "meia" }, [MEIA]).texto).toMatch(/^Já acabou\.\n/);
    // Só os de tirar da promoção: o que acabou não tem o que tirar.
    expect(perguntar({ tirar: true }, [TIGELA, MEIA]).texto).toBe("1 produto para tirar da promoção: o estoque acaba antes de chegar mais.");
    expect(acabaramDe("meia", [PRATO, MEIA, MEIA_AG]).map((x) => x.canal)).toEqual(["full"]);
    expect(acabaramDe("meia", [PRATO, MEIA], "agencias")).toEqual([]);
    // Uma palavra em comum não basta: a meia fina não tem anúncio no ar, e não é esta.
    expect(acabaramDe("meia fina", [PRATO, MEIA], null, ["Meia", "Meia Fina"])).toEqual([]);
  });
  it("quando chega: o dia, e o que eu não vejo", () => {
    const zerada = (chegando: { dia: string; unidades: number } | null) => e("Meia", { estoque: { unidades: 0, dias: 0, chegando }, promocao: undefined }), chega = (x: EstoqueNoCanal[]) => perguntar({ produto: "meia", chega: true }, x);
    expect(chega([PRATO, zerada({ dia: "2030-03-13", unidades: 45 })])).toMatchObject({ texto: "Chega em 13/03.\n\n• Meia - Full: já acabou, e chegam 45 un em 13/03.\n\nEu só vejo os envios para o Full. Compra do fornecedor, pergunte para o Cauã." });
    expect(chega([PRATO, zerada(null)]).texto).toMatch(/^Não vi envio a caminho\.\n\n• Meia - Full: já acabou\.\n/);
    expect(responderAcabando({ assunto: "acabando", produto: "meia", chega: true }, leitura([zerada(null)])).perguntarAoDono).toBe(true);
    // Acabando de verdade: além do dia, o que fazer.
    expect(perguntar({ produto: "tigela", chega: true }, [TIGELA]).fichas?.map((f) => f.titulo)).toEqual(["Tire da promoção e deixe no preço cheio"]);
  });
  it("o que o dono está queimando fica na promoção, e o que não deu para ler é dito", () => {
    expect(perguntar({}, [{ ...TIGELA, queima: "queima de estoque" }]).fichas[0]).toMatchObject({ titulo: "Deixe a promoção como está", regra: "Este produto está em queima de estoque, por decisão do Cauã." });
    expect(perguntar({ tirar: true }, [{ ...TIGELA, queima: "queima de estoque" }]).fichas).toEqual([]);
    expect(perguntar({}, [PRATO, e("Garfo", { estoque: null })]).texto).toBe("Nenhum produto acaba antes de a reposição chegar. Não consegui ler o estoque de Garfo - Full agora.");
    expect(perguntar({}, [e("Garfo", { estoque: null })]).texto).toMatch(/^Não consegui ler o estoque agora/);
    expect(responderAcabando({ assunto: "acabando", produto: "" }, leitura()).texto).toMatch(/^Não consegui ler o estoque agora/);
  });
});

describe("as perguntas sobre estoque acabando", () => {
  const conhecidas = [{ id: "t", nome: "Tigela - Full", produtos: ["Tigela"], canal: "full" as const }, { id: "p", nome: "Prato - Full", produtos: ["Prato"], canal: "full" as const }], produtos = ["Tigela", "Prato", "Garfo"];
  const ler = (q: string, aba = "ads") => entender(q, { hoje: HOJE, aba, campanhas: aba === "ads" ? conhecidas : [], produtos, regras: regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 }), saber: [], antes: null });
  const nas2 = (casos: readonly (readonly [string, object])[]) => { for (const aba of ["ads", "dashboard"]) for (const [q, r] of casos) expect(ler(q, aba), `${q} (${aba})`).toEqual(r); };
  it("a lista da loja", () => {
    const lista = { assunto: "acabando", produto: "" };
    nas2([["quais produtos estão acabando?", lista], ["o que tá acabando?", lista], ["tem algum produto acabando?", lista], ["o que vai faltar?", lista], ["quais tão quase sem estoque?", lista], ["o que vai acabar antes da reposição?", lista], ["produtos acabando", lista], ["o que tá acabando e o que eu faço?", lista]]);
    nas2([["quais eu tiro da promoção?", { ...lista, tirar: true }], ["tem algum produto pra tirar da promoção?", { ...lista, tirar: true }]]);
  });
  it("a regra, quando é sobre a regra", () => {
    const regra = { assunto: "regra", id: "estoque-acabando" };
    nas2([["o estoque tá acabando, o que eu faço?", regra], ["quando eu tiro da promoção?", regra], ["por que tirar da promoção?", regra], ["o estoque chegou, volto pra promoção?", regra], ["o que eu faço com produto acabando?", regra]]);
    nas2([["quando eu entro numa promoção?", { assunto: "regra", id: "promocao" }], ["quando eu pauso?", { assunto: "regra", id: "pausar" }]]);
  });
  it("de um produto: a campanha dele, a promoção dele ou quanto tem", () => {
    const sair = { assunto: "promocao", preco: null, canal: null, todos: false, sair: true };
    nas2([["tiro a tigela da promoção?", { ...sair, produto: "tigela" }], ["tira o garfo da promoção?", { ...sair, produto: "garfo" }], ["tiro a tigela do full da promoção?", { ...sair, produto: "tigela", canal: "full" }], ["tiro a tigela do full?", { assunto: "outro" }], ["deixo a tigela no preço cheio?", { ...sair, produto: "tigela" }], ["quanto tem da tigela?", { assunto: "estoque" }], ["quanto tempo dura o estoque da tigela?", { assunto: "estoque" }]]);
    for (const q of ["a tigela vai acabar antes de chegar?", "a tigela está acabando", "o estoque da tigela tá acabando?", "a tigela acabou?", "a tigela full acabou?"]) nas2([[q, { assunto: "acabando", produto: "tigela" }]]);
    expect(ler("a tigela tá acabando, o que eu faço?")).toMatchObject({ assunto: "campanha", alvos: ["t"], certeza: true });
    expect(ler("tenho poucas unidades da tigela, o que faço?")).toMatchObject({ assunto: "campanha", alvos: ["t"], certeza: true });
    // Sem campanha, a ficha do produto.
    expect(ler("o garfo tá acabando, o que eu faço?")).toEqual({ assunto: "acabando", produto: "garfo" });
    expect(palavrasSoltas("deixo a tigela no preço cheio?", { campanhas: conhecidas, produtos })).toEqual([]);
  });
});
