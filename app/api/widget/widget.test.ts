import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

/** As rotas do widget do iPhone com banco e cálculo simulados. */

const sessao = vi.hoisted(() => ({ atual: null as null | { email: string; tenantId: string | null } }));
vi.mock("@/lib/api-auth", () => ({
  requireAccess: vi.fn(async () => (sessao.atual ? { ...sessao.atual } : NextResponse.json({ error: "unauthorized" }, { status: 401 }))),
}));

const docs = vi.hoisted(() => ({ m: new Map<string, Record<string, unknown>>() }));
vi.mock("@/lib/firebase/admin", () => {
  const ref = (path: string) => ({
    path,
    get: async () => ({ exists: docs.m.has(path), data: () => docs.m.get(path), get: (k: string) => docs.m.get(path)?.[k] }),
    set: async (v: Record<string, unknown>) => { docs.m.set(path, v); },
    delete: async () => { docs.m.delete(path); },
    update: async (v: Record<string, unknown>) => {
      if (!docs.m.has(path)) throw Object.assign(new Error("not found"), { code: 5 });
      const atual: Record<string, unknown> = { ...(docs.m.get(path) ?? {}) };
      for (const [k, val] of Object.entries(v)) {
        // "a.b" como no Firestore: campo dentro do mapa.
        const [topo, sub] = k.split(".");
        if (sub) atual[topo] = { ...((atual[topo] as object) ?? {}), [sub]: val }; else atual[k] = val;
      }
      docs.m.set(path, atual);
    },
  });
  return {
    getAdminDb: () => ({
      doc: (p: string) => ref(p),
      collection: (c: string) => ({
        doc: (id: string) => ref(`${c}/${id}`),
        where: (campo: string, _op: string, valor: unknown) => ({
          limit: () => ({ get: async () => ({ docs: [...docs.m.entries()].filter(([k, v]) => k.startsWith(`${c}/`) && v[campo] === valor).map(([k, v]) => ({ id: k.split('/')[1], ref: ref(k), get: (f: string) => v[f] })) }) }),
          get: async () => ({ docs: [...docs.m.entries()].filter(([k, v]) => k.startsWith(`${c}/`) && v[campo] === valor).map(([k, v]) => ({ ref: ref(k), get: (f: string) => v[f] })) }),
        }),
      }),
    }),
  };
});
vi.mock("server-only", () => ({}));
const avisosVigia = vi.hoisted(() => ({ lista: [] as string[], pulsos: [] as string[][], toques: [] as string[], datas: [] as string[][], notas: [] as Record<string, string>[] }));
vi.mock("@/lib/ml/vigia-agenda-full", () => ({
  COLECAO_VIGIAS: "full_agenda_vigias",
  avisarAgendaLiberada: vi.fn(async (id: string, datas: string[]) => { avisosVigia.lista.push(id); avisosVigia.datas.push(datas); return 1; }),
  testarAvisoDaAgenda: vi.fn(async () => 2),
  avisarAindaSemData: vi.fn(async (ids: string[], _dono: string, _agora: number, notas: Record<string, string>) => { avisosVigia.pulsos.push(ids); avisosVigia.notas.push(notas); return 1; }),
  repetirAlarmeDaAgenda: vi.fn(async (id: string, toque: number) => { avisosVigia.toques.push(`${id}#${toque}`); return 1; }),
  MAX_TOQUES: 3,
  MAX_VIGIAS: 5,
  DOC_DA_EXTENSAO: "_extensao",
  INTERVALO_DO_TOQUE_MS: 50_000,
}));
vi.mock("@/lib/firebase/contexto-tenant", () => ({ comTenant: (_t: string, fn: () => unknown) => fn() }));
const calc = vi.hoisted(() => ({ chamadas: [] as unknown[] }));
vi.mock("@/lib/ml/ao-vivo-calculo", () => ({
  calcularAoVivo: vi.fn(async (o: unknown) => {
    calc.chamadas.push(o);
    return { doCache: false, body: {
      dia: "2026-10-24", atualizadoEm: 5, hoje: { vendas: 100, pedidos: 2, unidades: 3 }, ontemAteAgora: { vendas: 50 }, porHora: { hoje: Array(24).fill(0) },
      ultimaVenda: null, metaDoDia: null, visitas: 99, topProdutos: [{ estoque: 7 }], compradores: 2,
    } };
  }),
}));

const { POST, DELETE } = await import("./token/route");
const { GET } = await import("./ao-vivo/route");
const { GET: listar, POST: contar } = await import("./vigias/route");
const { hashDoToken } = await import("@/lib/domain/widget-token");

const req = (url: string, metodo = "GET") => new Request(url, { method: metodo });
const gerar = async () => (await (await POST(req("https://app.test/api/widget/token", "POST"))).json()) as { url: string; script: string };

beforeEach(() => { docs.m.clear(); calc.chamadas.length = 0; sessao.atual = { email: "Dono@A.com", tenantId: null }; docs.m.set("controleAcesso/dono@a.com", { email: "dono@a.com" }); });

describe("widget", () => {
  it("gera o código (só o hash fica), devolve a URL e o script prontos", async () => {
    const r = await gerar();
    expect(r.url).toMatch(/^https:\/\/app\.test\/api\/widget\/ao-vivo\?t=zw_[A-Za-z0-9_-]{43}$/);
    expect(r.script).toContain(JSON.stringify(r.url));
    const token = new URL(r.url).searchParams.get("t")!;
    expect([...docs.m.keys()].some((k) => k.includes(token))).toBe(false);
    expect(docs.m.get(`widget_tokens/${hashDoToken(token)}`)).toMatchObject({ email: "dono@a.com", tenantId: null });
  });

  it("o código devolve só o placar (sem visitas, estoque nem lucro)", async () => {
    const { url } = await gerar();
    const r = await GET(req(url));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ dia: "2026-10-24", vendas: 100, pedidos: 2 });
    expect(JSON.stringify(j)).not.toMatch(/visitas|estoque|lucro|custo/);
    expect(calc.chamadas[0]).toEqual({ empresa: "raiz" });
  });

  it("gerar de novo revoga o anterior; revogar apaga", async () => {
    const a = await gerar(), b = await gerar();
    expect((await GET(req(a.url))).status).toBe(401);
    expect((await GET(req(b.url))).status).toBe(200);
    expect((await DELETE(req("https://app.test/api/widget/token", "DELETE"))).status).toBe(200);
    expect((await GET(req(b.url))).status).toBe(401);
  });

  it("recusa código torto, desconhecido e de quem saiu da equipe ou venceu", async () => {
    expect((await GET(req("https://app.test/api/widget/ao-vivo"))).status).toBe(401);
    expect((await GET(req("https://app.test/api/widget/ao-vivo?t=zw_curto"))).status).toBe(401);
    expect((await GET(req(`https://app.test/api/widget/ao-vivo?t=zw_${"a".repeat(43)}`))).status).toBe(401);
    const { url } = await gerar();
    docs.m.set("controleAcesso/dono@a.com", { email: "dono@a.com", expiraEm: 1 });
    expect((await GET(req(url))).status).toBe(401);
    docs.m.delete("controleAcesso/dono@a.com");
    expect((await GET(req(url))).status).toBe(401);
  });

  it("na empresa, confere o membro da empresa e calcula a empresa certa", async () => {
    sessao.atual = { email: "dono@a.com", tenantId: "t-a" };
    docs.m.set("tenants/t-a/members/dono@a.com", { email: "dono@a.com" });
    const { url } = await gerar();
    expect((await GET(req(url))).status).toBe(200);
    expect(calc.chamadas[0]).toEqual({ empresa: "t-a" });
    docs.m.delete("tenants/t-a/members/dono@a.com");
    expect((await GET(req(url))).status).toBe(401);
  });

  it("sem sessão não gera código", async () => {
    sessao.atual = null;
    expect((await POST(req("https://app.test/api/widget/token", "POST"))).status).toBe(401);
  });
});

const COLETA = "com horário: coleta no endereço escolhido · 2026-11-06";

describe("vigia pela extensão do Chrome (/api/widget/vigias)", () => {
  const gerarVigia = async () => (await (await POST(req("https://app.test/api/widget/token?uso=vigia", "POST"))).json()) as { url: string; script?: string };
  const postar = (url: string, corpo: unknown) => contar(new Request(url, { method: "POST", body: JSON.stringify(corpo) }));

  it("código da vigia não revoga o do painel; a extensão só precisa do endereço", async () => {
    const painel = await gerar();
    const vigia = await gerarVigia();
    expect(vigia.url).toContain("/api/widget/vigias?t=zw_");
    expect(vigia.script).toBeUndefined();
    expect((await GET(req(painel.url))).status).toBe(200);
  });

  it("gerar de novo não derruba a extensão: os 3 últimos endereços da vigia valem", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const urls: string[] = [];
      for (let i = 0; i < 4; i++) { vi.setSystemTime(1_000 + i); urls.push((await gerarVigia()).url); }
      expect((await listar(req(urls[0]))).status).toBe(401);
      for (const u of urls.slice(1)) expect((await listar(req(u))).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lista só os envios vigiados ativos", async () => {
    docs.m.set("full_agenda_vigias/80517703", { inboundId: "80517703", ativa: true });
    docs.m.set("full_agenda_vigias/90000001", { inboundId: "90000001", ativa: false });
    const { url } = await gerarVigia();
    expect(await (await listar(req(url))).json()).toEqual({ ids: ["80517703"], silenciados: [], limites: {} });
  });

  it("parar o alarme pela extensão: o GET passa a dizer que está silenciado", async () => {
    docs.m.set("full_agenda_vigias/80517703", { inboundId: "80517703", ativa: true, alarme: { toques: 2 } });
    const { url } = await gerarVigia();
    expect((await postar(url, { silenciar: true, inboundId: "80517703" })).status).toBe(200);
    expect(await (await listar(req(url))).json()).toEqual({ ids: ["80517703"], silenciados: ["80517703"], limites: {} });
  });

  it("iPhone viu data: avisa UMA vez; fechou e abriu de novo: avisa de novo", async () => {
    avisosVigia.lista.length = 0;
    docs.m.set("full_agenda_vigias/80517703", { inboundId: "80517703", ativa: true });
    const { url } = await gerarVigia();
    expect((await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA })).status).toBe(200);
    await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA });
    expect(avisosVigia.lista).toEqual(["80517703"]);
    expect(docs.m.get("full_agenda_vigias/80517703")).toMatchObject({ estado: "datas_liberadas", avisadoDatas: "iphone" });
    await postar(url, { inboundId: "80517703", estado: "sem_datas" });
    await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA });
    expect(avisosVigia.lista).toHaveLength(2);
  });

  it("a extensão achou envio sem data aberto no Chrome: passa a vigiar (até 5)", async () => {
    const { url } = await gerarVigia();
    expect((await postar(url, { inboundId: "80517703", estado: "sem_datas", novo: true })).status).toBe(200);
    expect(docs.m.get("full_agenda_vigias/80517703")).toMatchObject({ ativa: true, estado: "sem_datas", origem: "extensao", criadoPor: "dono@a.com" });
    expect(await (await listar(req(url))).json()).toEqual({ ids: ["80517703"], silenciados: [], limites: {} });
    // com data aberta não entra sozinho (a pessoa provavelmente está agendando)
    expect((await postar(url, { inboundId: "80517704", estado: "datas", novo: true })).status).toBe(404);
    for (const n of [1, 2, 3, 4]) docs.m.set(`full_agenda_vigias/9000000${n}`, { inboundId: `9000000${n}`, ativa: true });
    expect((await postar(url, { inboundId: "80517705", estado: "sem_datas", novo: true })).status).toBe(409);
  });

  it("modo despertador: toca de novo a cada ~1 min até parar, silenciar ou acabar os toques", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      avisosVigia.lista.length = 0;
      avisosVigia.toques.length = 0;
      vi.setSystemTime(1_000_000);
      docs.m.set("full_agenda_vigias/80517703", { inboundId: "80517703", ativa: true });
      const { url } = await gerarVigia();
      await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA }); // 1º: o aviso com evento
      await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA }); // cedo demais: não toca
      expect(avisosVigia.toques).toEqual([]);
      vi.setSystemTime(1_060_000);
      await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA });
      vi.setSystemTime(1_120_000);
      await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA });
      vi.setSystemTime(1_180_000);
      await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA }); // MAX_TOQUES (3) já foi
      expect(avisosVigia.lista).toEqual(["80517703"]);
      expect(avisosVigia.toques).toEqual(["80517703#2", "80517703#3"]);

      // fechou e abriu de novo: recomeça; silenciado: para
      await postar(url, { inboundId: "80517703", estado: "sem_datas" });
      vi.setSystemTime(1_300_000);
      await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA });
      const d = docs.m.get("full_agenda_vigias/80517703")!;
      docs.m.set("full_agenda_vigias/80517703", { ...d, alarme: { ...(d.alarme as object), silenciadoEm: 1_300_001 } });
      vi.setSystemTime(1_400_000);
      await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA });
      expect(avisosVigia.lista).toHaveLength(2);
      expect(avisosVigia.toques).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("testar tudo pela extensão: manda o push de teste e diz pra quantos aparelhos", async () => {
    const { url } = await gerarVigia();
    expect(await (await postar(url, { teste: true })).json()).toEqual({ ok: true, enviados: 2 });
    expect((await contar(new Request("https://app.test/api/widget/vigias?t=zw_curto", { method: "POST", body: JSON.stringify({ teste: true }) }))).status).toBe(401);
  });

  it("ainda sem data: só dos envios vigiados de verdade", async () => {
    avisosVigia.pulsos.length = 0;
    docs.m.set("full_agenda_vigias/80517703", { inboundId: "80517703", ativa: true });
    const { url } = await gerarVigia();
    const r = await postar(url, { pulso: true, ids: ["80517703", "12345678", "lixo"] });
    expect(await r.json()).toEqual({ ok: true, enviados: 1 });
    expect(avisosVigia.pulsos).toEqual([["80517703"]]);
    expect(await (await postar(url, { pulso: true, ids: ["12345678"] })).json()).toEqual({ ok: true, enviados: 0 });
    expect(avisosVigia.pulsos).toHaveLength(1);
  });

  it("'data' da extensão antiga (forma liberada sem horário) não toca e manda a extensão parar de bipar", async () => {
    avisosVigia.lista.length = 0;
    avisosVigia.toques.length = 0;
    docs.m.set("full_agenda_vigias/80517703", { inboundId: "80517703", ativa: true, avisadoDatas: "iphone", alarme: { toques: 5 } });
    const { url } = await gerarVigia();
    await postar(url, { inboundId: "80517703", estado: "datas", trecho: "formas liberadas: ftl, ftlp, supplier" });
    expect(avisosVigia.lista).toEqual([]);
    expect(avisosVigia.toques).toEqual([]);
    expect(docs.m.get("full_agenda_vigias/80517703")).toMatchObject({ iphone: { estado: "indefinido" }, avisadoDatas: "" });
    expect(await (await listar(req(url))).json()).toEqual({ ids: ["80517703"], silenciados: ["80517703"], limites: {} });
    // a 1.8 (horário em veículo particular/transportadora/fornecedor) também não toca
    await postar(url, { inboundId: "80517703", estado: "datas", trecho: "com horário: ftl, ftlp, supplier · 2026-11-04" });
    expect(avisosVigia.lista).toEqual([]);
    expect(await (await listar(req(url))).json()).toEqual({ ids: ["80517703"], silenciados: ["80517703"], limites: {} });
    // a 1.9 (coleta em QUALQUER endereço, até um antigo em outra cidade) também não toca
    await postar(url, { inboundId: "80517703", estado: "datas", trecho: "com horário: coleta · 2026-11-05" });
    expect(avisosVigia.lista).toEqual([]);
    // a 2.0, com horário no endereço escolhido, volta a avisar
    await postar(url, { inboundId: "80517703", estado: "datas", trecho: COLETA });
    expect(avisosVigia.lista).toEqual(["80517703"]);
  });

  it("rodada inteira num lote: só grava o que mudou, carimba o 'conferido às' e devolve a próxima lista", async () => {
    avisosVigia.lista.length = 0;
    for (const n of [1, 2, 3]) docs.m.set(`full_agenda_vigias/8000000${n}`, { inboundId: `8000000${n}`, ativa: true, iphone: { estado: "sem_datas", em: 1, trecho: "sem horário na coleta (endereço escolhido)" } });
    docs.m.set("full_agenda_vigias/80000004", { inboundId: "80000004", ativa: true, alarme: { silenciadoEm: 5 } });
    const { url } = await gerarVigia();
    const resp = await postar(url, { lote: [
      { inboundId: "80000001", estado: "sem_datas", trecho: "sem horário na coleta (endereço escolhido)" }, // igual: não grava
      { inboundId: "80000002", estado: "datas", trecho: COLETA }, // abriu: avisa
      { inboundId: "80000003", estado: "datas", trecho: "com horário: coleta · 2026-11-05" }, // versão antiga: não vale
      { inboundId: "99999999", estado: "datas", trecho: COLETA }, // não vigiado: ignora
    ] });
    const j = await resp.json();
    expect(j).toMatchObject({ ok: true, avisos: 1 });
    // a parada no app e a da versão antiga, que o PC deixa de bipar já nesta rodada
    expect([...j.silenciados].sort()).toEqual(["80000003", "80000004"]);
    expect([...j.ids].sort()).toEqual(["80000001", "80000002", "80000003", "80000004"]);
    expect(avisosVigia.lista).toEqual(["80000002"]);
    expect(docs.m.get("full_agenda_vigias/80000001")).toMatchObject({ iphone: { em: 1 } });
    expect(docs.m.get("full_agenda_vigias/80000002")).toMatchObject({ estado: "datas_liberadas", iphone: { estado: "datas" } });
    expect(docs.m.get("full_agenda_vigias/80000003")).toMatchObject({ iphone: { estado: "indefinido" } });
    expect(docs.m.get("full_agenda_vigias/_extensao")).toMatchObject({ envios: 4 });
  });

  describe("dia limite (22/12: abriu 06/01 e ele precisava até 28/12)", () => {
    const comDatas = (...d: string[]) => `com horário: coleta no endereço escolhido · ${d.join(", ")} · {"from":"2026-12-01"}`;
    const ID = "84700001";
    const CHAVE = `full_agenda_vigias/${ID}`;
    const zerar = () => { for (const l of Object.values(avisosVigia)) l.length = 0; };
    const ler = async (url: string, trecho: string, estado = "datas") => (await postar(url, { lote: [{ inboundId: ID, estado, trecho }] })).json();

    it("vaga só depois do limite: não toca no celular, manda o PC calar e guarda o dia que abriu", async () => {
      zerar();
      docs.m.set(CHAVE, { inboundId: ID, ativa: true, limite: "2026-12-28" });
      const { url } = await gerarVigia();
      const j = await ler(url, comDatas("2027-01-06"));
      expect(avisosVigia.lista).toEqual([]);
      expect(j).toMatchObject({ avisos: 0, limites: { [ID]: "2026-12-28" }, silenciados: [ID] });
      expect(docs.m.get(CHAVE)).toMatchObject({ iphone: { estado: "datas_depois", trecho: comDatas("2027-01-06") } });
    });

    it("abriu no próprio dia limite: toca, dizendo só os dias que servem, e o PC não fica calado", async () => {
      zerar();
      docs.m.set(CHAVE, { inboundId: ID, ativa: true, limite: "2026-12-28" });
      const { url } = await gerarVigia();
      await ler(url, comDatas("2027-01-06"));
      const j = await ler(url, comDatas("2026-12-28", "2027-01-06"));
      expect(avisosVigia.lista).toEqual([ID]);
      expect(avisosVigia.datas).toEqual([["2026-12-28"]]);
      expect(j).toMatchObject({ avisos: 1, silenciados: [] });
    });

    it("a vaga boa sumiu e sobrou só a de depois: para de tocar; se voltar, toca de novo", async () => {
      zerar();
      docs.m.set(CHAVE, { inboundId: ID, ativa: true, limite: "2026-12-28" });
      const { url } = await gerarVigia();
      await ler(url, comDatas("2026-12-24", "2027-01-06"));
      await ler(url, comDatas("2027-01-06"), "datas_depois");
      expect(docs.m.get(CHAVE)).toMatchObject({ estado: "sem_datas", avisadoDatas: "", alarme: { toques: 0 } });
      await ler(url, comDatas("2026-12-26", "2027-01-06"));
      expect(avisosVigia.lista).toEqual([ID, ID]);
    });

    it("quem decide é o limite gravado no app, mesmo se a extensão estiver com o antigo", async () => {
      zerar();
      docs.m.set(CHAVE, { inboundId: ID, ativa: true, limite: "" });
      const { url } = await gerarVigia();
      await ler(url, comDatas("2027-01-06"), "datas_depois");
      expect(avisosVigia.lista).toEqual([ID]);
    });

    it("envio que já tem data pra 06/01 entra na vigia quando vem com limite; sem limite, não", async () => {
      zerar();
      docs.m.delete(CHAVE);
      const { url } = await gerarVigia();
      const corpo = { inboundId: ID, estado: "datas_depois", trecho: comDatas("2027-01-06"), novo: true };
      expect((await postar(url, corpo)).status).toBe(404);
      expect((await postar(url, { ...corpo, limite: "28/12" })).status).toBe(400);
      expect((await postar(url, { ...corpo, limite: "2026-12-28" })).status).toBe(200);
      expect(docs.m.get(CHAVE)).toMatchObject({ ativa: true, limite: "2026-12-28", iphone: { estado: "datas_depois" } });
      expect(avisosVigia.lista).toEqual([]);
    });

    it("a extensão muda o limite de um envio vigiado; dia torto é recusado", async () => {
      docs.m.set(CHAVE, { inboundId: ID, ativa: true });
      const { url } = await gerarVigia();
      expect((await postar(url, { definirLimite: true, inboundId: ID, limite: "2026-12-28" })).status).toBe(200);
      expect(docs.m.get(CHAVE)).toMatchObject({ limite: "2026-12-28" });
      expect((await postar(url, { definirLimite: true, inboundId: ID, limite: "2026-02-31" })).status).toBe(400);
      expect(docs.m.get(CHAVE)).toMatchObject({ limite: "2026-12-28" });
    });

    it("o 'ainda sem data' explica: até quando, o que abriu depois e se o limite já passou", async () => {
      zerar();
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-12-23T15:00:00Z"));
        docs.m.set(CHAVE, { inboundId: ID, ativa: true, limite: "2026-12-28", iphone: { estado: "datas_depois", em: 1, trecho: comDatas("2027-01-06") } });
        const { url } = await gerarVigia();
        await postar(url, { pulso: true, ids: [ID] });
        expect(avisosVigia.notas.at(-1)).toEqual({ [ID]: "até 28/12; só abriu 06/01" });
        vi.setSystemTime(new Date("2026-12-29T15:00:00Z"));
        await postar(url, { pulso: true, ids: [ID] });
        expect(avisosVigia.notas.at(-1)).toEqual({ [ID]: "o limite 28/12 já passou, mude no app" });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("recusa código torto, envio não vigiado e estado inventado", async () => {
    expect((await listar(req("https://app.test/api/widget/vigias?t=zw_curto"))).status).toBe(401);
    const { url } = await gerarVigia();
    expect((await postar(url, { inboundId: "123456", estado: "datas" })).status).toBe(404);
    expect((await postar(url, { inboundId: "80517703", estado: "hackeado" })).status).toBe(400);
  });
});
