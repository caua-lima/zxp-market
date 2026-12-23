import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O lado do atendimento que fala com o ML e com o Firestore — com os DOIS
 * falsos. Nenhum teste chama o Mercado Livre: responder um comprador real
 * "pra testar" não tem volta. O que se prova:
 *   · a resposta sai UMA vez por toque (trava antes do POST; repetir não reenvia);
 *   · respondida, bloqueada ou de outra loja não recebe nada;
 *   · ler a conversa nunca a marca como lida no ML (`mark_as_read=false`);
 *   · na conversa intermediada a resposta vai pro agente, pela rota certa;
 *   · o aviso vai pra todo o time (todos atendem), com a chave da pergunta/mensagem.
 */

const LOJA = "2420261535";
const AGENTE = "3037675074";
const PACK = "2000009876543210";
const PERGUNTA = "13456789012";

// ── Firestore em memória (o mínimo que o módulo usa) ────────────────────
type Doc = Record<string, unknown>;
const banco = new Map<string, Doc>();
const chave = (col: string, id: string) => `${col}/${id}`;
function refDe(col: string, id: string) {
  const k = chave(col, id);
  return {
    id,
    get: async () => ({ id, exists: banco.has(k), data: () => banco.get(k) }),
    set: async (d: Doc, o?: { merge?: boolean }) => { banco.set(k, o?.merge ? { ...(banco.get(k) ?? {}), ...d } : { ...d }); },
  };
}
function colecao(col: string) {
  const docs = () => [...banco.entries()].filter(([k]) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/"))
    .map(([k, d]) => ({ id: k.slice(col.length + 1), data: () => d }));
  const consulta = (filtro: (d: Doc) => boolean) => ({
    limit: () => ({ get: async () => ({ docs: docs().filter((x) => filtro(x.data())) }) }),
  });
  return {
    doc: (id: string) => refDe(col, id),
    get: async () => ({ docs: docs() }),
    where: (campo: string, _op: string, valor: unknown) => consulta((d) => d[campo] === valor),
  };
}
const db = {
  collection: colecao,
  runTransaction: async <T,>(fn: (tx: { get: (r: ReturnType<typeof refDe>) => unknown; set: (r: ReturnType<typeof refDe>, d: Doc, o?: { merge?: boolean }) => void }) => Promise<T>) => {
    const pendentes: (() => Promise<void>)[] = [];
    const out = await fn({ get: (r) => r.get(), set: (r, d, o) => { pendentes.push(() => r.set(d, o)); } });
    for (const p of pendentes) await p();
    return out;
  },
};
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => db }));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: { increment: (n: number) => n } }));
vi.mock("@/lib/ml/getToken", () => ({ getValidMlAccessToken: vi.fn(async () => "tok") }));
vi.mock("@/lib/empresas", () => ({ caminhoDoTime: () => "controleAcesso" }));

const publicar = vi.fn(async (..._args: unknown[]) => ({ created: true }));
vi.mock("@/lib/notification-dispatch", () => ({
  criarEventoEPublicar: (...args: unknown[]) => publicar(...args),
  especDoPush: (eventId: string, type: string, payload: unknown, _alto: boolean, opcoes: unknown) => ({ eventId, type, payload, opcoes }),
}));

// ── Mercado Livre falso ─────────────────────────────────────────────────
type Chamada = { metodo: string; url: string; corpo?: unknown };
const chamadas: Chamada[] = [];
let rotas: (c: Chamada) => { status: number; corpo?: unknown } | "timeout";
vi.mock("@/lib/ml/fetch-ml", () => ({
  fetchML: async (url: string, init: RequestInit = {}) => {
    const c: Chamada = { metodo: String(init.method ?? "GET"), url: url.replace("https://api.mercadolibre.com", ""), corpo: init.body ? JSON.parse(String(init.body)) : undefined };
    chamadas.push(c);
    const r = rotas(c);
    if (r === "timeout") throw new Error("timeout");
    return new Response(r.corpo === undefined ? "" : JSON.stringify(r.corpo), { status: r.status });
  },
}));

const posts = () => chamadas.filter((c) => c.metodo === "POST");

const pergunta = (over: Record<string, unknown> = {}) => ({
  id: Number(PERGUNTA), seller_id: Number(LOJA), text: "Tem na cor azul?", status: "UNANSWERED",
  item_id: "MLB1234567890", date_created: "2026-12-08T10:15:00.000-03:00", answer: null, from: { id: 111222333 }, ...over,
});
const mensagem = (id: string, de: string, para: string, criada: string, texto = "Quando chega?") => ({
  id, from: { user_id: de }, to: { user_id: para }, text: texto, status: "available",
  message_date: { created: criada }, message_resources: [{ id: PACK, name: "packs" }],
});
const conversa = (over: Record<string, unknown> = {}) => ({
  conversation_status: { path: `/packs/${PACK}/sellers/${LOJA}/conversations/post_sale`, status: "active", substatus: null },
  seller_max_message_length: 350,
  paging: { total: 1 },
  messages: [mensagem("0000000000000001", AGENTE, LOJA, "2026-12-08T09:00:00Z")],
  ...over,
});

let mod: typeof import("./atendimento");
beforeEach(async () => {
  banco.clear();
  chamadas.length = 0;
  publicar.mockClear();
  banco.set("controleAcesso/dono@loja.com", { email: "dono@loja.com", role: "owner" });
  banco.set("controleAcesso/socio@loja.com", { email: "socio@loja.com", role: "partner", permissoesEdicao: ["custos"] });
  banco.set("controleAcesso/atende@loja.com", { email: "atende@loja.com", role: "partner" });
  banco.set("controleAcesso/partner@loja.com", { email: "partner@loja.com", role: "member" });
  banco.set("controleAcesso/colab@loja.com", { email: "colab@loja.com", role: "equipe" });
  rotas = (c) => {
    if (c.url.startsWith(`/questions/${PERGUNTA}`)) return { status: 200, corpo: pergunta() };
    if (c.url.startsWith("/items/bulk?ids=")) return { status: 200, corpo: [{ status_code: 200, body: { id: "MLB1234567890", title: "Erva-Mate 1kg", thumbnail: "http://x/a.jpg" } }] };
    if (c.metodo === "POST" && c.url === "/answers") return { status: 200, corpo: pergunta({ status: "ANSWERED", answer: { text: "Tem sim", status: "ACTIVE" } }) };
    if (c.metodo === "GET" && c.url.startsWith(`/messages/packs/${PACK}`)) return { status: 200, corpo: conversa() };
    if (c.metodo === "POST" && c.url.startsWith(`/messages/packs/${PACK}`)) return { status: 201, corpo: mensagem("0000000000000002", LOJA, AGENTE, "2026-12-08T10:00:00Z", "Já foi") };
    return { status: 404, corpo: { message: "not_found" } };
  };
  vi.resetModules();
  mod = await import("./atendimento");
});

describe("responder pergunta", () => {
  it("manda UMA resposta, com o id e o texto, e audita sem o texto", async () => {
    const r = await mod.responderPergunta(PERGUNTA, "  Tem sim!\r\nAbraço ", LOJA, "dono@loja.com");
    expect(r.ok).toBe(true);
    expect(posts()).toEqual([{ metodo: "POST", url: "/answers", corpo: { question_id: Number(PERGUNTA), text: "Tem sim!\nAbraço\n\nQualquer dúvida, conte com a gente!\nAtt., Cauã Lima | CEO VAZXPRESS" } }]);
    expect(banco.get(`atendimento_envios/pergunta_${PERGUNTA}`)).toMatchObject({ estado: "enviada" });
    const audit = [...banco.entries()].find(([k]) => k.startsWith("auditLog/"))?.[1];
    expect(audit).toMatchObject({ acao: "responder", entidade: "atendimento", por: "dono@loja.com" });
    expect(JSON.stringify(audit)).not.toContain("Tem sim");
  });

  it("o segundo toque não reenvia — nem se a pergunta ainda parecer aberta", async () => {
    await mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "dono@loja.com");
    await expect(mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { http: 409 } });
    expect(posts()).toHaveLength(1);
  });

  it("envio em andamento (duplo toque, duas pessoas): o segundo espera e não manda", async () => {
    banco.set(`atendimento_envios/pergunta_${PERGUNTA}`, { estado: "enviando", em: Date.now() - 2_000 });
    await expect(mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "atende@loja.com")).rejects.toMatchObject({ erro: { http: 409 } });
    expect(posts()).toHaveLength(0);
  });

  it("pergunta já respondida no app do ML: não manda nada", async () => {
    rotas = ((antes) => (c: Chamada) => c.url.startsWith(`/questions/${PERGUNTA}`) ? { status: 200, corpo: pergunta({ status: "ANSWERED" }) } : antes(c))(rotas);
    await expect(mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { codigo: "pergunta_indisponivel" } });
    expect(posts()).toHaveLength(0);
  });

  it("pergunta de outra loja: não acha, não manda", async () => {
    rotas = ((antes) => (c: Chamada) => c.url.startsWith(`/questions/${PERGUNTA}`) ? { status: 200, corpo: pergunta({ seller_id: 999 }) } : antes(c))(rotas);
    await expect(mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { http: 404 } });
    expect(posts()).toHaveLength(0);
  });

  it("texto vazio nem chega ao ML", async () => {
    await expect(mod.responderPergunta(PERGUNTA, "   ", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { http: 400 } });
    expect(chamadas).toHaveLength(0);
  });

  it("ML sem resposta (timeout): 504 e a trava FICA — ninguém reenvia às cegas", async () => {
    rotas = ((antes) => (c: Chamada) => c.metodo === "POST" ? "timeout" as const : antes(c))(rotas);
    await expect(mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { http: 504 } });
    expect(banco.get(`atendimento_envios/pergunta_${PERGUNTA}`)).toMatchObject({ estado: "enviando" });
    await expect(mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { http: 409 } });
    expect(posts()).toHaveLength(1);
  });

  it("ML recusou: a trava libera pra tentar de novo, e o erro vem traduzido", async () => {
    rotas = ((antes) => (c: Chamada) => c.metodo === "POST" ? { status: 403, corpo: { code: "PA_UNAUTHORIZED_RESULT_FROM_POLICIES" } } : antes(c))(rotas);
    await expect(mod.responderPergunta(PERGUNTA, "Tem sim!", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { codigo: "sem_permissao_ml" } });
    expect(banco.get(`atendimento_envios/pergunta_${PERGUNTA}`)).toMatchObject({ estado: "falhou" });
  });
});

describe("responder mensagem pós-venda", () => {
  it("conversa intermediada: vai pro agente, pela rota de conversations, sem marcar nada como lido", async () => {
    const r = await mod.responderConversa(PACK, "Já foi despachado!", "rascunho01", LOJA, "dono@loja.com");
    expect(r).toMatchObject({ ok: true, emRevisao: false });
    expect(posts()).toEqual([{
      metodo: "POST",
      url: `/messages/packs/${PACK}/sellers/${LOJA}/conversations/post_sale?tag=post_sale`,
      corpo: { from: { user_id: LOJA }, to: { user_id: AGENTE }, text: "Já foi despachado!\n\nQualquer dúvida, conte com a gente!\nAtt., Cauã Lima | CEO VAZXPRESS" },
    }]);
    for (const c of chamadas.filter((x) => x.metodo === "GET" && x.url.startsWith("/messages/packs/"))) {
      expect(c.url).toContain("mark_as_read=false");
    }
    expect(banco.get(`atendimento_conversas/${PACK}`)).toMatchObject({ aguardando: false });
  });

  it("o mesmo rascunho não sai duas vezes; outro rascunho sai", async () => {
    await mod.responderConversa(PACK, "Já foi!", "rascunho01", LOJA, "dono@loja.com");
    await expect(mod.responderConversa(PACK, "Já foi!", "rascunho01", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { http: 409 } });
    expect(posts()).toHaveLength(1);
    await mod.responderConversa(PACK, "Mais uma coisa", "rascunho02", LOJA, "dono@loja.com");
    expect(posts()).toHaveLength(2);
  });

  it("conversa bloqueada: não manda", async () => {
    rotas = ((antes) => (c: Chamada) => c.metodo === "GET" && c.url.startsWith("/messages/packs/")
      ? { status: 200, corpo: conversa({ conversation_status: { status: "blocked", substatus: "blocked_by_time", path: null } }) } : antes(c))(rotas);
    await expect(mod.responderConversa(PACK, "Oi", "rascunho01", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { codigo: "conversa_bloqueada" } });
    expect(posts()).toHaveLength(0);
  });

  it("texto acima do limite DA CONVERSA: recusa aqui, antes do ML", async () => {
    await expect(mod.responderConversa(PACK, "a".repeat(351), "rascunho01", LOJA, "dono@loja.com")).rejects.toMatchObject({ erro: { codigo: "texto_longo" } });
    expect(posts()).toHaveLength(0);
  });

  it("202 em revisão: diz que o ML ainda vai moderar", async () => {
    rotas = ((antes) => (c: Chamada) => c.metodo === "POST" ? { status: 202, corpo: { ...mensagem("0000000000000002", LOJA, AGENTE, "2026-12-08T10:00:00Z"), status: "pending_review" } } : antes(c))(rotas);
    expect(await mod.responderConversa(PACK, "Oi", "rascunho01", LOJA, "dono@loja.com")).toMatchObject({ emRevisao: true });
  });
});

describe("webhook → aviso", () => {
  it("pergunta aberta: um aviso, só pra quem atende, com a chave da pergunta e o link dela", async () => {
    const d = await mod.processarNotificacaoDePergunta(PERGUNTA, LOJA);
    expect(d).toEqual({ tipo: "feito", resultado: "pergunta_avisada" });
    expect(publicar).toHaveBeenCalledTimes(1);
    const [evento, , opcoes] = publicar.mock.calls[0] as [Record<string, unknown>, unknown, { audiencia: string[] }];
    expect(evento).toMatchObject({
      type: "question_new", dedupeKey: `question_new:${PERGUNTA}`, questionId: PERGUNTA,
      deepLink: `/?tab=atendimento&item=${PERGUNTA}&tipo=pergunta`, productName: "Erva-Mate 1kg",
    });
    // Todo o time atende (decisão do dono, 08/12/2026) — inclusive Partner e Colaboradora.
    expect(opcoes.audiencia).toEqual(["atende@loja.com", "colab@loja.com", "dono@loja.com", "partner@loja.com", "socio@loja.com"]);
    expect(posts()).toHaveLength(0);
  });

  it("pergunta respondida (o ML avisa a resposta também) ou de outra loja: nada", async () => {
    rotas = ((antes) => (c: Chamada) => c.url.startsWith(`/questions/${PERGUNTA}`) ? { status: 200, corpo: pergunta({ status: "ANSWERED" }) } : antes(c))(rotas);
    expect(await mod.processarNotificacaoDePergunta(PERGUNTA, LOJA)).toMatchObject({ tipo: "descartado" });
    rotas = ((antes) => (c: Chamada) => c.url.startsWith(`/questions/${PERGUNTA}`) ? { status: 200, corpo: pergunta({ seller_id: 999 }) } : antes(c))(rotas);
    expect(await mod.processarNotificacaoDePergunta(PERGUNTA, LOJA)).toEqual({ tipo: "descartado", resultado: "nao_e_do_vendedor" });
    expect(publicar).not.toHaveBeenCalled();
  });

  it("time vazio: não publica (evento sem audiência cairia na Central do time)", async () => {
    for (const k of [...banco.keys()]) if (k.startsWith("controleAcesso/")) banco.delete(k);
    expect(await mod.processarNotificacaoDePergunta(PERGUNTA, LOJA)).toEqual({ tipo: "descartado", resultado: "sem_quem_atenda" });
    expect(publicar).not.toHaveBeenCalled();
  });

  it("mensagem do comprador: abre a conversa no índice e avisa, com o link da conversa", async () => {
    rotas = ((antes) => (c: Chamada) => c.url.startsWith("/messages/0000000000000001")
      ? { status: 200, corpo: { messages: [mensagem("0000000000000001", AGENTE, LOJA, "2026-12-08T09:00:00Z")] } } : antes(c))(rotas);
    const d = await mod.processarNotificacaoDeMensagem("0000000000000001", LOJA);
    expect(d).toEqual({ tipo: "feito", resultado: "mensagem_avisada" });
    expect(banco.get(`atendimento_conversas/${PACK}`)).toMatchObject({ aguardando: true, ultimaMensagemId: "0000000000000001" });
    const [evento] = publicar.mock.calls[0] as [Record<string, unknown>];
    expect(evento).toMatchObject({ type: "message_new", dedupeKey: "message_new:0000000000000001", packId: PACK, deepLink: `/?tab=atendimento&item=${PACK}&tipo=conversa` });
  });

  it("mensagem da própria loja: só fecha a conversa no índice, sem aviso", async () => {
    banco.set(`atendimento_conversas/${PACK}`, { aguardando: true, ultimaMensagemEm: Date.parse("2026-12-08T09:00:00Z") });
    rotas = ((antes) => (c: Chamada) => c.url.startsWith("/messages/0000000000000002")
      ? { status: 200, corpo: mensagem("0000000000000002", LOJA, AGENTE, "2026-12-08T10:00:00Z") } : antes(c))(rotas);
    expect(await mod.processarNotificacaoDeMensagem("0000000000000002", LOJA)).toEqual({ tipo: "descartado", resultado: "mensagem_da_loja" });
    expect(banco.get(`atendimento_conversas/${PACK}`)).toMatchObject({ aguardando: false });
    expect(publicar).not.toHaveBeenCalled();
  });

  it("mensagem mais velha que a última vista não reabre a conversa", async () => {
    banco.set(`atendimento_conversas/${PACK}`, { aguardando: false, ultimaMensagemEm: Date.parse("2026-12-08T12:00:00Z") });
    rotas = ((antes) => (c: Chamada) => c.url.startsWith("/messages/0000000000000001")
      ? { status: 200, corpo: mensagem("0000000000000001", AGENTE, LOJA, "2026-12-08T09:00:00Z") } : antes(c))(rotas);
    await mod.processarNotificacaoDeMensagem("0000000000000001", LOJA);
    expect(banco.get(`atendimento_conversas/${PACK}`)).toMatchObject({ aguardando: false });
  });
});

describe("lista de não respondidas", () => {
  it("junta índice e não lidas do ML, relê cada uma e mostra só a que termina no comprador", async () => {
    const OUTRO = "2000001111111111";
    banco.set(`atendimento_conversas/${OUTRO}`, { aguardando: true, ultimaMensagemEm: 1 });
    rotas = ((antes) => (c: Chamada) => {
      if (c.url.startsWith("/messages/unread")) return { status: 200, corpo: { results: [{ resource: `/packs/${PACK}/sellers/${LOJA}`, count: 1 }] } };
      // A OUTRO já foi respondida no app do ML: a última é da loja.
      if (c.url.startsWith(`/messages/packs/${OUTRO}`)) return { status: 200, corpo: conversa({ messages: [mensagem("0000000000000009", LOJA, AGENTE, "2026-12-08T08:00:00Z")] }) };
      return antes(c);
    })(rotas);
    const r = await mod.listarConversasAguardando(LOJA);
    expect(r.conversas.map((c) => c.packId)).toEqual([PACK]);
    expect(r.avisoParcial).toBeNull();
    expect(banco.get(`atendimento_conversas/${OUTRO}`)).toMatchObject({ aguardando: false });
    expect(chamadas.filter((c) => c.url.startsWith("/messages/packs/")).every((c) => c.url.includes("mark_as_read=false"))).toBe(true);
    expect(posts()).toHaveLength(0);
  });
});

describe("o comprador pelo nome (só na tela)", () => {
  it("pergunta: o apelido vem do usuário que perguntou", async () => {
    rotas = ((antes) => (c: Chamada) => c.url === "/users/111222333" ? { status: 200, corpo: { id: 111222333, nickname: "COMPRADOR99" } } : antes(c))(rotas);
    const p = await mod.lerPerguntaDaLoja(PERGUNTA, LOJA);
    expect(p?.comprador).toEqual({ nome: null, apelido: "COMPRADOR99" });
  });

  it("conversa: o primeiro nome vem do pedido, e nada disso vai pro banco", async () => {
    banco.set(`ml_orders/${PACK}`, { order_id: "2000005555555555", items: [{ title: "Erva-Mate 1kg" }] });
    rotas = ((antes) => (c: Chamada) => c.url === "/orders/2000005555555555"
      ? { status: 200, corpo: { id: 2000005555555555, buyer: { id: 111222333, nickname: "COMPRADOR99", first_name: "MARIA CLARA" } } } : antes(c))(rotas);
    const c = await mod.lerConversaDaLoja(PACK, LOJA);
    expect(c.comprador).toEqual({ nome: "Maria", apelido: "COMPRADOR99" });
    expect(JSON.stringify([...banco.values()])).not.toMatch(/Maria|COMPRADOR99/);
    expect(posts()).toHaveLength(0);
  });

  it("o ML não deu o nome: segue sem ele", async () => {
    const p = await mod.lerPerguntaDaLoja(PERGUNTA, LOJA);
    expect(p?.comprador).toBeNull();
    expect(p?.status).toBe("UNANSWERED");
  });
});
