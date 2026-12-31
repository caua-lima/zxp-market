import { describe, expect, it } from "vitest";
import { analisarAds, decidir, margemVisivel, momentoDe, passoDaSubida, passoDaVerbaDe, usoDaVerba, verbaQueSegura, type CampanhaDoRobo } from "./regras-ads";

/** Números inventados: o repositório é público e não guarda dado de venda da loja. */
const HOJE = "2026-03-20";
const agora = momentoDe(HOJE, 12);
const c = (x: Partial<CampanhaDoRobo> = {}): CampanhaDoRobo => ({
  id: "1", nome: "Caneca - Full", produtos: ["Caneca"], status: "ativa", canal: "full", anuncios: 1, verba: 30, roasAlvo: 15, gasto: 20, cliques: 60, impressoes: 5000,
  receitaDireta: 200, vendasDiretas: 5, lucroDireto: 8, margemDireta: 4, margemAntesAds: 14, lucroDeUmaVenda: 5, semCusto: false, faltaOntem: false,
  mudouRoas: null, mudouVerba: null, diasDoProduto: 300, estoque: { unidades: 100, dias: 40, chegando: null }, ...x,
});
const mudou = (dia: string, de: number | null = 14, para: number | null = 15) => ({ dia, de, para });

describe("margem da venda direta em 6% ou menos sobe o ROAS", () => {
  it("o tamanho da subida segue o tamanho do prejuízo", () => {
    expect(passoDaSubida(-0.1)).toBe(1.5);
    expect(passoDaSubida(-40)).toBe(1.5);
    expect(passoDaSubida(0)).toBe(1);
    expect(passoDaSubida(2.9)).toBe(1);
    expect(passoDaSubida(3)).toBe(0.5);
    expect(passoDaSubida(6)).toBe(0.5);
    expect(passoDaSubida(6.1)).toBe(0);
  });

  it("decide pelo número que a tela mostra, com uma casa", () => {
    // 6,04% aparece como 6,0% na tela: "6% ou menos" tem que valer.
    expect(passoDaSubida(6.04)).toBe(0.5);
    expect(passoDaSubida(6.05)).toBe(0);
    // −0,04% aparece como 0,0%, e não como prejuízo.
    expect(margemVisivel(-0.04)).toBe(0);
    expect(Object.is(margemVisivel(-0.04), -0)).toBe(false);
    expect(passoDaSubida(-0.04)).toBe(1);
  });

  it("a ordem já vem com o número de agora e o novo", () => {
    const d = decidir(c(), agora);
    expect(d).toMatchObject({ acao: "subir_roas", grupo: "mexer", de: 15, para: 15.5, olharDeNovo: "2026-03-25" });
    expect(d.titulo).toBe("Suba o ROAS objetivo de 15,0 para 15,5");
    expect(d.porque).toContain("4,0% de margem");
    expect(d.porque).toContain("lucro de R$ 8,00");
    expect(decidir(c({ margemDireta: -12, lucroDireto: -24 }), agora)).toMatchObject({ acao: "subir_roas", para: 16.5 });
    expect(decidir(c({ margemDireta: -12, lucroDireto: -24 }), agora).porque).toContain("prejuízo de R$ 24,00");
  });

  it("sem saber o ROAS de hoje, diz só quanto subir", () => {
    const d = decidir(c({ roasAlvo: 0, margemDireta: 1 }), agora);
    expect(d).toMatchObject({ acao: "subir_roas", de: null, para: null, titulo: "Suba o ROAS objetivo em 1,0" });
  });

  it("35 é o máximo do Mercado Livre: sobe até ele, e nunca passa", () => {
    expect(decidir(c({ roasAlvo: 34.5 }), agora)).toMatchObject({ acao: "subir_roas", para: 35 });
    const d = decidir(c({ roasAlvo: 34, margemDireta: -5, lucroDireto: -10 }), agora);
    expect(d).toMatchObject({ acao: "subir_roas", para: 35, titulo: "Suba o ROAS objetivo de 34,0 para 35,0" });
    expect(d.regra).toContain("até o máximo do Mercado Livre");
    expect(decidir(c(), agora).regra).not.toContain("máximo");
  });

  it("já em 35: corta a verba para menos do que ela gasta, senão o corte não muda nada", () => {
    const teto = c({ roasAlvo: 35, verba: 60, gasto: 90 }); // R$ 20 por dia, de uma verba de R$ 60
    expect(decidir(teto, agora)).toMatchObject({ acao: "cortar_verba", grupo: "mexer", de: 60, para: 15, titulo: "Baixe a verba do dia de R$ 60 para R$ 15" });
    expect(decidir({ ...teto, mudouVerba: mudou("2026-03-18", 70, 60) }, agora)).toMatchObject({ acao: "esperar", olharDeNovo: "2026-03-23" });
    // Gasta menos que a verba mínima: não tem corte que segure, e aí é preço ou custo.
    expect(decidir({ ...teto, gasto: 20 }, agora)).toMatchObject({ acao: "falar", grupo: "conferir" });
    expect(decidir({ ...teto, faltaOntem: true }, agora).acao).toBe("esperar");
    expect(verbaQueSegura(30, 29)).toBe(20);
    expect(verbaQueSegura(10, 40)).toBeNull();
  });

  it("a verba muda de 10 em 10, e de 15 em 15 na grande", () => {
    expect([10, 49, 50, 200].map((v) => passoDaVerbaDe(v))).toEqual([10, 10, 15, 15]);
  });

  it("produto que dá prejuízo antes do Ads sobe o ROAS, mas avisa que o problema é outro", () => {
    const d = decidir(c({ margemAntesAds: -3, margemDireta: -13 }), agora);
    expect(d.acao).toBe("subir_roas");
    expect(d.avisos.join(" ")).toContain("preço ou custo");
  });
});

describe("depois de mudar o ROAS, espera 5 dias", () => {
  it("espera, com a data em que libera", () => {
    const d = decidir(c({ mudouRoas: mudou("2026-03-17") }), agora);
    expect(d).toMatchObject({ acao: "esperar", grupo: "esperar", olharDeNovo: "2026-03-22", titulo: "Espere até 22/03" });
    expect(d.porque).toContain("Faltam 2 dias");
    expect(d.porque).toContain("de 14,0 para 15,0");
    expect(decidir(c({ mudouRoas: mudou("2026-03-16") }), agora).porque).toContain("Falta 1 dia ");
  });

  it("no quinto dia já libera", () => {
    expect(decidir(c({ mudouRoas: mudou("2026-03-15") }), agora).acao).toBe("subir_roas");
    expect(decidir(c({ mudouRoas: mudou(HOJE) }), agora).acao).toBe("esperar");
  });

  it("os 5 dias são inteiros: na virada do dia ainda não liberou", () => {
    const as937 = { ...mudou("2026-03-15"), hora: 9 + 37 / 60 }, meiaNoite = momentoDe(HOJE, 0.2);
    for (const x of [{}, { margemDireta: 20, vendasDiretas: 12 }, { margemDireta: 20, vendasDiretas: 12, gasto: 140 }] as Partial<CampanhaDoRobo>[]) {
      const quem = c({ ...x, mudouRoas: x.margemDireta ? { ...as937, dia: "2026-03-13" } : as937 });
      expect(decidir(quem, meiaNoite)).toMatchObject({ acao: "esperar", grupo: "esperar", titulo: "Espere até hoje, às 9h37", olharDeNovo: HOJE });
      expect(decidir(quem, momentoDe(HOJE, 9.7)).grupo).toBe("mexer");
    }
    expect(decidir(c({ mudouRoas: as937 }), meiaNoite).porque).toContain("Ainda não completou 5 dias inteiros.");
    // A verba espera do mesmo jeito.
    expect(decidir(c({ margemDireta: 20, gasto: 140, mudouVerba: { ...as937 } }), meiaNoite).acao).toBe("esperar");
  });

  it("ruim e gastando perto do limite: sobe forte, sem esperar os 5 dias e sem mexer na verba", () => {
    // 100 em 4,5 dias = 22 por dia, de uma verba de 30.
    const x = c({ mudouRoas: mudou("2026-03-17"), gasto: 100, margemDireta: 2 });
    expect(decidir(x, agora)).toMatchObject({ acao: "subir_roas", grupo: "mexer", de: 15, para: 17 });
    expect(decidir({ ...x, margemDireta: 5.9, mudouRoas: null }, agora)).toMatchObject({ acao: "subir_roas", para: 17 });
    expect(decidir({ ...x, margemDireta: -1, lucroDireto: -2 }, agora)).toMatchObject({ acao: "subir_roas", para: 18 });
    expect(decidir(x, agora).regra).toContain("com a verba como está");
    // Uma vez por dia: no dia da mudança ainda não há o que ler.
    expect(decidir({ ...x, mudouRoas: mudou(HOJE) }, agora)).toMatchObject({ acao: "esperar", titulo: "Espere até amanhã", olharDeNovo: "2026-03-21" });
    // Nunca passa do máximo, e sem as vendas de ontem espera do mesmo jeito.
    expect(decidir({ ...x, roasAlvo: 34 }, agora)).toMatchObject({ acao: "subir_roas", para: 35 });
    expect(decidir({ ...x, faltaOntem: true }, agora).acao).toBe("esperar");
    // Longe do limite, vale a espera.
    expect(decidir({ ...x, gasto: 80 }, agora).acao).toBe("esperar");
  });

  it("verba mexida não segura o ROAS", () => {
    expect(decidir(c({ mudouVerba: mudou("2026-03-19", 40, 30) }), agora).acao).toBe("subir_roas");
  });
});

describe("entre 6% e 10% não mexe", () => {
  it.each([6.1, 8, 10, 10.04])("%s%% fica como está", (margemDireta) => {
    expect(decidir(c({ margemDireta }), agora)).toMatchObject({ acao: "deixar", grupo: "deixar", titulo: "Não mexa" });
  });
});

describe("acima de 10% solta, com qualquer estoque que não esteja acabando", () => {
  const boa = c({ margemDireta: 14, lucroDireto: 28, vendasDiretas: 12 });

  it("não bate no limite da verba: baixa o ROAS 0,5", () => {
    expect(decidir(boa, agora)).toMatchObject({ acao: "baixar_roas", de: 15, para: 14.5 });
  });

  it("sem folga ou com pouca venda, mantém; no limite da verba, a verba sobe assim mesmo", () => {
    const mantem = { acao: "deixar", grupo: "deixar", titulo: "Mantenha como está", para: null };
    expect(decidir({ ...boa, margemDireta: 11.9 }, agora)).toMatchObject({ ...mantem, porque: expect.stringContaining("a folga é pequena") });
    expect(decidir({ ...boa, margemDireta: 12 }, agora).acao).toBe("baixar_roas");
    expect(decidir({ ...boa, vendasDiretas: 7 }, agora)).toMatchObject({ ...mantem, porque: expect.stringContaining("com 7 unidades em 5 dias ainda não dá para confiar") });
    expect(decidir({ ...boa, margemDireta: 10.5, gasto: 130 }, agora).acao).toBe("subir_verba");
  });

  it("bate no limite da verba: aumenta a verba", () => {
    expect(decidir({ ...boa, gasto: 130 }, agora)).toMatchObject({ acao: "subir_verba", de: 30, para: 40 });
    expect(decidir({ ...boa, gasto: 130, mudouVerba: mudou("2026-03-18", 20, 30) }, agora)).toMatchObject({ acao: "esperar", olharDeNovo: "2026-03-25" });
  });

  it("estoque curto não segura; acabando, ou sem leitura, segura", () => {
    expect(decidir({ ...boa, estoque: { unidades: 30, dias: 6, chegando: null } }, agora)).toMatchObject({ acao: "baixar_roas" });
    expect(decidir({ ...boa, promocao: null, estoque: { unidades: 30, dias: 4, chegando: null } }, agora)).toMatchObject({ acao: "deixar", porEstoque: true });
    expect(decidir({ ...boa, estoque: null }, agora).porque).toContain("não consegui ler o estoque");
    expect(decidir({ ...boa, estoque: { unidades: 30, dias: null, chegando: null } }, agora).acao).toBe("baixar_roas");
  });

  it("margem boa espera os 7 dias do selo; margem ruim, 5", () => {
    expect(decidir({ ...boa, mudouRoas: mudou("2026-03-14") }, agora)).toMatchObject({ acao: "esperar", olharDeNovo: "2026-03-21", titulo: "Espere até 21/03" });
    expect(decidir({ ...boa, mudouRoas: mudou("2026-03-13") }, agora).acao).toBe("baixar_roas");
    expect(decidir(c({ mudouRoas: mudou("2026-03-14") }), agora).acao).toBe("subir_roas");
    // O selo acende com qualquer mudança: verba, ou um anúncio que entrou.
    expect(decidir({ ...boa, mudouVerba: mudou("2026-03-15", 20, 30) }, agora).acao).toBe("esperar");
    expect(decidir({ ...boa, mudouRoas: mudou("2026-03-01"), mudou: mudou("2026-03-16", null, null) }, agora)).toMatchObject({ acao: "esperar", olharDeNovo: "2026-03-23" });
    // E na ruim, mudar só isso não segura.
    expect(decidir(c({ mudou: mudou("2026-03-19", null, null) }), agora).acao).toBe("subir_roas");
  });
});

describe("gastou e não vendeu pelo clique", () => {
  const sem = c({ receitaDireta: 0, vendasDiretas: 0, margemDireta: null, lucroDireto: -5, lucroDeUmaVenda: 5 });

  it("só sobe quando o gasto passa do que 1 venda deixa", () => {
    expect(decidir({ ...sem, gasto: 5 }, agora)).toMatchObject({ acao: "deixar" });
    expect(decidir({ ...sem, gasto: 5.01 }, agora)).toMatchObject({ acao: "subir_roas", para: 16.5 });
    expect(decidir({ ...sem, gasto: 5.01 }, agora).regra).toContain("R$ 5,00");
  });

  it("produto que não deixa nada por venda sobe com qualquer gasto", () => {
    expect(decidir({ ...sem, gasto: 1, lucroDeUmaVenda: -2 }, agora).acao).toBe("subir_roas");
  });

  it("sem saber quanto uma venda deixa, não chuta", () => {
    expect(decidir({ ...sem, gasto: 1, lucroDeUmaVenda: null }, agora)).toMatchObject({ acao: "falar", grupo: "conferir" });
    expect(decidir({ ...sem, gasto: 0, lucroDeUmaVenda: null }, agora).acao).toBe("deixar");
  });

  it("quase não aparece: produto novo baixa o ROAS, produto antigo fica", () => {
    const quieta = { ...sem, gasto: 1, cliques: 7 };
    expect(decidir({ ...quieta, diasDoProduto: 60 }, agora)).toMatchObject({ acao: "baixar_roas", para: 14.5 });
    expect(decidir({ ...quieta, diasDoProduto: 61 }, agora).acao).toBe("deixar");
    expect(decidir({ ...quieta, diasDoProduto: null }, agora).acao).toBe("deixar");
    expect(decidir({ ...quieta, diasDoProduto: 20, cliques: 40 }, agora).acao).toBe("deixar");
    expect(decidir({ ...quieta, diasDoProduto: 20, mudouRoas: mudou("2026-03-18") }, agora).acao).toBe("esperar");
  });
});

describe("estoque acabando: preço cheio, com o Ads ligado", () => {
  it("menos de 5 dias e nada a caminho", () => {
    const d = decidir(c({ estoque: { unidades: 12, dias: 4.8, chegando: null } }), agora);
    expect(d).toMatchObject({ acao: "conferir", porEstoque: true });
    expect(d.porque).toContain("dá para 4 dias (12 un)");
    expect(decidir(c({ estoque: { unidades: 12, dias: 5, chegando: null } }), agora).acao).toBe("subir_roas");
  });

  it("chegando a tempo segue a regra da margem, e avisa; chegando tarde é estoque acabando", () => {
    const aTempo = decidir(c({ estoque: { unidades: 12, dias: 4, chegando: { dia: "2026-03-24", unidades: 80 } } }), agora);
    expect(aTempo.acao).toBe("subir_roas");
    expect(aTempo.avisos.join(" ")).toContain("80 un em 24/03");
    expect(decidir(c({ estoque: { unidades: 12, dias: 4, chegando: { dia: "2026-03-25", unidades: 80 } } }), agora)).toMatchObject({ porEstoque: true });
  });

  it("em promoção: sai dela e fica no preço cheio, sem pausar", () => {
    const curto = { unidades: 5, dias: 1.2, chegando: { dia: "2026-03-28", unidades: 50 } }, dizer = (x: Parameters<typeof c>[0]) => { const d = decidir(c({ estoque: curto, ...x }), agora); return { ...d, porque: d.porque.replace(/\u00a0/g, " ") }; };
    const d = dizer({ promocao: { preco: 19.9, cheio: 29.9, anuncios: 1 } });
    expect(d).toMatchObject({ acao: "tirar_promocao", grupo: "mexer", titulo: "Tire da promoção e deixe o Ads ligado" });
    expect(d.porque).toBe("O estoque do Full dá para 1 dia (5 un) e a reposição só chega em 28/03. Hoje está a R$ 19,90 na promoção, e o preço cheio é R$ 29,90. No preço cheio, se vender, a margem é bem maior. Se não vender, o estoque dura até chegar mais.");
    expect(dizer({ promocao: { preco: 19.9, cheio: 29.9, anuncios: 2 } }).porque).toContain("São 2 anúncios dele em promoção: tire todos.");
    // Já no preço cheio: fica como está, mesmo com margem ruim. Sem saber o preço, não afirma nada.
    expect(dizer({ promocao: null })).toMatchObject({ acao: "deixar", titulo: "Não mexa: o preço já está cheio", porque: expect.stringMatching(/Deixe no preço cheio, com o Ads ligado\.$/) });
    expect(dizer({})).toMatchObject({ acao: "conferir", titulo: "Veja se o produto está em promoção", porque: expect.stringMatching(/Não consegui ler o preço/) });
    // Queima do dono: a promoção fica.
    expect(dizer({ promocao: { preco: 9, cheio: 20, anuncios: 1 }, queima: "queima de estoque" })).toMatchObject({ acao: "deixar", titulo: "Não mexa", avisos: ["Este produto está em queima de estoque, por decisão do Cauã: deixe a promoção como está."] });
    // Com estoque, promoção não é assunto daqui.
    expect(decidir(c({ promocao: { preco: 19.9, cheio: 29.9, anuncios: 1 } }), agora).titulo).not.toContain("promoção");
  });

  it("um produto curto numa campanha de vários: tira só ele da promoção", () => {
    const aviso = (tirar?: { preco: number; cheio: number; anuncios: number }) => decidir(c({ estoque: { unidades: 90, dias: 40, chegando: null, curto: { nome: "Caneca", unidades: 3, dias: 1, ...(tirar ? { tirar } : {}) } } }), agora).avisos.join(" ").replace(/\u00a0/g, " ");
    expect(aviso()).toMatch(/fale com o Cauã\.$/);
    expect(aviso({ preco: 20, cheio: 30, anuncios: 1 })).toMatch(/tire só ele da promoção \(hoje a R\$ 20,00\), deixe no preço cheio \(R\$ 30,00\) e avise o Cauã\.$/);
  });

  it("nada na regra manda pausar", () => {
    for (const margemDireta of [-500, -60, -1]) expect(decidir(c({ margemDireta }), agora).acao).toBe("subir_roas");
  });

  it("nunca diz 0 dias, e lembra do que tem em casa", () => {
    const d = decidir(c({ estoque: { unidades: 3, dias: 0.4, chegando: null, emCasa: 40 } }), agora);
    expect(d.porque).toContain("dá para menos de 1 dia (3 un) e não vi nada a caminho");
    expect(d.avisos).toEqual(["Tem 40 un em casa. Agende a coleta do Full hoje."]);
    // Já tem envio marcado: não precisa lembrar.
    expect(decidir(c({ estoque: { unidades: 3, dias: 0.4, chegando: { dia: "2026-03-28", unidades: 40 }, emCasa: 40 } }), agora).avisos).toEqual([]);
  });

  it("estoque zerado: o ML já parou, ninguém mexe", () => {
    expect(decidir(c({ estoque: { unidades: 0, dias: 0, chegando: null } }), agora)).toMatchObject({ acao: "deixar", grupo: "deixar", titulo: "O estoque deste canal acabou", regra: "Não mexa na campanha. Quando o estoque voltar, ela volta junto." });
    // Com mais chegando, tem dia para olhar. Com unidade em casa e nada marcado, alguém precisa mandar.
    expect(decidir(c({ estoque: { unidades: 0, dias: 0, chegando: { dia: "2026-03-28", unidades: 40 }, emCasa: 40 } }), agora)).toMatchObject({ acao: "esperar", titulo: "Espere o estoque chegar em 28/03", porque: expect.stringMatching(/^Não tem unidade no Full, e chegam 40 un em 28\/03\./), olharDeNovo: "2026-03-28", avisos: [] });
    expect(decidir(c({ estoque: { unidades: 0, dias: 0, chegando: null, emCasa: 40 } }), agora)).toMatchObject({ acao: "conferir", grupo: "conferir", avisos: ["Tem 40 un em casa. Agende a coleta do Full hoje."] });
  });
  it("campanha vazia: diz se foi por falta de estoque ou se o anúncio saiu dela", () => {
    expect(decidir(c({ anuncios: 0, estoque: { unidades: 0, dias: 0, chegando: null } }), agora)).toMatchObject({ acao: "deixar", regra: "Não mexa na campanha. Quando o estoque voltar, confira se o anúncio voltou para dentro dela." });
    expect(decidir(c({ anuncios: 0 }), agora)).toMatchObject({ acao: "conferir", porque: expect.stringMatching(/Não é falta de estoque: tem \d+ un no Full\.$/), regra: "O anúncio saiu da campanha. Fale com o Cauã." });
    expect(decidir(c({ anuncios: 0, estoque: null }), agora).porque).toMatch(/O motivo mais comum é o produto ter ficado sem estoque\.$/);
  });
});

describe("quando não dá para decidir, diz por quê", () => {
  it("vendas de ontem ainda não entraram: não aperta em cima de número incompleto", () => {
    expect(decidir(c({ faltaOntem: true }), agora)).toMatchObject({ acao: "esperar", olharDeNovo: HOJE });
    // Boa mesmo sem ontem só pode melhorar.
    expect(decidir(c({ faltaOntem: true, margemDireta: 14, vendasDiretas: 12 }), agora).acao).toBe("baixar_roas");
  });

  it("pausada, sem anúncio e sem custo", () => {
    expect(decidir(c({ status: "pausada" }), agora)).toMatchObject({ acao: "falar", grupo: "conferir" });
    expect(decidir(c({ anuncios: 0 }), agora)).toMatchObject({ acao: "conferir" });
    expect(decidir(c({ semCusto: true, margemDireta: null }), agora).titulo).toContain("custo");
    expect(decidir(c({ margemDireta: null }), agora).acao).toBe("falar");
  });
});

describe("a conta por dia e a lista", () => {
  it("o pedaço de hoje conta, e a meia-noite não explode a conta", () => {
    expect(momentoDe(HOJE, 12).diasPassados).toBe(4.5);
    expect(momentoDe(HOJE, 0).diasPassados).toBeCloseTo(4.05);
    expect(usoDaVerba({ gasto: 90, verba: 40 }, 4.5)).toBe(0.5);
    expect(usoDaVerba({ gasto: 90, verba: 0 }, 4.5)).toBeNull();
  });

  it("primeiro o que mexer, e dentro disso quem gasta mais", () => {
    const a = analisarAds([
      c({ id: "ok", margemDireta: 8, gasto: 500 }), c({ id: "pouco", gasto: 10 }), c({ id: "muito", gasto: 60 }),
      c({ id: "espera", mudouRoas: mudou("2026-03-18") }), c({ id: "pausa", gasto: 1, estoque: { unidades: 2, dias: 1, chegando: null }, promocao: { preco: 20, cheio: 30, anuncios: 1 } }), c({ id: "vazia", anuncios: 0 }),
    ], agora);
    expect(a.decisoes.map((d) => d.id)).toEqual(["pausa", "muito", "pouco", "vazia", "espera", "ok"]);
    expect(a.porGrupo.mexer).toHaveLength(3);
    expect(a.porGrupo.conferir.map((d) => d.id)).toEqual(["vazia"]);
  });
});

describe("recado do dono para uma campanha", () => {
  it("vale mais que a regra enquanto estiver no prazo", () => {
    const recado = { texto: "Estou queimando este estoque", ate: "2026-03-25" };
    const d = decidir(c({ margemDireta: -12, recado }), agora);
    expect(d).toMatchObject({ acao: "deixar", grupo: "deixar", titulo: "Não mexa até 25/03", olharDeNovo: "2026-03-26" });
    expect(d.porque).toContain("Estou queimando este estoque");
    expect(decidir(c({ margemDireta: -12, recado: { ...recado, ate: HOJE } }), agora).acao).toBe("deixar");
    expect(decidir(c({ margemDireta: -12, recado: { ...recado, ate: "2026-03-19" } }), agora).acao).toBe("subir_roas");
  });

  it("sem data, vale até ele tirar, mesmo com o estoque acabando", () => {
    expect(decidir(c({ recado: { texto: "Deixe acabar", ate: null }, estoque: { unidades: 3, dias: 1, chegando: null } }), agora)).toMatchObject({ acao: "deixar", titulo: "Não mexa" });
  });
});
