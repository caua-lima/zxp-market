import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A trava inteira com Firestore e Mercado Livre FALSOS: ela altera a quantidade
 * de anúncio de verdade, então o que se prova é quando ela escreve e, mais
 * importante, quando ela NÃO escreve.
 */
vi.mock("server-only", () => ({}));
type Doc = Record<string, unknown>;
const banco = new Map<string, Doc>();
const refDe = (col: string, id: string) => {
  const k = `${col}/${id}`;
  return {
    id,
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
  getAll: async (...refs: Ref[]) => Promise.all(refs.map((r) => r.get())),
  runTransaction: async <T,>(fn: (tx: { get: (r: Ref) => unknown; set: (r: Ref, d: Doc, o?: { merge?: boolean }) => void }) => Promise<T>) =>
    fn({ get: (r) => r.get(), set: (r, d, o) => { void r.set(d, o); } }),
};
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => db }));
vi.mock("@/lib/ml/getToken", () => ({ getValidMlAccessToken: async () => "tok" }));
vi.mock("@/lib/ml/notificar-venda", () => ({ buildPayload: () => ({}) }));
vi.mock("@/lib/notification-dispatch", () => ({ criarEventoEPublicar: async () => ({}), especDoPush: () => ({}) }));

const ANUNCIO = "MLB5522858977";
let noML = 0;
let loteVazio = false;
const gravou: number[] = [];
vi.mock("@/lib/ml/fetch-ml", () => ({
  fetchML: async (url: string, init: RequestInit = {}) => {
    const corpo = () => ({ id: ANUNCIO, title: "Erva", available_quantity: noML, shipping: { logistic_type: "xd_drop_off" }, variations: [] });
    if (init.method === "PUT") { noML = JSON.parse(String(init.body)).available_quantity; gravou.push(noML); return new Response("{}", { status: 200 }); }
    if (url.includes("/items?ids=")) return new Response("", { status: 410 });
    if (url.includes("/items/bulk?ids=")) return new Response(JSON.stringify([loteVazio ? {} : { body: corpo() }]), { status: 200 });
    return new Response(JSON.stringify(corpo()), { status: 200 });
  },
}));
const { rodarTravaDeDevolucao } = await import("./trava-devolucao");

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
beforeEach(() => { banco.clear(); gravou.length = 0; loteVazio = false; });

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
