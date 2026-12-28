import { describe, expect, it } from "vitest";
import type { ResumoDoHistorico } from "./historico";
import { conferir, fatosDoAds, lerConversa, montarPedido, saberDaPergunta, type PedidoDeConversa } from "./conversa";
import { analisarAds, momentoDe, REGRAS_ADS, type CampanhaDoRobo } from "./regras-ads";
import { regrasEscritas } from "./regras-escritas";

/** Loja inventada: a Caneca pede ROAS maior, o Prato está bom do jeito que está. */
const HOJE = "2026-03-20";
const campanha = (id: string, nome: string, x: Partial<CampanhaDoRobo>): CampanhaDoRobo => ({
  id, nome, produtos: [nome.split(" - ")[0]], status: "ativa", canal: "full", anuncios: 1, verba: 50, roasAlvo: 10, gasto: 100, cliques: 300, impressoes: 9000, receitaDireta: 1045.9, vendasDiretas: 20,
  lucroDireto: 18.83, margemDireta: 1.8, margemAntesAds: 12, lucroDeUmaVenda: 9.4, semCusto: false, faltaOntem: false, mudouRoas: null, mudouVerba: null, diasDoProduto: 200, estoque: { unidades: 90, dias: 22, chegando: null }, ...x,
});
const CAMPANHAS = [campanha("1", "Caneca Grande - Full", {}), campanha("2", "Prato Fundo - Full", { lucroDireto: 83.67, margemDireta: 8 })];
const analise = analisarAds(CAMPANHAS, momentoDe(HOJE, 14), REGRAS_ADS);
const ads = fatosDoAds({ campanhas: CAMPANHAS, analise, regras: REGRAS_ADS, hoje: HOJE, de: "2026-03-16", ate: HOJE });
const p: PedidoDeConversa = {
  pergunta: "por que a caneca está pior que o prato?", aba: "ads", hoje: HOJE, conversa: [], ads, produtos: ["Caneca Grande", "Prato Fundo", "Garfo"], regras: regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 }),
  saber: [{ id: "s1", pergunta: "Posso fazer kit?", resposta: "Não. A loja não vende kit.", por: "Dono", em: 1 }], ajuda: [{ id: "dre", pergunta: "O que a aba DRE mostra?", resposta: "O resultado do mês." }],
};
const VAZIO = { tipo: "resposta", assunto: "nenhum", codigos: [], codigo: "", acao: "nenhuma", recorte: "nenhum", sobre: "nenhum", mes: "", dia: "", produto: "", sair: false, preco: 0, texto: "" };
const ler = (x: object, q: PedidoDeConversa = p) => lerConversa({ ...VAZIO, ...x }, q);
const encaminhar = (x: object, q?: PedidoDeConversa) => ler({ tipo: "encaminhar", ...x }, q);

describe("o que vai para a IA", () => {
  it("leva a decisão de todas e os números só da campanha citada", () => {
    const t = montarPedido({ ...p, pergunta: "e a caneca grande?" });
    expect(t).toContain("C1. Caneca Grande - Full");
    expect(t).toContain("margem da venda direta 1,8%");
    expect(t).toContain("C2. Prato Fundo - Full");
    expect(t).not.toContain("margem da venda direta 8,0%");
    // Sem citar nenhuma, vão os números das duas.
    expect(montarPedido({ ...p, pergunta: "por que piorou?" })).toContain("margem da venda direta 8,0%");
  });
  it("leva o que o histórico mostra, e o número dele vale na resposta daquela campanha só", () => {
    const j = { dias: 10, gasto: 50, cliques: 100, venda: 500, unidades: 25, produto: 16, lucro: 45, margem: 9 }, faixa = { id: "boa" as const, vezes: 7, medidas: 7, certo: 0, nao: 7, antes: j, depois: j, parada: null };
    const h: ResumoDoHistorico = { de: "2026-01-05", ate: "2026-03-19", entrega: 0.6, mudancas: [], subir: [{ ...faixa, id: "prejuizo", vezes: 0, medidas: 0 }, { ...faixa, id: "zero", medidas: 0 }, { ...faixa, id: "pouca", medidas: 0 }, faixa, { ...faixa, id: "sem_venda", medidas: 0 }], ritmo: [], verbaNoLimite: { dias: 0, total: 0 }, cheios: [], ajudas: [], meses: [], campanhas: { "1": { nome: "Caneca Grande - Full", fases: [], recente: j, diagnostico: null, melhor: { roas: 13.5, de: "2026-02-01", ate: "2026-02-10", j } } } };
    const com = { ...p, pergunta: "e a caneca grande?", ads: fatosDoAds({ campanhas: CAMPANHAS, analise, regras: REGRAS_ADS, hoje: HOJE, de: "2026-03-16", ate: HOJE }, h) }, t = montarPedido(com);
    expect(t).toContain("Acima de 6%, não suba o ROAS: não deu certo em nenhuma das 7 vezes.");
    expect(t).toContain("Histórico: O melhor ROAS dela até hoje foi 13,5, de 01/02 a 10/02, com margem de 9,0%");
    expect(conferir("A Caneca Grande já deu 9,0% com ROAS 13,5.", ["1"], com)).toBeNull();
    expect(conferir("O Prato Fundo já deu 9,0%.", ["2"], com)).toContain("9%");
    expect(conferir("A Caneca Grande já deu 9,0% com ROAS 13,5.", ["1"], p)).not.toBeNull();
  });
  it("leva as regras, o que ele ensinou e o motivo da recusa anterior", () => {
    const t = montarPedido(p, "o número 3 não está nos fatos.");
    for (const x of ["R1. ", "S1. Posso fazer kit? → Não. A loja não vende kit.", "H1. O que a aba DRE mostra?", "recusada: o número 3"]) expect(t).toContain(x);
    expect(montarPedido({ ...p, ads: null })).toContain("os números das campanhas não foram lidos");
  });
  it("com muita coisa ensinada, vão as que podem servir", () => {
    const saber = [...Array.from({ length: 80 }, (_, i) => ({ id: `x${i}`, pergunta: `Assunto ${i}`, resposta: "Outro.", por: "D", em: 1 })), { id: "alvo", pergunta: "Posso pintar a caneca?", resposta: "Não.", por: "D", em: 1 }];
    const vao = saberDaPergunta({ pergunta: "posso pintar a caneca de azul?", saber });
    expect(vao).toHaveLength(40);
    expect(vao[0].id).toBe("alvo");
  });
});

describe("encaminhar: a resposta sai da conta de sempre", () => {
  it("cada assunto vira a pergunta que o robô já sabe responder", () => {
    expect(encaminhar({ assunto: "campanha", codigos: ["C1", "C2"], acao: "subir_verba" })).toEqual({ ok: true, r: { tipo: "encaminhar", e: { assunto: "campanha", alvos: ["1", "2"], acao: "subir_verba", jaFez: false, certeza: true } } });
    expect(encaminhar({ assunto: "lista", recorte: "prejuizo" })).toMatchObject({ ok: true, r: { e: { assunto: "lista", recorte: "prejuizo" } } });
    expect(encaminhar({ assunto: "regra", codigo: "R2" })).toMatchObject({ ok: true, r: { e: { assunto: "regra", id: "subir-roas" } } });
    expect(encaminhar({ assunto: "ensinado", codigo: "S1" })).toMatchObject({ ok: true, r: { e: { assunto: "saber", id: "s1" } } });
    expect(encaminhar({ assunto: "ajuda", codigo: "H1" })).toEqual({ ok: true, r: { tipo: "ajuda", id: "dre" } });
    expect(encaminhar({ assunto: "margem_do_dia", dia: "2026-03-19", produto: "Garfo" })).toMatchObject({ ok: true, r: { e: { assunto: "margem_do_dia", dia: "2026-03-19", produto: "garfo" } } });
    expect(encaminhar({ assunto: "promocao", produto: "Garfo", preco: 19.9 })).toMatchObject({ ok: true, r: { e: { assunto: "promocao", preco: 19.9, produto: "garfo", todos: false } } });
    expect(encaminhar({ assunto: "promocao" })).toMatchObject({ ok: true, r: { e: { todos: true, preco: null } } });
    expect(encaminhar({ assunto: "estoque", produto: "Garfo" })).toEqual({ ok: true, r: { tipo: "encaminhar", e: { assunto: "estoque" }, produto: "Garfo" } });
    expect(ler({ tipo: "nao_sei" })).toEqual({ ok: true, r: { tipo: "nao_sei" } });
  });
  it("sair da promoção e o que está acabando", () => {
    expect(encaminhar({ assunto: "promocao", produto: "Garfo", sair: true })).toMatchObject({ ok: true, r: { e: { assunto: "promocao", produto: "garfo", sair: true } } });
    expect(encaminhar({ assunto: "acabando" })).toEqual({ ok: true, r: { tipo: "encaminhar", e: { assunto: "acabando", produto: "" } } });
    expect(encaminhar({ assunto: "acabando", sair: true })).toMatchObject({ ok: true, r: { e: { tirar: true } } });
    expect(encaminhar({ assunto: "acabando" }, { ...p, ads: null })).toEqual({ ok: true, r: { tipo: "falta_ads" } });
  });
  it("do histórico: diz o quê, de qual campanha e de qual mês", () => {
    expect(encaminhar({ assunto: "historico", sobre: "subir" })).toEqual({ ok: true, r: { tipo: "encaminhar", e: { assunto: "historico", sobre: "subir", alvos: [] } } });
    expect(encaminhar({ assunto: "historico", sobre: "melhor", codigos: ["C2"] })).toMatchObject({ ok: true, r: { e: { sobre: "melhor", alvos: ["2"] } } });
    expect(encaminhar({ assunto: "historico", sobre: "mes", mes: "2026-02" })).toMatchObject({ ok: true, r: { e: { sobre: "mes", mes: "2026-02" } } });
    for (const x of [{ sobre: "nenhum" }, { sobre: "melhor" }, { sobre: "mes", mes: "fevereiro" }]) expect(encaminhar({ assunto: "historico", ...x }).ok, JSON.stringify(x)).toBe(false);
    expect(encaminhar({ assunto: "historico", sobre: "porque" }, { ...p, ads: null })).toEqual({ ok: true, r: { tipo: "falta_ads" } });
  });
  it("código, produto ou dia que não existe é recusado", () => {
    for (const x of [{ assunto: "campanha", codigos: ["C9"] }, { assunto: "campanha", codigos: [] }, { assunto: "regra", codigo: "R99" }, { assunto: "ensinado", codigo: "C1" }, { assunto: "estoque", produto: "Bicicleta" }, { assunto: "margem_do_dia", dia: "2026-03-21" }, { assunto: "margem_do_dia", dia: "ontem" }, { assunto: "nenhum" }]) expect(encaminhar(x).ok, JSON.stringify(x)).toBe(false);
    for (const x of [null, "oi", {}, { tipo: "resposta" }]) expect(lerConversa(x, p).ok).toBe(false);
  });
  it("pergunta de Ads sem os números lidos pede a leitura", () => {
    expect(encaminhar({ assunto: "lista", recorte: "tudo" }, { ...p, ads: null })).toEqual({ ok: true, r: { tipo: "falta_ads" } });
  });
});

describe("resposta escrita pela IA: só passa o que está nos fatos", () => {
  const passa = (t: string, declaradas: string[] = []) => expect(conferir(t, declaradas, p), t).toBeNull();
  const recusa = (t: string, declaradas: string[] = []) => expect(conferir(t, declaradas, p), t).toEqual(expect.any(String));
  it("número copiado passa, em qualquer jeito de escrever", () => {
    passa("A Caneca Grande deixou 1,8% de margem na venda direta. O Prato Fundo deixou 8,0%. O gasto das duas foi igual.");
    passa("A Caneca Grande vendeu R$ 1.045,90 e sobrou R$ 18,83.");
    passa("O período vai de 16/03 a 20/03.");
  });
  it("número inventado, arredondado ou calculado é recusado", () => {
    for (const t of ["A Caneca Grande deixou 2% de margem.", "A Caneca Grande gastou R$ 101,00.", "O Prato Fundo rendeu 4,4 vezes mais.", "São 37 campanhas.", "Olhe de novo em 29/03.", "O Prato Fundo tem 6,2 pontos a mais."]) recusa(t);
  });
  it("número de uma campanha na boca de outra é recusado", () => {
    recusa("O Prato Fundo deixou 1,8% de margem.");
    recusa("Ela deixou 1,8% de margem.", ["2"]);
    passa("Ela deixou 1,8% de margem.", ["1"]);
  });
  it("o número que a pessoa disse não volta como verdade", () => {
    expect(conferir("Sim, a Caneca Grande está em 20%.", [], { ...p, pergunta: "a caneca grande está em 20%, né?" })).toEqual(expect.any(String));
  });
  it("ordem só a que a regra deu", () => {
    passa("Suba o ROAS da Caneca Grande.");
    passa("No Prato Fundo, não mexa.");
    passa("O ROAS só sobe quando a margem da venda direta está em 6% ou menos.");
    passa("Suba o ROAS quando a margem ficar em 6% ou menos.");
    passa("Não suba o ROAS do Prato Fundo.");
    for (const t of ["Suba o ROAS do Prato Fundo.", "Baixe o ROAS da Caneca Grande.", "Pause a Caneca Grande.", "Pode pausar o Prato Fundo.", "Aumente a verba da Caneca Grande.", "Não suba o ROAS da Caneca Grande.", "Não mexa na Caneca Grande.", "Pode mexer no Prato Fundo.", "Espere mais um pouco na Caneca Grande.", "Pause ela.", "Reative a Caneca Grande."]) recusa(t);
  });
  it("promoção: não manda entrar sem a conta, e só manda sair onde a regra do estoque mandou", () => {
    for (const t of ["Pode entrar na promoção.", "Coloque a Caneca Grande numa promoção.", "Tire a Caneca Grande da promoção.", "Pode tirar o Prato Fundo da promoção."]) recusa(t);
    passa("Só entre numa promoção se ela deixar 10% ou mais.");
    passa("Com o estoque acabando, tire da promoção e deixe no preço cheio.");
    passa("Não entre em promoção agora.");
    const curta = [CAMPANHAS[0], campanha("2", "Prato Fundo - Full", { estoque: { unidades: 4, dias: 2, chegando: null }, promocao: { preco: 20, cheio: 30, anuncios: 1 } })];
    const q = { ...p, ads: fatosDoAds({ campanhas: curta, analise: analisarAds(curta, momentoDe(HOJE, 14), REGRAS_ADS), regras: REGRAS_ADS, hoje: HOJE, de: "2026-03-16", ate: HOJE }) };
    expect(q.ads.campanhas[1].numeros.replace(/\u00a0/g, " ")).toContain("em promoção a R$ 20,00, preço cheio R$ 30,00");
    expect(conferir("Tire o Prato Fundo da promoção e deixe o Ads ligado. O preço cheio é R$ 30,00.", [], q)).toBeNull();
    // Nem com o estoque acabando ela manda pausar.
    for (const t of ["Tire o Prato Fundo da promoção e pause a campanha.", "Pause quando o estoque estiver acabando."]) expect(conferir(t, [], q), t).toEqual(expect.any(String));
    expect(conferir("Não tire o Prato Fundo da promoção.", [], q)).toContain("Prato Fundo");
  });
  it("não promete mexer, não manda link nem código, e não se alonga", () => {
    for (const t of ["Eu vou subir o ROAS para você.", "Já fiz: eu subi o ROAS.", "Veja em https://exemplo.com.", "A C1 está pior.", "a ".repeat(700)]) recusa(t);
  });
  it("devolve as campanhas de que fala, para a tela mostrar a ficha", () => {
    expect(ler({ texto: "A Caneca Grande deixou 1,8% — e o Prato Fundo, 8,0%." })).toEqual({ ok: true, r: { tipo: "resposta", texto: "A Caneca Grande deixou 1,8%, e o Prato Fundo, 8,0%.", campanhas: ["1", "2"] } });
    expect(ler({ texto: "O Prato Fundo deixou 1,8%." })).toMatchObject({ ok: false, motivo: expect.stringContaining("Prato Fundo") });
  });
});
