import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * QUANTO CUSTA CADA CHAMADA À ROTA DO AO VIVO — no servidor, com Firestore e
 * ML falsos. Conta consultas, documentos lidos (como o Firestore cobra: uma
 * consulta vazia ainda custa 1) e chamadas ao ML.
 *
 * Os VOLUMES são hipotéticos (não li o banco real): P vendas presenciais no
 * mês, R cancelamentos/devoluções em dois dias. O que o teste prova é a
 * FORMA do custo: com o cache do servidor (45 s) quente, a chamada ainda lê
 * as vendas presenciais do mês inteiro (comBalcao) — por isso cada chamada a
 * menos do cliente economiza P leituras, com ou sem cache.
 */

const P = 30; // vendas presenciais do mês (hipótese)
const R = 4; // cancelamentos/devoluções de ontem e hoje (hipótese)
const PEDIDOS_DO_MES = 400; // pedidos até ontem (hipótese) — só a cada 30 min

const conta = { consultas: 0, docs: 0, ml: 0, porColecao: {} as Record<string, number> };
function ler(colecao: string, n: number) {
  conta.consultas += 1;
  conta.docs += Math.max(n, 1);
  conta.porColecao[colecao] = (conta.porColecao[colecao] ?? 0) + Math.max(n, 1);
}
const docs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `d${i}`, data: () => ({ data: "2026-12-10", total: 0, itens: [], date_created: "2026-12-18T10:00:00.000-03:00", tipo: "cancelamento" }) }));

function consulta(colecao: string, n: number) {
  const q = {
    where: () => q, orderBy: () => q, limit: () => q,
    get: async () => { ler(colecao, n); return { empty: n === 0, docs: docs(n) }; },
  };
  return q;
}

vi.mock("@/lib/firebase/admin", () => ({
  getAdminDb: () => ({
    collection: (nome: string) => {
      const n = nome === "vendas_presenciais" ? P : nome === "ml_returns" ? R : nome === "metasHistorico" ? 1 : 0;
      return { ...consulta(nome, n), doc: () => ({ get: async () => { ler(nome, 1); return { exists: false, data: () => null }; } }) };
    },
  }),
}));
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: async () => "token-de-teste" }));
vi.mock("@/lib/ml/vendedor", () => ({ sellerIdAtual: async () => 1 }));
vi.mock("@/lib/ml/orders", () => ({
  SEM_DOCS: { docs: [] },
  inicioDaBusca: (a: string, b: string) => (a < b ? a : b),
  maiorTexto: (a: string, b: string) => (a > b ? a : b),
  fetchOrdersLive: async () => { conta.ml += 1; return []; },
  loadOrders: async () => { ler("ml_orders", PEDIDOS_DO_MES); return []; },
}));
// As vendas presenciais falsas não precisam virar número: só conta a leitura.
vi.mock("@/lib/domain/ao-vivo-presencial", () => ({ aoVivoComPresencial: (body: unknown) => body }));

const INICIO = Date.parse("2026-12-18T17:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(INICIO);
  conta.consultas = 0; conta.docs = 0; conta.ml = 0; conta.porColecao = {};
  vi.stubGlobal("fetch", async () => { conta.ml += 1; return new Response("[]", { status: 200 }); });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function calculo() {
  return (await import("./ao-vivo-calculo")).calcularAoVivo;
}

describe("custo de uma chamada à rota", () => {
  it("cache do servidor frio: ML (pedidos, visitas, fotos) + cancelamentos + balcão do mês", async () => {
    const calcular = await calculo();
    await calcular({ empresa: "teste" });
    // Primeira do processo: também lê o mês até ontem e a meta (guardados 30 e 10 min).
    expect(conta.porColecao.vendas_presenciais).toBe(P);
    expect(conta.porColecao.ml_returns).toBeGreaterThanOrEqual(R);
    expect(conta.ml).toBeGreaterThanOrEqual(1);
  });

  it("cache quente (< 45 s): nenhuma ida ao ML, mas o balcão do mês é lido de novo (P docs)", async () => {
    const calcular = await calculo();
    await calcular({ empresa: "teste" });
    conta.consultas = 0; conta.docs = 0; conta.ml = 0; conta.porColecao = {};
    vi.setSystemTime(INICIO + 20_000);
    const r = await calcular({ empresa: "teste" });
    expect(r.doCache).toBe(true);
    expect(conta.ml).toBe(0);
    expect(conta.consultas).toBe(1);
    expect(conta.docs).toBe(P);
  });

  it("uma hora, uma aba: leituras do Firestore e idas ao ML por situação (estimativa com P=30, R=4)", async () => {
    const calcular = await calculo();
    // O relógio só anda pra frente: cada situação ocupa a sua hora.
    let inicioDaHora = INICIO + 3600_000;
    const medir = async (intervaloMs: number, chamadas: number) => {
      conta.consultas = 0; conta.docs = 0; conta.ml = 0; conta.porColecao = {};
      inicioDaHora += 2 * 3600_000;
      for (let i = 0; i < chamadas; i++) {
        vi.setSystemTime(inicioDaHora + i * intervaloMs);
        await calcular({ empresa: "teste" });
      }
      return { docs: conta.docs, balcao: conta.porColecao.vendas_presenciais ?? 0, cancelamentos: conta.porColecao.ml_returns ?? 0, ml: conta.ml };
    };
    // A barra (aba visível): ~1 por minuto → cada chamada cai fora dos 45 s do cache.
    const aba = await medir(60_000, 61);
    // Só a janela visível: 1 a cada 120 s.
    const janela = await medir(120_000, 31);
    // MEDIR=1 npx vitest run lib/ml/ao-vivo-calculo.consumo.test.ts → imprime os números da tabela.
    if (process.env.MEDIR) console.log(JSON.stringify({ P, R, PEDIDOS_DO_MES, aba, janela }));
    // A parte que depende das chamadas é proporcional a elas: a janela sozinha custa ~metade da aba.
    expect(aba.balcao).toBe(61 * P);
    expect(janela.balcao).toBe(31 * P);
    expect(janela.ml).toBe(31 * 2); // pedidos + visitas (sem ranking, sem fotos)
    expect(aba.ml).toBe(61 * 2);
    // Os cancelamentos de dois dias: uma consulta por chamada fora do cache (+ as do mês, a cada 30 min).
    expect(aba.cancelamentos - janela.cancelamentos).toBe(30 * R);
    // O resto (mês até ontem, meta) é fixo por hora no servidor: igual nas duas.
    expect(aba.docs - aba.balcao - aba.cancelamentos).toBe(janela.docs - janela.balcao - janela.cancelamentos);
  });
});
