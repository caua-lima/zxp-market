import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOPICOS } from "@/lib/domain/ajuda";
import { analisarAds, momentoDe, REGRAS_ADS, type CampanhaDoRobo } from "@/lib/domain/robo/regras-ads";
import type { LeituraPronta } from "@/lib/domain/robo/responder";

/** Quem responde o quê: a regra na hora, a IA só no que a regra não entendeu, e o "não sei" quando nenhuma das duas sabe. */
const rede = vi.fn(), lerAds = vi.fn();
vi.mock("@/lib/api/authed-fetch", () => ({ authedFetch: (...a: unknown[]) => rede(...a) }));
vi.mock("./rotina", async () => ({ ...(await vi.importActual<object>("./rotina")), lerTarefas: async () => null }));
vi.mock("@/lib/firebase/data", () => ({ watchTasks: vi.fn() }));
vi.mock("@/lib/firebase/client", () => ({ getFirebase: vi.fn() }));
vi.mock("./leitura", () => ({ lerAds: (forcar?: boolean) => lerAds(forcar) }));
vi.mock("@/lib/domain/periodos", async (o) => ({ ...(await o<typeof import("@/lib/domain/periodos")>()), hojeNaOperacao: () => "2026-03-20" }));
const { pensar } = await import("./pensar");

const c = (id: string, nome: string, x: Partial<CampanhaDoRobo> = {}): CampanhaDoRobo => ({
  id, nome, produtos: [nome.split(" - ")[0]], status: "ativa", canal: "full", anuncios: 1, verba: 30, roasAlvo: 15, gasto: 20, cliques: 60, impressoes: 5000, receitaDireta: 200, vendasDiretas: 5, lucroDireto: 8, margemDireta: 4,
  margemAntesAds: 14, lucroDeUmaVenda: 5, semCusto: false, faltaOntem: false, mudouRoas: null, mudouVerba: null, diasDoProduto: 300, estoque: { unidades: 100, dias: 40, chegando: null }, ...x,
});
const CAMPANHAS = [c("1", "Caneca Grande - Full"), c("2", "Tigela - Full", { margemDireta: 8, lucroDireto: 16 })];
const LEITURA: LeituraPronta = { campanhas: CAMPANHAS, analise: analisarAds(CAMPANHAS, momentoDe("2026-03-20", 12)), regras: REGRAS_ADS, hoje: "2026-03-20", de: "2026-03-16", ate: "2026-03-20" };
const base = { aba: "ads", metas: { liquida: 10, bruta: 15 }, produtos: ["Caneca Grande", "Tigela", "Garfo"], saber: [], ia: true, conversa: [], antes: null };
const daIA = (r: object, status = 200) => new Response(JSON.stringify(status === 200 ? { r } : r), { status });
const pediuIA = () => rede.mock.calls.filter(([u]) => u === "/api/robo/conversa").map(([, i]) => JSON.parse((i as { body: string }).body) as Record<string, unknown>);
beforeEach(() => { rede.mockReset(); lerAds.mockReset().mockResolvedValue(LEITURA); });

describe("pensar", () => {
  it("o que tem regra sai na hora, sem gastar com IA", async () => {
    expect((await pensar("posso subir o roas da caneca grande?", base)).texto).toBe("Pode. Suba o ROAS objetivo de 15,0 para 15,5.");
    expect((await pensar("quando eu pauso?", base)).texto).toMatch(/^Você não pausa/);
    expect((await pensar("boto mais grana na tigela?", base)).texto).toMatch(/^Não aumente a verba\./);
    expect((await pensar("4% de margem, o que eu faço?", base)).texto).toBe("No Ads: com 4,0% de margem na venda direta dos últimos 5 dias, suba o ROAS objetivo 0,5 e espere 5 dias. Se ela gasta 70% da verba do dia ou mais, suba 2,0 e deixe a verba como está. Me diga a campanha que eu confiro o resto.\n\nNuma promoção: não entre. O mínimo é 10%.");
    expect((await pensar("obrigada!", base)).perguntarAoDono).toBeUndefined();
    expect(rede).not.toHaveBeenCalled();
  });
  it("fora da aba Ads, só lê o Mercado Livre quando a pergunta é de campanha", async () => {
    expect((await pensar("o que eu faço com a tigela?", { ...base, aba: "dashboard" })).decisoes?.map((d) => d.id)).toEqual(["2"]);
    lerAds.mockClear();
    await pensar("quando eu entro numa promoção?", { ...base, aba: "dashboard" });
    await pensar("posso trocar a foto da tigela?", { ...base, aba: "dashboard", ia: false });
    expect(lerAds).not.toHaveBeenCalled();
  });
  it("palavra que a regra não conhece: a IA lê, e quem responde é a regra", async () => {
    rede.mockResolvedValue(daIA({ tipo: "encaminhar", e: { assunto: "campanha", alvos: ["2"], acao: "subir_verba", jaFez: false, certeza: true } }));
    const r = await pensar("dou um gás na tigela?", base);
    expect(r).toMatchObject({ texto: expect.stringMatching(/^Não aumente a verba\./), e: { assunto: "campanha", alvos: ["2"] } });
    const [p] = pediuIA();
    expect(p).toMatchObject({ pergunta: "dou um gás na tigela?", aba: "ads", ads: { campanhas: [{ id: "1", acao: "subir_roas" }, { id: "2", acao: "deixar" }] } });
  });
  it("o que já deu certo sai do histórico guardado, sem ler o Ads nem gastar com IA", async () => {
    const subir = ["prejuizo", "zero", "pouca", "boa", "sem_venda"].map((id) => ({ id, vezes: 0, medidas: 0, certo: 0, nao: 0, antes: {}, depois: {}, parada: null }));
    const h = { de: "2026-01-01", ate: "2026-03-19", entrega: 0.6, mudancas: [], subir, ritmo: [], ajudas: [], verbaNoLimite: { dias: 0, total: 0 }, campanhas: { "2": { nome: "Tigela - Full", fases: [{ roas: 12, de: "2026-01-01", ate: "2026-03-19", j: {} }], melhor: null, recente: {}, diagnostico: null } }, cheios: [], meses: [{ mes: "2026-02", dias: 28, gasto: 100, venda: 1000, lucro: 50, margem: 5 }] };
    rede.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ h, faltam: 0, antigas: 0 }), { status: 200 })));
    const mes = await pensar("como foi o ads em fevereiro?", { ...base, aba: "dashboard" });
    expect(mes.texto.replace(/\u00a0/g, " ")).toBe("Em fevereiro, o Ads gastou R$ 100,00 e vendeu R$ 1.000,00 pelo clique. Deu lucro de R$ 50,00, margem de 5,0%.");
    expect(mes.e).toMatchObject({ assunto: "historico", sobre: "mes" });
    expect(pediuIA()).toEqual([]);
    // Da campanha: vem a ficha dela junto, com a decisão da regra.
    expect(await pensar("qual o melhor roas da tigela?", base)).toMatchObject({ texto: expect.stringMatching(/^Nenhum ROAS dela deu lucro/), decisoes: [{ id: "2", acao: "deixar" }] });
    expect(pediuIA()).toEqual([]);
  });
  it("o que está acabando sai da leitura do Ads, e a regra oferece a lista", async () => {
    const estoques = [{ produto: "Tigela", canal: "full" as const, estoque: { unidades: 5, dias: 1, chegando: null }, promocao: { preco: 20, cheio: 30, anuncios: 1 } }];
    lerAds.mockResolvedValue({ ...LEITURA, estoques });
    expect(await pensar("o que está acabando?", { ...base, aba: "dashboard" })).toMatchObject({ texto: "1 produto acaba antes de chegar mais. Ele está em promoção: tire e deixe no preço cheio.", fichas: [{ nome: "Tigela - Full", grupo: "mexer" }] });
    expect((await pensar("o estoque tá acabando, o que eu faço?", base)).seguintes).toEqual(["O que está acabando?", "Quais eu tiro da promoção?"]);
    expect(rede).not.toHaveBeenCalled();
  });
  it("tirar da promoção: sim se o estoque acaba, e com o dono em qualquer outro caso", async () => {
    const ficha = { id: "MLB1", nome: "Tigela - Full", produto: "Tigela", canal: "full", titulo: "Já está numa promoção boa", porque: "", regra: "", avisos: [], grupo: "deixar", contas: [], emPromocao: { nome: "Oferta", preco: 20, cheio: 30, noCheio: null } };
    const comEstoque = (dias: number | null) => [{ produto: "Tigela", canal: "full" as const, estoque: dias == null ? null : { unidades: 5, dias, chegando: null }, promocao: null }];
    const tirar = async (f: object, dias: number | null, q = "tiro a tigela da promoção?") => { rede.mockResolvedValue(new Response(JSON.stringify({ texto: "Não tem promoção para entrar agora.", fichas: [f] }), { status: 200 })); lerAds.mockResolvedValue({ ...LEITURA, estoques: comEstoque(dias) }); return pensar(q, base); };
    expect(await tirar(ficha, 1)).toMatchObject({ texto: "Sim. O estoque está acabando: deixe no preço cheio.", promocoes: [{ titulo: "Tire da promoção e deixe no preço cheio", tirar: true }] });
    expect(await tirar(ficha, 40)).toMatchObject({ texto: expect.stringMatching(/^O estoque dele não está acabando.*fale com o Cauã\.$/), perguntarAoDono: true });
    expect((await tirar(ficha, null)).texto).toMatch(/^Não consegui ler o estoque dele agora/);
    expect((await tirar({ ...ficha, emPromocao: { ...ficha.emPromocao, queima: "queima de estoque" } }, 1)).texto).toBe("Não. Este produto está em queima de estoque, por decisão do Cauã.");
    expect((await tirar({ ...ficha, emPromocao: undefined }, 1)).texto).toBe("Ele não está em promoção agora: já está no preço cheio.");
    // O outro anúncio dele acaba e já está no preço cheio: diz qual é qual.
    const agencias = { ...ficha, id: "MLB2", nome: "Tigela - Agências", canal: "agencias" }, full = { ...ficha, emPromocao: undefined };
    rede.mockResolvedValue(new Response(JSON.stringify({ texto: "", fichas: [full, agencias] }), { status: 200 }));
    lerAds.mockResolvedValue({ ...LEITURA, estoques: [...comEstoque(1), { produto: "Tigela", canal: "agencias", estoque: { unidades: 90, dias: 40, chegando: null }, promocao: { preco: 20, cheio: 30, anuncios: 1 } }] });
    expect((await pensar("tiro a tigela da promoção?", base)).texto).toBe("Tigela - Full: o estoque está acabando, e ele já está no preço cheio. Deixe assim.\n\nO estoque de Tigela - Agências não está acabando, e a regra só manda tirar da promoção nesse caso. Para tirar por outro motivo, fale com o Cauã.");
    // O do Full acabou de vez e saiu do ar: ele nem vem nas promoções, mas é dele que ela pode estar falando.
    const zerado = { produto: "Tigela", canal: "full" as const, estoque: { unidades: 0, dias: 0, chegando: { dia: "2026-03-28", unidades: 45 } } }, comAg = [zerado, { produto: "Tigela", canal: "agencias" as const, estoque: { unidades: 50, dias: null, chegando: null }, promocao: null }];
    rede.mockResolvedValue(new Response(JSON.stringify({ texto: "", fichas: [agencias] }), { status: 200 }));
    lerAds.mockResolvedValue({ ...LEITURA, estoques: comAg });
    expect((await pensar("tiro a tigela da promoção?", base)).texto).toMatch(/^Tigela - Full: já acabou, e chegam 45 un em 28\/03\. Nesse não tem o que tirar\.\n\nO estoque de Tigela - Agências não está acabando/);
    rede.mockResolvedValue(new Response(JSON.stringify({ texto: "Não achei anúncio ativo deste produto.", fichas: [] }), { status: 200 }));
    expect((await pensar("tiro a tigela do full da promoção?", base)).texto).toBe("Tigela - Full: já acabou, e chegam 45 un em 28/03.\n\nCom o anúncio fora do ar não tem promoção para mexer.");
    rede.mockResolvedValue(new Response(JSON.stringify({ texto: "Não achei anúncio ativo deste produto.", fichas: [] }), { status: 200 }));
    expect((await pensar("tiro o garfo da promoção?", base)).texto).toBe("Não achei anúncio ativo deste produto.");
    // Sem perguntar de sair: a promoção que estava boa também cai quando o estoque acaba.
    expect(await tirar(ficha, 1, "promoção da tigela")).toMatchObject({ texto: "O estoque está acabando: tire da promoção e deixe no preço cheio.", promocoes: [{ tirar: true }] });
  });
  it("o que o dono ensinou vem antes da ajuda do sistema, e aparece quando a pergunta cita o produto", async () => {
    const saber = [{ id: "f", pergunta: "Posso mandar a tigela para o Full?", resposta: "Não. Ela é só das agências.", por: "Ana", em: 0 }, { id: "l", pergunta: "Quais produtos estão fora de linha?", resposta: "Prato Raso Azul e Garfo.", por: "Ana", em: 0 }];
    const com = { ...base, ia: false, saber, produtos: [...base.produtos, "Prato Raso Azul"] };
    expect(await pensar("a tigela pode ir pro full?", com)).toMatchObject({ texto: "O Cauã já respondeu parecido. Veja se serve:", saberes: [{ id: "f" }], perguntarAoDono: true });
    expect(await pensar("o prato raso azul saiu de linha?", com)).toMatchObject({ texto: "Isso eu não sei com certeza. O Cauã já respondeu parecido. Veja se serve:", saberes: [{ id: "l" }] });
    // Não tem anúncio no ar nem nada a caminho: o que ele disse explica.
    lerAds.mockResolvedValue({ ...LEITURA, estoques: [{ produto: "Tigela", canal: "full", estoque: { unidades: 50, dias: 30, chegando: null }, promocao: null }] });
    expect(await pensar("vai chegar mais prato raso azul?", com)).toMatchObject({ texto: "Não achei anúncio no ar desse produto.\n\nO Cauã já falou deste produto:", saberes: [{ id: "l" }] });
    expect((await pensar("quando chega a tigela?", com)).saberes).toBeUndefined();
    // Nem campanha ele tem.
    expect(await pensar("o que eu faço com o prato raso azul?", com)).toMatchObject({ texto: expect.stringMatching(/^Não achei campanha com esse produto\.[\s\S]*O Cauã já falou deste produto:$/), saberes: [{ id: "l" }] });
  });
  it("campanha com nome de sigla: lê as campanhas antes de dizer que falta o nome", async () => {
    const sigla = { ...LEITURA.campanhas[0], id: "sg", nome: "CP, TG - Agências", canal: "agencias" as const };
    lerAds.mockResolvedValue({ ...LEITURA, campanhas: [...LEITURA.campanhas, sigla], analise: analisarAds([...LEITURA.campanhas, sigla], momentoDe(LEITURA.hoje, 12)) });
    for (const aba of ["ads", "pedidos"]) expect((await pensar("o que eu faço com CP, TG?", { ...base, ia: false, aba })).e, aba).toMatchObject({ assunto: "campanha", alvos: ["sg"] });
    lerAds.mockClear();
    expect((await pensar("e agora, o que é?", { ...base, ia: false })).e).toEqual({ assunto: "incompleta" });
    expect(lerAds).not.toHaveBeenCalled();
  });
  it("tirar da promoção não cita o estoque de outro produto com uma palavra igual", async () => {
    const f = { id: "MLB9", nome: "Tigela - Agências", produto: "Tigela", canal: "agencias", titulo: "Já está numa promoção boa", porque: "", regra: "", avisos: [], grupo: "deixar", contas: [], emPromocao: { nome: "Oferta", preco: 20, cheio: 30, noCheio: null } };
    lerAds.mockResolvedValue({ ...LEITURA, estoques: [{ produto: "Tigela Funda", canal: "full", estoque: { unidades: 0, dias: 0, chegando: null } }, { produto: "Tigela", canal: "agencias", estoque: { unidades: 50, dias: 30, chegando: null }, promocao: { preco: 20, cheio: 30, anuncios: 1 } }] });
    rede.mockResolvedValue(new Response(JSON.stringify({ texto: "", fichas: [f] }), { status: 200 }));
    expect((await pensar("tiro a tigela da promoção?", base)).texto).not.toContain("Funda");
  });
  it("quanto tem: manda para o Estoque só o nome do produto, que é o que ele sabe procurar", async () => {
    rede.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ respostas: ["Tigela: 9 un no total"] }), { status: 200 })));
    for (const p of ["quanto tempo dura o estoque da tigela?", "quantas unidades da tigela tem em casa?"]) { rede.mockClear(); expect((await pensar(p, { ...base, aba: "pedidos" })).texto, p).toBe("Tigela: 9 un no total"); expect(rede.mock.calls.map(([u]) => u), p).toEqual(["/api/estoque/consulta?q=estoque%20de%20tigela"]); }
  });
  it("texto da IA vem assinado e com a ficha da campanha; a próxima pergunta continua dela", async () => {
    rede.mockResolvedValue(daIA({ tipo: "resposta", texto: "A Tigela deixou 8,0%.", campanhas: ["2"] }));
    const r = await pensar("por que a tigela está melhor que o concorrente?", base);
    expect(r).toMatchObject({ texto: "A Tigela deixou 8,0%.", daIA: true, decisoes: [{ id: "2" }] });
    expect((await pensar("posso pausar?", { ...base, antes: r.e! })).texto).toMatch(/^Não pause\./);
  });
  it("a IA descobre que é de Ads: lê os números e pergunta de novo", async () => {
    rede.mockResolvedValueOnce(daIA({ tipo: "falta_ads" })).mockResolvedValueOnce(daIA({ tipo: "encaminhar", e: { assunto: "lista", recorte: "mexer", dia: null } }));
    const r = await pensar("tem pepino pra resolver?", { ...base, aba: "dashboard" });
    expect(r.decisoes?.map((d) => d.id)).toEqual(["1"]);
    expect(pediuIA().map((p) => p.ads === null)).toEqual([true, false]);
  });
  it("sem IA, não arrisca: campanha vem sem sim nem não, e o resto é do dono", async () => {
    const off = { ...base, ia: false };
    expect(await pensar("dobro a verba da tigela?", off)).toMatchObject({ texto: expect.stringMatching(/^Não entendi a pergunta toda/), perguntarAoDono: true, decisoes: [{ id: "2" }] });
    expect(await pensar("quem embala a tigela na sexta?", off)).toMatchObject({ texto: expect.stringMatching(/^Isso eu ainda não sei/), perguntarAoDono: true });
    expect(rede).not.toHaveBeenCalled();
  });
  it("uma palavra desconhecida fora de campanha: responde avisando que não entendeu tudo", async () => {
    const r = await pensar("quando eu pauso no feriado?", { ...base, ia: false });
    expect(r).toMatchObject({ texto: expect.stringMatching(/^Não entendi a pergunta toda\. O que eu sei sobre isso:\n\nVocê não pausa/), perguntarAoDono: true });
    expect((await pensar("quando eu pauso?", { ...base, ia: false })).texto).toMatch(/^Você não pausa/);
  });
  it("palavra estranha que a própria resposta explica não vira \"não entendi\"", async () => {
    const off = { ...base, ia: false, aba: "pedidos" };
    for (const [p, comeco] of [["por que a tarifa subiu?", /^Quase sempre é promoção/], ["o que eu posso fazer sozinha?", /^(?!Não entendi)/], ["o cupom entra na conta da promoção?", /^(?!Não entendi)/]] as const) expect(await pensar(p, off), p).toMatchObject({ texto: expect.stringMatching(comeco), e: { assunto: "regra" } });
    expect((await pensar("por que a tarifa do pix subiu?", off)).texto).toMatch(/^Não entendi a pergunta toda/);
    expect(rede).not.toHaveBeenCalled();
  });
  it("\"qual o problema da tigela?\" lê as campanhas mesmo fora da aba Ads", async () => {
    await pensar("qual o problema da tigela?", { ...base, ia: false, aba: "pedidos" });
    expect(lerAds).toHaveBeenCalled();
  });
  it("a ajuda só abre quando cobre a pergunta toda; com uma palavra em comum, fica a um toque", async () => {
    const off = { ...base, ia: false, aba: "pedidos" }, titulos = async (p: string) => (await pensar(p, off)).topicos?.map((t) => t.id);
    expect(await titulos("como registro um envio?")).toEqual(["envio-full"]);
    expect(await titulos("como mando a caneca grande pro full?")).toEqual(["envio-full"]);
    for (const p of ["quem embala a tigela full na sexta?", "vale a pena anunciar na shopee?"]) expect(await pensar(p, off), p).toMatchObject({ texto: expect.stringMatching(/^Isso eu ainda não sei/), perguntarAoDono: true });
    const frete = await pensar("quem paga o frete?", off);
    expect(frete).toMatchObject({ texto: expect.stringMatching(/^Isso eu ainda não sei[^]*toque nela:$/), perguntarAoDono: true, seguintes: ["Onde informo o custo da coleta do Full?"] });
    expect(frete.topicos).toBeUndefined();
    // O toque no título abre aquele tópico, mesmo que a frase pareça de outro assunto.
    for (const t of TOPICOS.filter((x) => x.id !== "ads-consultor")) expect(await titulos(t.pergunta), t.pergunta).toEqual([t.id]);
  });
  it("não sabe, mas a campanha citada fica a um toque", async () => {
    expect((await pensar("quem embala a tigela na sexta?", { ...base, ia: false })).seguintes).toEqual(["O que eu faço com Tigela - Full?"]);
    expect((await pensar("quem embala o garfo na sexta?", { ...base, ia: false })).seguintes).toBeUndefined();
  });
  it("terminou de mexer: lê o Mercado Livre de novo, porque a leitura de antes está velha", async () => {
    await pensar("o que eu faço hoje?", base);
    expect(lerAds).toHaveBeenLastCalledWith(false);
    await pensar("terminei, e agora?", base);
    expect(lerAds).toHaveBeenLastCalledWith(true);
  });
  it("não concordou: para tudo e chama o dono; sem conversa, pergunta de qual resposta", async () => {
    const conversa = [{ pergunta: "posso subir a verba da tigela?", resposta: "Não aumente a verba." }];
    expect(await pensar("isso tá errado", { ...base, conversa })).toMatchObject({ texto: expect.stringMatching(/^Então não mexa ainda/), perguntarAoDono: true, e: { assunto: "conversa", qual: "errou" } });
    expect((await pensar("isso tá errado", { ...base, conversa, ensino: true })).texto).toMatch(/^Então me ensine/);
    expect(await pensar("isso tá errado", base)).toMatchObject({ texto: expect.stringMatching(/^Qual resposta está errada\?/) });
    expect(rede).not.toHaveBeenCalled();
  });
  it("a IA falhou ou o limite do mês acabou: responde sem ela e diz por quê", async () => {
    rede.mockResolvedValue(daIA({ error: "limite_do_mes", details: "A conversa livre parou." }, 409));
    expect(await pensar("dobro a verba da tigela?", base)).toMatchObject({ nota: "A conversa livre parou.", perguntarAoDono: true });
    rede.mockRejectedValue(new Error("sem internet"));
    expect((await pensar("dobro a verba da tigela?", base)).nota).toBeUndefined();
  });
  it("a IA não sabe: vai para o dono, com o que ele já respondeu de parecido", async () => {
    rede.mockResolvedValue(daIA({ tipo: "nao_sei" }));
    const saber = [{ id: "s", pergunta: "Posso mandar a caneca pintada para o cliente?", resposta: "Só branca.", por: "Cauã", em: 1 }];
    expect(await pensar("posso mandar a tigela pintada para o cliente?", { ...base, saber })).toMatchObject({ perguntarAoDono: true, saberes: [{ id: "s" }], texto: expect.stringContaining("Veja se serve") });
    // E a mesma pergunta que ele já respondeu nem chega na IA.
    rede.mockClear();
    expect((await pensar("Posso mandar a caneca pintada para o cliente?", { ...base, saber })).texto).toMatch(/^Só branca\./);
    expect(rede).not.toHaveBeenCalled();
  });
  it("pergunta pela metade: a IA usa a conversa; sem conversa, pede a pergunta inteira", async () => {
    expect((await pensar("por quê?", base)).texto).toMatch(/^Escreva a pergunta inteira/);
    expect(rede).not.toHaveBeenCalled();
    rede.mockResolvedValue(daIA({ tipo: "resposta", texto: "Porque a margem deixou 8,0%.", campanhas: ["2"] }));
    const conversa = [{ pergunta: "posso subir a verba da tigela?", resposta: "Não aumente a verba." }];
    expect((await pensar("por quê?", { ...base, conversa })).daIA).toBe(true);
    expect(pediuIA()[0].conversa).toEqual(conversa);
  });
  it("os produtos ainda não carregaram: ele diz isso, em vez de \"não sei\"", async () => {
    const sem = { ...base, ia: false, aba: "dashboard", produtos: [] };
    for (const p of ["posso deixar a tigela sem promoção?", "entro na promoção da tigela a 19,90?"]) expect((await pensar(p, sem)).texto, p).toMatch(/Os produtos da loja ainda não carregaram aqui/);
    // Regra não precisa de produto nenhum.
    expect((await pensar("quando eu pauso?", sem)).texto).toMatch(/^Você não pausa/);
  });
  it("quem deu prejuízo no dia: os nomes, com a ficha de cada um", async () => {
    const p = (nome: string, lucro: number, retorno: number) => ({ nome, lucro, retorno, qty: 2, pontos: lucro < 0 ? -1 : 1, ads: 0, margem: (lucro / retorno) * 100, margemAntes: 10, causa: "preco", porque: "Vendeu mais barato." });
    const margem = { dia: "2026-03-19", hoje: false, retorno: 300, lucro: 20, pedidos: 12, semFrete: 0, margem: 6.7, antes: 9, diferenca: -2.3, ads: { dia: 3, antes: 3 }, baixaram: [], subiram: [], produtos: [p("Tigela", -15, 100), p("Garfo", 35, 200)] };
    rede.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ margem }), { status: 200 })));
    const r = await pensar("qual produto deu prejuízo ontem?", { ...base, ia: false });
    expect(r.texto).toMatch(/^1 produto deu prejuízo em 19\/03, somando R\$\s15,00\.$/);
    expect(r.fichas?.map((f) => `${f.nome}: ${f.titulo}`)).toEqual([expect.stringMatching(/^Tigela: Perdeu R\$\s15,00$/)]);
    const lucro = await pensar("quem deu mais lucro ontem?", { ...base, ia: false });
    expect(lucro.texto).toMatch(/1\. Garfo: R\$\s35,00/);
    expect(lucro.fichas).toBeUndefined();
  });
});
