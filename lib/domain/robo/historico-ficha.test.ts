import { describe, expect, it } from "vitest";
import type { Faixa, Janela, MudancaMedida, ResumoDoHistorico } from "./historico";
import { comHistorico, historicoDaFicha } from "./historico-ficha";
import { analisarAds, decidir, momentoDe, type CampanhaDoRobo } from "./regras-ads";

/** Tudo inventado: os números daqui não são de loja nenhuma. */
const HOJE = "2030-03-10", M = momentoDe(HOJE, 12);
const camp = (o: Partial<CampanhaDoRobo> = {}): CampanhaDoRobo => ({
  id: "c1", nome: "Chá - Full", produtos: ["Chá"], status: "ativa", canal: "full", anuncios: 1, verba: 50, roasAlvo: 15, gasto: 40, cliques: 90, impressoes: 9000, receitaDireta: 400, vendasDiretas: 20, lucroDireto: 16,
  margemDireta: 4, margemAntesAds: 14, lucroDeUmaVenda: 3, semCusto: false, faltaOntem: false, mudouRoas: null, mudouVerba: null, diasDoProduto: 200, estoque: { unidades: 300, dias: 60, chegando: null }, ...o,
});
const j = (o: Partial<Janela> = {}): Janela => ({ dias: 5, gasto: 50, cliques: 100, venda: 500, unidades: 25, produto: 18, lucro: 25, margem: 5, ...o });
const faixa = (o: Partial<Faixa>): Faixa => ({ id: "pouca", vezes: 10, medidas: 10, certo: 4, nao: 5, antes: j(), depois: j(), parada: null, ...o });
const h = (o: Partial<ResumoDoHistorico> = {}, produto = 18): ResumoDoHistorico => ({
  de: "2030-01-01", ate: "2030-03-09", entrega: 0.625, mudancas: [], ritmo: [], verbaNoLimite: { dias: 0, total: 0 }, cheios: [], ajudas: [], meses: [],
  subir: [faixa({ id: "prejuizo", certo: 7 }), faixa({ id: "zero" }), faixa({}), faixa({ id: "boa", certo: 0, nao: 9 }), faixa({ id: "sem_venda", vezes: 1, medidas: 0, certo: 0, nao: 0 })],
  campanhas: { c1: { nome: "Chá - Full", fases: [], melhor: null, recente: j({ produto }), diagnostico: null } }, ...o,
});
const ficha = (c: CampanhaDoRobo, resumo = h()) => { const d = decidir(c, M); return { acao: d.acao, linhas: historicoDaFicha(resumo, d, c) }; };
const muda = (o: Partial<MudancaMedida>): MudancaMedida => ({ id: "m", campanha: "c1", nome: "Chá - Full", em: 0, dia: "2030-02-01", campo: "roas", de: 16, para: 15, antes: j(), depois: j(), veredito: "certo", fecha: "2030-02-06", ...o });

describe("o histórico na ficha da campanha", () => {
  it("subir o ROAS: se costuma dar certo nessa margem e aonde tende a chegar", () => {
    // 18% do produto − 100 ÷ (0,625 × 15,5) = 7,7%.
    expect(ficha(camp())).toEqual({ acao: "subir_roas", linhas: ["Com margem de 0% a 6%, subir o ROAS deu certo em 4 de 10 vezes.", "Com ROAS 15,5 ela tende a dar 7,7%."] });
  });
  it("quando só com ROAS não chega, manda avisar o dono do preço, uma vez só", () => {
    const d = { antes: j({ unidades: 30, cliques: 200 }), agora: j({ unidades: 6, cliques: 100 }), efeitos: { produto: 0, clique: 0, conversao: -9, preco: 1 }, conversao: "caiu" as const, preco: { de: 20, para: 22, desde: "2030-02-28" }, produto: null, tarifa: null };
    const { linhas } = ficha(camp(), h({ campanhas: { c1: { nome: "Chá - Full", fases: [], melhor: null, recente: j({ produto: 12 }), diagnostico: d } } }));
    expect(linhas[0]).toContain("Está vendendo menos por clique");
    expect(linhas[2]).toBe("Com ROAS 15,5 ela tende a dar 1,7%. Só com ROAS não chega a 10%: o produto deixa 12,0% antes do Ads. É preço ou custo. Avise o Cauã.");
    expect(linhas.join(" ").match(/Avise o Cauã/g)).toHaveLength(1);
    // A tarifa subiu: antes de falar em preço, a saída é outra promoção em que o ML paga parte.
    const tarifa = ficha(camp(), h({ campanhas: { c1: { nome: "Chá - Full", fases: [], melhor: null, recente: j({ produto: 12 }), diagnostico: { ...d, conversao: null, preco: null, tarifa: { de: 4, para: 14, desde: "2030-02-27" } } } } })).linhas;
    expect(tarifa[0]).toMatch(/^A tarifa do ML foi de 4,0% para 14,0% da venda em 27\/02\./);
    expect(tarifa[2]).toContain("o produto deixa 12,0% antes do Ads. Veja se tem outra promoção em que o ML paga parte. Se não tiver, é preço ou custo.");
  });
  it("com pouca venda e longe do normal, diz que pode ser sorte ou azar", () => {
    // O normal com ROAS 15 é 7,3%.
    expect(ficha(camp({ vendasDiretas: 4, margemDireta: -6, lucroDireto: -5 })).linhas).toContain("Foram só 4 unidades em 5 dias, então a margem de agora pode ser azar. Com este ROAS ela tende a dar 7,3%.");
    const boa = ficha(camp({ vendasDiretas: 5, margemDireta: 14, lucroDireto: 20 }));
    expect(boa).toEqual({ acao: "deixar", linhas: ["Foram só 5 unidades em 5 dias, então a margem de agora pode ser sorte. Com este ROAS ela tende a dar 7,3%."] });
    expect(ficha(camp({ margemDireta: 14, lucroDireto: 56 })).linhas).toContain("Baixar o ROAS é novidade na loja: não foi feito desde 01/01. Olhe o resultado em 7 dias.");
  });
  it("baixar o ROAS: com caso bastante, diz quantas vezes deu certo", () => {
    const l = ficha(camp({ margemDireta: 12, lucroDireto: 48 }), h({ mudancas: [muda({}), muda({}), muda({ veredito: "nao" }), muda({ veredito: "nao" })] })).linhas;
    expect(l).toEqual(["Com ROAS 14,5 ela tende a dar 7,0%.", "Baixar o ROAS deu certo em 2 de 4 vezes."]);
  });
  it("baixar para o produto novo aparecer: não promete lucro", () => {
    const c = camp({ diasDoProduto: 20, gasto: 3, cliques: 4, impressoes: 300, receitaDireta: 0, vendasDiretas: 0, lucroDireto: -3, margemDireta: null });
    expect(ficha(c)).toMatchObject({ acao: "baixar_roas", linhas: [expect.stringMatching(/^Quando vender, com ROAS 14,5 ela tende a dar 7,0%\. A baixa é para o produto novo aparecer, e não para dar lucro agora\.$/), expect.any(String)] });
  });
  it("não mexer entre 6% e 10%: o histórico confirma", () => {
    expect(ficha(camp({ margemDireta: 8, lucroDireto: 32 }))).toEqual({ acao: "deixar", linhas: ["Com margem acima de 6%, subir o ROAS não deu certo em nenhuma das 10 vezes."] });
  });
  it("esperando depois de subir: nos primeiros dias quase nada muda", () => {
    const ritmo = [{ de: 1, ate: 2, vezes: 12, antes: 1, margem: 0.5 }, { de: 3, ate: 5, vezes: 12, antes: 0, margem: 3 }], c = camp({ mudouRoas: { dia: "2030-03-08", de: 14, para: 15 } });
    expect(ficha(c, h({ ritmo }))).toEqual({ acao: "esperar", linhas: ["Nos 2 primeiros dias depois de subir o ROAS quase nada muda. A melhora costuma aparecer do 3º ao 5º dia."] });
    // Baixou, ou o histórico não mostra isso: não fala.
    expect(ficha({ ...c, mudouRoas: { dia: "2030-03-08", de: 16, para: 15 } }, h({ ritmo })).linhas).toEqual([]);
    expect(ficha(c).linhas).toEqual([]);
  });
  it("estoque acabando em promoção: quanto o preço cheio já rendeu, sem mandar avisar ninguém", () => {
    const cheio = { campanha: "c1", nome: "Chá - Full", de: "2030-02-01", ate: "2030-02-02", preco: 30, precoAntes: 20, unidades: 2, porUnidade: 9, porUnidadeAntes: 3, clique: null } as unknown as ResumoDoHistorico["cheios"][number], cheios = [cheio, cheio, cheio, cheio];
    expect(ficha(camp({ estoque: { unidades: 0, dias: 0, chegando: null } }))).toEqual({ acao: "deixar", linhas: [] });
    const c = camp({ estoque: { unidades: 5, dias: 1, chegando: null }, promocao: { preco: 20, cheio: 30, anuncios: 1 } });
    const { acao, linhas } = ficha(c, h({ cheios }));
    expect([acao, linhas.map((x) => x.replace(/\u00a0/g, " "))]).toEqual(["tirar_promocao", ["Em 4 vezes que o preço voltou ao cheio por poucos dias, cada unidade deixou R$ 9,00 no lugar de R$ 3,00."]]);
    expect(ficha({ ...c, promocao: null }, h({ cheios })).linhas).toEqual([]);
    expect(ficha(c).linhas).toEqual([]);
  });
  it("sem a margem do produto, não inventa quanto vai dar", () => {
    expect(ficha(camp(), h({ entrega: null })).linhas).toEqual(["Com margem de 0% a 6%, subir o ROAS deu certo em 4 de 10 vezes."]);
    expect(ficha(camp({ id: "nova" }), h({ subir: [] })).linhas).toEqual([]);
  });
});

describe("a lista inteira com o histórico", () => {
  it("a decisão continua a mesma, e a linha aparece em todo lugar", () => {
    const campanhas = [camp(), camp({ id: "c2", nome: "Café - Full", margemDireta: 8, lucroDireto: 32 })], a = analisarAds(campanhas, M), b = comHistorico(a, campanhas, h());
    expect(b.decisoes.map(({ historico: _, ...d }) => d)).toEqual(a.decisoes);
    expect(b.porGrupo.mexer[0].historico).toHaveLength(2);
    expect(b.porGrupo.mexer[0]).toBe(b.decisoes.find((d) => d.id === "c1"));
    expect(comHistorico(a, campanhas, null)).toBe(a);
  });

  it("baixa que não trouxe lucro não se repete; a que trouxe, sim", () => {
    const boa = [camp({ margemDireta: 15, lucroDireto: 60 })], a = analisarAds(boa, M), de = (o: Partial<MudancaMedida>[]) => comHistorico(a, boa, h({ mudancas: o.map(muda) }));
    const baixa = { em: 5, dia: "2030-02-20", fecha: "2030-02-25", antes: j({ lucro: 25 }), depois: j({ lucro: 25 }), veredito: "nao" as const };
    expect(a.porGrupo.mexer[0].acao).toBe("baixar_roas");
    const parou = de([baixa]);
    expect(parou.porGrupo.mexer).toEqual([]);
    expect(parou.porGrupo.deixar[0]).toMatchObject({ titulo: "Mantenha como está", para: null, porque: expect.stringContaining("de 16,0 para 15,0 em 20/02, não trouxe mais lucro") });
    // Trocou margem por venda e o lucro subiu: valeu, continua.
    expect(de([{ ...baixa, veredito: "meio", depois: j({ lucro: 40 }) }]).porGrupo.mexer).toHaveLength(1);
    // Ainda medindo, velha demais, ou já houve outra mudança depois: não segura.
    for (const o of [[{ ...baixa, veredito: "cedo" as const }], [{ ...baixa, fecha: "2030-01-20" }], [baixa, { ...baixa, em: 6, de: 15, para: 15.5 }]]) expect(de(o).porGrupo.mexer).toHaveLength(1);
  });
});
