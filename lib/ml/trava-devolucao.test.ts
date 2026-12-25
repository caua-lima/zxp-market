import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A trava inteira com Firestore e Mercado Livre FALSOS: ela altera a quantidade
 * de anúncio de verdade, então o que se prova é quando ela escreve e, mais
 * importante, quando ela NÃO escreve.
 */
vi.mock("server-only", () => ({}));
type Doc = Record<string, unknown>;
const banco = new Map<string, Doc>();
/** Documentos lidos por getAll (é a leitura que a conferência no ML faz no banco). */
const lidosNoGetAll: string[] = [];
const refDe = (col: string, id: string) => {
  const k = `${col}/${id}`;
  return {
    id,
    caminho: k,
    get: async () => ({ id, exists: banco.has(k), data: () => banco.get(k), get: (c: string) => banco.get(k)?.[c] }),
    set: async (d: Doc, o?: { merge?: boolean }) => { banco.set(k, o?.merge ? { ...(banco.get(k) ?? {}), ...d } : { ...d }); },
  };
};
type Ref = ReturnType<typeof refDe>;
const db = {
  collection: (col: string) => {
    const docs = (f: (d: Doc) => boolean = () => true) => [...banco.entries()].filter(([k, d]) => k.startsWith(`${col}/`) && f(d))
      .map(([k, d]) => { const id = k.slice(col.length + 1); return { id, exists: true, ref: refDe(col, id), data: () => d, get: (c: string) => d[c] }; });
    return {
      doc: (id: string) => refDe(col, id),
      get: async () => ({ docs: docs() }),
      where: (c: string, _op: string, v: string) => ({ get: async () => ({ docs: docs((d) => String(d[c] ?? "") >= v) }) }),
    };
  },
  getAll: async (...refs: Ref[]) => { lidosNoGetAll.push(...refs.map((r) => r.caminho)); return Promise.all(refs.map((r) => r.get())); },
  runTransaction: async <T,>(fn: (tx: { get: (r: Ref) => unknown; set: (r: Ref, d: Doc, o?: { merge?: boolean }) => void }) => Promise<T>) =>
    fn({ get: (r) => r.get(), set: (r, d, o) => { void r.set(d, o); } }),
};
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => db }));
vi.mock("@/lib/ml/getToken", () => ({ getValidMlAccessToken: async () => "tok" }));
vi.mock("@/lib/ml/notificar-venda", () => ({ buildPayload: () => ({}) }));
/** Avisos publicados (o envio de verdade é de lib/notification-dispatch). */
const avisos: { dedupeKey: string; title: string; body: string }[] = [];
vi.mock("@/lib/notification-dispatch", () => ({
  criarEventoEPublicar: async (e: { dedupeKey: string; title: string; body: string }) => { avisos.push(e); return {}; },
  especDoPush: () => ({}),
}));
/** Avaria no DRE (lib/ml/devolucoes): só se registra quem foi marcado. */
const avarias: string[] = [];
const avariasDesfeitas: string[] = [];
vi.mock("@/lib/ml/devolucoes", () => ({
  COLECAO_CASOS: "devolucoes_ml",
  marcarAvariadoNaChegada: async (id: string) => { avarias.push(id); return "anotado"; },
  desfazerAvariaNaChegada: async (id: string) => { avariasDesfeitas.push(id); },
}));

const ANUNCIO = "MLB5522858977";
let noML = 0;
let loteVazio = false;
const gravou: number[] = [];
/** Respostas do ML por caminho exato (reclamação, devolução, conferência, envio); o que não estiver aqui é 404. */
const respostas = new Map<string, { status: number; body: unknown }>();
const perguntas: string[] = [];
vi.mock("@/lib/ml/fetch-ml", () => ({
  fetchML: async (url: string, init: RequestInit = {}) => {
    const corpo = () => ({ id: ANUNCIO, title: "Erva", available_quantity: noML, shipping: { logistic_type: "xd_drop_off" }, variations: [] });
    if (init.method === "PUT") { noML = JSON.parse(String(init.body)).available_quantity; gravou.push(noML); return new Response("{}", { status: 200 }); }
    const caminho = new URL(url).pathname;
    if (caminho.startsWith("/post-purchase") || caminho.startsWith("/shipments")) {
      perguntas.push(caminho);
      const r = respostas.get(caminho) ?? { status: 404, body: {} };
      return new Response(JSON.stringify(r.body), { status: r.status });
    }
    if (url.includes("/items?ids=")) return new Response("", { status: 410 });
    if (url.includes("/items/bulk?ids=")) return new Response(JSON.stringify([loteVazio ? {} : { body: corpo() }]), { status: 200 });
    return new Response(JSON.stringify(corpo()), { status: 200 });
  },
}));
const { chegouDevolucao, rodarTravaDeDevolucao } = await import("./trava-devolucao");

const H = 3600000;
const estado = () => banco.get(`trava_estoque/${ANUNCIO}`);
function cenario(o: { lidaHaHoras: number; antes: number; agora: number; devolucao?: number }) {
  const t = Date.now();
  noML = o.agora;
  banco.set("trava_estoque/_config", { desde: t - 30 * 24 * H, ultimaRodada: t - H });
  banco.set("estoque/p1", { id: "p1", name: "Abacaxi", mlbs: [ANUNCIO] });
  banco.set(`trava_estoque/${ANUNCIO}`, { quantidade: o.antes, lidaEm: t - o.lidaHaHoras * H, sobras: [] });
  if (o.devolucao) banco.set(`devolucoes_a_caminho/9_${ANUNCIO}`, {
    id: `9_${ANUNCIO}`, orderId: "9", mlb: ANUNCIO, productId: "p1", produto: "Abacaxi", unidades: o.devolucao,
    repostoPeloML: 0, tirado: 0, posto: 0, chegaram: 0, canceladaEm: t - 200 * H, criadaEm: t - 200 * H, historico: [],
  });
}
beforeEach(() => {
  banco.clear(); gravou.length = 0; loteVazio = false;
  respostas.clear(); perguntas.length = 0; avisos.length = 0; avarias.length = 0; avariasDesfeitas.length = 0; lidosNoGetAll.length = 0;
});

describe("trava de devolução, do começo ao fim", () => {
  it("o ML repôs 2 que não chegaram: tira só as 2 e não repete na rodada seguinte", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 12, devolucao: 2 });
    expect((await rodarTravaDeDevolucao()).retiradas).toEqual(["Abacaxi: 12 → 10"]);
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([10]);
    expect(estado()?.quantidade).toBe(10);
  });
  it("sem devolução a caminho, o que o dono aumentou fica como está", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 300 });
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([]);
  });
  it("mais de 3 dias sem leitura: só registra a quantidade de agora", async () => {
    cenario({ lidaHaHoras: 100, antes: 10, agora: 12, devolucao: 2 });
    const r = await rodarTravaDeDevolucao();
    expect([gravou, r.retiradas, r.rearmados, estado()?.quantidade]).toEqual([[], [], ["Abacaxi: 10 → 12"], 12]);
  });
  it("o ML não devolveu o anúncio: não escreve, não zera e avisa", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 12, devolucao: 2 });
    loteVazio = true;
    const r = await rodarTravaDeDevolucao();
    expect([gravou, estado()?.quantidade, r.anuncios]).toEqual([[], 10, 0]);
    expect(r.falhas[0]).toContain(ANUNCIO);
  });
});

/**
 * A VOLTA SOZINHA AO ESTOQUE (lib/domain/devolucao-no-ml.ts): o ML diz que a
 * devolução chegou e foi encerrada sem problema → o mesmo "Chegou" do clique.
 * O que se prova: quando sobe, quanto sobe, e quando NÃO sobe.
 */
describe("devolução resolvida pelo ML, do começo ao fim", () => {
  const ID = `9_${ANUNCIO}`;
  const dev = () => banco.get(`devolucoes_a_caminho/${ID}`) as Record<string, unknown> & { historico: string[]; conclusao?: { tipo: string; quantidade?: number } };
  const comEnvio = (envio: Record<string, unknown>) => {
    banco.set("ml_orders/9", { shipping_id: 900 });
    respostas.set("/shipments/900", { status: 200, body: envio });
  };
  const comReclamacao = (o: { status: string; acoes?: { action: string; due_date?: string }[]; envio?: string; voltam?: number; conferencia?: unknown; historico?: unknown[] }) => {
    banco.set("ml_returns/9", { tipo: "devolucao", claim_id: "5", date_created: new Date().toISOString() });
    respostas.set("/post-purchase/v1/claims/5", { status: 200, body: { id: 5, status: o.status, players: [{ role: "respondent", type: "seller", available_actions: o.acoes ?? [] }] } });
    respostas.set("/post-purchase/v2/claims/5/returns", { status: 200, body: {
      id: 77, status: o.status === "closed" ? "closed" : "shipped",
      shipments: [{ shipment_id: 901, status: o.envio ?? "delivered", type: "return", destination: { name: "seller_address" } }],
      ...(o.voltam != null ? { orders: [{ item_id: ANUNCIO, return_quantity: o.voltam }] } : {}),
    } });
    if (o.conferencia) respostas.set("/post-purchase/v1/returns/77/reviews", { status: 200, body: o.conferencia });
    respostas.set("/post-purchase/v1/claims/5/actions-history", { status: 200, body: o.historico ?? [] });
  };
  const conferidaHa = (horas: number) => banco.set(`devolucoes_a_caminho/${ID}`, { ...dev(), conferidaNoMLEm: Date.now() - horas * H });

  it("não entregue que o ML marcou como devolvido: sobe 1, avisa, e não repete", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comEnvio({ status: "not_delivered", substatus: "returned", status_history: { date_returned: new Date(Date.now() - H).toISOString() } });
    const r = await rodarTravaDeDevolucao();
    expect(gravou).toEqual([11]);
    expect(r.automaticas).toHaveLength(1);
    expect(dev()).toMatchObject({ chegaram: 1, posto: 1, conclusao: { tipo: "chegou", quantidade: 1 } });
    expect(estado()?.quantidade).toBe(11);
    expect(avisos.map((a) => a.dedupeKey)).toEqual([`devolucao-ml:chegou:${ID}`]);
    await rodarTravaDeDevolucao();
    expect([gravou, avisos.length]).toEqual([[11], 1]);
  });

  it("reclamação encerrada pelo prazo, entregue a você: sobe; e um problema registrado depois tira de novo", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comReclamacao({ status: "closed" });
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([11]);
    expect(dev()).toMatchObject({ claimId: "5", chegaram: 1, conclusao: { tipo: "chegou" } });
    expect(dev().historico.at(-1)).toContain("o prazo de conferir acabou e o ML encerrou como recebida");

    // Dois dias depois, a conferência aparece com problema: as unidades saem do anúncio de novo.
    respostas.set("/post-purchase/v1/returns/77/reviews", { status: 200, body: { reviews: [{ resource_reviews: [{ seller_status: "failed", product_condition: "unsaleable" }] }] } });
    conferidaHa(3);
    await rodarTravaDeDevolucao();
    expect(dev()).toMatchObject({ chegaram: 0, encerrada: true, avariada: true, conclusao: { tipo: "problema" } });
    expect(avarias).toEqual(["9"]);
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([11, 10]);
  });

  it("você marcou no ML que chegou com problema: NÃO sobe, sai da lista, avaria no DRE e avisa", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comReclamacao({ status: "closed", conferencia: { reviews: [{ resource_reviews: [{ seller_status: "failed", product_condition: "unsaleable" }] }] } });
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([]);
    expect(dev()).toMatchObject({ encerrada: true, avariada: true, conclusao: { tipo: "problema" }, chegaram: 0 });
    expect(avarias).toEqual(["9"]);
    expect(avisos.map((a) => a.dedupeKey)).toEqual([`devolucao-ml:problema:${ID}`]);
  });

  it("chegou e a conferência está aberta: não mexe, mostra o prazo e não relê antes de 30 min", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comReclamacao({ status: "opened", acoes: [{ action: "return_review_ok", due_date: "2026-12-29T23:59:00.000-03:00" }, { action: "return_review_fail" }] });
    await rodarTravaDeDevolucao();
    expect([gravou, avisos.length, dev().conclusao]).toEqual([[], 0, undefined]);
    // Enquanto dá pra conferir, nem conferência nem histórico: a resposta seria a mesma.
    expect(perguntas).toEqual(["/post-purchase/v1/claims/5", "/post-purchase/v2/claims/5/returns"]);
    expect(dev().noML).toMatchObject({ situacao: "chegou aí — confira no ML até 29/12" });
    expect(dev().historico.at(-1)).toContain("no ML: chegou aí — confira no ML até 29/12");
    const lidas = perguntas.length;
    await rodarTravaDeDevolucao();
    expect(perguntas.length).toBe(lidas);
  });

  it("o ML não respondeu: não mexe em nada", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    banco.set("ml_orders/9", { shipping_id: 900 });
    respostas.set("/shipments/900", { status: 500, body: {} });
    await rodarTravaDeDevolucao();
    expect([gravou, avisos.length, dev().conclusao, dev().chegaram]).toEqual([[], 0, undefined, 0]);
    expect(dev().noML).toMatchObject({ situacao: "não consegui ler no ML agora — tento de novo" });
  });

  it("leitura que falha não troca a situação nem enche o histórico, e tenta de novo em 10 min", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comEnvio({ status: "not_delivered", substatus: "returning_to_sender" });
    await rodarTravaDeDevolucao();
    const linhas = dev().historico.length;
    expect(dev().noML).toMatchObject({ situacao: "não entregue — o pacote está voltando pra você" });

    respostas.set("/shipments/900", { status: 429, body: {} });
    conferidaHa(1);
    await rodarTravaDeDevolucao();
    expect(dev()).toMatchObject({ leituraFalhou: true, noML: { situacao: "não entregue — o pacote está voltando pra você" } });
    expect(dev().historico).toHaveLength(linhas);

    // 5 min depois não relê; 11 min depois, sim — e a leitura boa limpa a falha.
    respostas.set("/shipments/900", { status: 200, body: { status: "not_delivered", substatus: "returning_to_sender" } });
    const lidas = perguntas.length;
    banco.set(`devolucoes_a_caminho/${ID}`, { ...dev(), conferidaNoMLEm: Date.now() - 5 * 60000 });
    await rodarTravaDeDevolucao();
    expect(perguntas.length).toBe(lidas);
    banco.set(`devolucoes_a_caminho/${ID}`, { ...dev(), conferidaNoMLEm: Date.now() - 11 * 60000 });
    await rodarTravaDeDevolucao();
    expect(perguntas.length).toBe(lidas + 1);
    expect(dev().leituraFalhou).toBeUndefined();
    expect(gravou).toEqual([]);
  });

  it("não relê o pedido a cada conferência: o envio fica guardado na devolução", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comEnvio({ status: "not_delivered", substatus: "returning_to_sender" });
    await rodarTravaDeDevolucao();
    expect(lidosNoGetAll).toEqual(["ml_orders/9", "devolucoes_ml/9"]);
    expect(dev().envioId).toBe("900");
    lidosNoGetAll.length = 0;
    conferidaHa(1);
    await rodarTravaDeDevolucao();
    // Só o caso da aba Devoluções (pra achar uma reclamação aberta depois); o pedido, não.
    expect(lidosNoGetAll).toEqual(["devolucoes_ml/9"]);
    expect(perguntas.at(-1)).toBe("/shipments/900");
  });

  it("outro já está pondo a chegada no anúncio: não soma de novo", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    banco.set(`devolucoes_a_caminho/${ID}`, { ...dev(), registrandoAte: Date.now() + 30000 });
    comEnvio({ status: "not_delivered", substatus: "returned" });
    await rodarTravaDeDevolucao();
    expect([gravou, avisos.length, dev().chegaram, dev().conclusao]).toEqual([[], 0, 0, undefined]);
    // E o clique do dono, nesse meio tempo, pede pra esperar em vez de somar.
    const r = await chegouDevolucao(ID, 1, "dono");
    expect(r).toEqual({ ok: false, texto: "Essa devolução está sendo registrada agora. Confira de novo em um minuto." });
    expect(gravou).toEqual([]);
  });

  it("a chegada automática usa a devolução relida do banco e apaga a reserva", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comEnvio({ status: "not_delivered", substatus: "returned" });
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([11]);
    expect(dev()).toMatchObject({ chegaram: 1, posto: 1, conclusao: { tipo: "chegou", quantidade: 1 } });
    expect(dev().registrandoAte).toBeUndefined();
  });

  it("devolução parcial: sobe só o que voltou e tira o resto da lista", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 2 });
    comReclamacao({ status: "closed", voltam: 1 });
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([11]);
    expect(dev()).toMatchObject({ chegaram: 1, encerrada: true, conclusao: { tipo: "chegou", quantidade: 1 } });
    expect(dev().historico.at(-1)).toContain("As outras 1 un ficaram com o comprador.");
  });

  it("extraviado no caminho: continua na lista, avisa uma vez só", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comEnvio({ status: "not_delivered", substatus: "lost" });
    await rodarTravaDeDevolucao();
    conferidaHa(1);
    await rodarTravaDeDevolucao();
    expect([gravou, dev().encerrada ?? false, avisos.map((a) => a.dedupeKey)]).toEqual([[], false, [`devolucao-ml:extraviado:${ID}`]]);
  });

  it("o 'Chegou' do dono não pergunta nada ao ML; e o 'Chegou mesmo assim' desfaz a avaria", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    comReclamacao({ status: "closed", conferencia: { reviews: [{ resource_reviews: [{ seller_status: "failed" }] }] } });
    banco.set(`devolucoes_a_caminho/${ID}`, { ...dev(), encerrada: true, avariada: true, conclusao: { tipo: "problema", texto: "x", em: Date.now() } });
    const r = await chegouDevolucao(ID, 1, "dono");
    expect(r.ok).toBe(true);
    expect(perguntas).toEqual([]);
    expect(gravou).toEqual([11]);
    expect(dev()).toMatchObject({ chegaram: 1, encerrada: false });
    expect([dev().conclusao, dev().avariada]).toEqual([undefined, undefined]);
    expect(avariasDesfeitas).toEqual(["9"]);
  });

  it("reclamação encerrada sem devolução e pacote entregue ao comprador: sai da lista sem mexer no anúncio", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 1 });
    banco.set("devolucoes_ml/9", { claimId: "6" });
    respostas.set("/post-purchase/v1/claims/6", { status: 200, body: { id: 6, status: "closed", players: [] } });
    comEnvio({ status: "delivered" });
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([]);
    expect(dev()).toMatchObject({ claimId: "6", encerrada: true, chegaram: 0, conclusao: { tipo: "nao_vai_chegar" } });
    expect(avisos.map((a) => a.dedupeKey)).toEqual([`devolucao-ml:nao_vai_chegar:${ID}`]);
    expect(perguntas).toEqual(["/post-purchase/v1/claims/6", "/post-purchase/v2/claims/6/returns", "/shipments/900"]);
  });

  it("você já marcou 'Chegou' em 1 de 2 e o ML encerra dizendo que volta 1: não sobe de novo", async () => {
    cenario({ lidaHaHoras: 1, antes: 10, agora: 10, devolucao: 2 });
    expect((await chegouDevolucao(ID, 1, "dono")).ok).toBe(true);
    expect(gravou).toEqual([11]);
    comReclamacao({ status: "closed", voltam: 1 });
    await rodarTravaDeDevolucao();
    expect(gravou).toEqual([11]);
    expect(dev()).toMatchObject({ chegaram: 1, encerrada: true, conclusao: { tipo: "nao_vai_chegar" } });
    expect(dev().historico.at(-1)).toContain("as outras 1 un ficaram com o comprador");
  });
});
