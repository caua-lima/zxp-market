import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { comVendasNovas, type SinalAoVivo, type VendaNova } from "@/lib/domain/ao-vivo-tempo-real";
import type { HostDeTimer, PedidoQueMudou, VisibilidadeAoVivo } from "./dono-ao-vivo";
import { criarBuscaAoVivo, EVENTO_PDV_MUDOU, ligarAoVivo, type CorpoAoVivoCliente, type PushAoVivo } from "./ligar-ao-vivo";

/**
 * A fiação inteira do Ao vivo com fontes falsas: o sinal do Firestore, o push,
 * o PDV, a rede e a rota. Conta assinaturas, buscas e gravações.
 */

const INICIO = Date.parse("2026-12-18T17:00:00.000Z"); // 14:00 em Brasília
const DIA = "2026-12-18";
const HORA = 3600_000;

type Corpo = CorpoAoVivoCliente & {
  n: number;
  porHora: { hoje: number[]; ontem: number[] };
  ultimaVenda: { em: number; valor: number; titulo: string } | null;
};

function montar(opcoes: { latenciaMs?: number; falha?: (n: number) => { tipo: "http"; status: number; retryAfter?: string } | "rede" | null } = {}) {
  // O "ML": pedidos válidos de hoje (o que a rota devolve), com valor.
  const noMl = new Map<string, number>();
  const pdv = { total: 0, vendas: 0 };
  const chamadas: { fresh: boolean; pedido: PedidoQueMudou | null }[] = [];
  let emVoo = 0, maxEmVoo = 0;
  const gravacoes: string[] = []; // qualquer escrita apareceria aqui — não há função de escrita nas fontes
  let assinaturasSinal = 0, assinaturasPush = 0, ouvintesAtivos = 0;
  let cbSinal: ((s: SinalAoVivo | null) => void) | null = null;
  let cbPush: ((e: PushAoVivo) => void) | null = null;
  const ouvintes = new Map<string, Set<(e: Event) => void>>();
  let online = true;

  let dados: Corpo | null = null;
  let pendentes: VendaNova[] = [];
  const telas: number[] = [];
  let revogado = 0;
  const rede: string[] = [];
  const host: HostDeTimer = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

  const corpo = (n: number): Corpo => {
    const ids = [...noMl.keys()];
    const vendas = [...noMl.values()].reduce((a, b) => a + b, 0) + pdv.total;
    return {
      dia: DIA, atualizadoEm: Date.now(), idsHoje: ids, n, ultimaVenda: null,
      hoje: { vendas, pedidos: ids.length + pdv.vendas, unidades: ids.length + pdv.vendas },
      porHora: { hoje: Array(24).fill(0), ontem: Array(24).fill(0) },
    };
  };

  const fiacao = ligarAoVivo<Corpo>({
    fontes: {
      watchSinal: (cb) => { assinaturasSinal += 1; cbSinal = cb; return () => { assinaturasSinal -= 1; cbSinal = null; }; },
      onPush: (cb) => { assinaturasPush += 1; cbPush = cb; return () => { assinaturasPush -= 1; cbPush = null; }; },
      alvo: {
        addEventListener: (t, fn) => { ouvintesAtivos += 1; (ouvintes.get(t) ?? ouvintes.set(t, new Set()).get(t)!).add(fn); },
        removeEventListener: (t, fn) => { ouvintesAtivos -= 1; ouvintes.get(t)?.delete(fn); },
      },
    },
    buscar: (q) => {
      chamadas.push(q);
      emVoo += 1; maxEmVoo = Math.max(maxEmVoo, emVoo);
      const n = chamadas.length;
      // O retrato é do momento em que a rota leu o ML (o começo da busca), não do fim.
      const retrato = corpo(n);
      return new Promise((ok, erro) => setTimeout(() => {
        emVoo -= 1;
        const f = opcoes.falha?.(n);
        if (f === "rede") { erro(new TypeError("Failed to fetch")); return; }
        if (f) { ok(f); return; }
        ok({ tipo: "ok", corpo: retrato });
      }, opcoes.latenciaMs ?? 300));
    },
    agora: () => Date.now(),
    host: () => host,
    online: () => online,
    aoDados: (j) => { dados = j; },
    aoPendentes: (f) => { pendentes = f(pendentes); },
    aoRede: (e) => { rede.push(e); },
    aoRevogado: () => { revogado += 1; dados = null; },
  });

  let seq = 10;
  const sinal = (orderId: string, valida: boolean, valor = 100) => {
    seq += 1;
    cbSinal?.({ seq, orderId, valida, valor, unidades: 1, titulo: "Produto", dateCreated: "2026-12-18T13:59:00.000-03:00", em: Date.now() });
  };
  const push = (type: string, orderId?: string, valor = 100) => {
    cbPush?.({ type, orderId, grossAmount: String(valor), itensJson: JSON.stringify([{ quantity: 1 }]), productName: "Produto", timestamp: "2026-12-18T13:59:00.000-03:00" });
  };
  const disparar = (tipo: string) => { for (const fn of ouvintes.get(tipo) ?? []) fn(new Event(tipo)); };
  /** O número que a barra, o painel e a janela mostram (o mesmo `dados` pros três). */
  const naTela = () => (dados ? comVendasNovas(dados, pendentes).hoje.vendas : null);

  return {
    ...fiacao, chamadas, gravacoes, noMl, pdv, sinal, push, disparar, naTela, rede, telas,
    get maxEmVoo() { return maxEmVoo; },
    get revogado() { return revogado; },
    get assinaturas() { return { sinal: assinaturasSinal, push: assinaturasPush, ouvintes: ouvintesAtivos }; },
    get pendentes() { return pendentes; },
    get online() { return online; },
    set online(v: boolean) { online = v; },
    ver(v: VisibilidadeAoVivo) { fiacao.dono.definirVisibilidade(v); },
    /** A primeira leitura do sinal é só a referência. */
    referencia() { cbSinal?.({ seq, orderId: "0", valida: true, valor: 1, unidades: 1, titulo: "", dateCreated: "2026-12-18T10:00:00.000-03:00", em: 0 }); },
  };
}

const andar = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const VISIVEL: VisibilidadeAoVivo = { origem: true, janela: "fechada", painelAberto: false };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(INICIO); });
afterEach(() => { vi.useRealTimers(); });

/**
 * A barra ANTES desta mudança, nos eventos (components/BarraAoVivo.tsx em
 * e9face7): cada sinal e cada push buscavam; com uma busca no ar, guardava SÓ
 * o último pedido (`deNovo`) e perdia o PDV.
 */
function eventosAntigos(eventos: { em: number; pedido: PedidoQueMudou | null }[], latenciaMs: number): number {
  let livreEm = 0, n = 0;
  let deNovo: PedidoQueMudou | null = null;
  const fila = [...eventos].sort((a, b) => a.em - b.em);
  for (const e of fila) {
    if (e.em < livreEm) { if (e.pedido) deNovo = e.pedido; continue; }
    if (deNovo) { n += 1; deNovo = null; }
    n += 1;
    livreEm = e.em + latenciaMs;
  }
  if (deNovo) n += 1;
  return n;
}

describe("uma assinatura, zero gravações", () => {
  it("liga UMA vez: um sinal, um push, três ouvintes; desligar solta tudo", async () => {
    const t = montar();
    t.ver(VISIVEL);
    t.dono.iniciar();
    expect(t.assinaturas).toEqual({ sinal: 1, push: 1, ouvintes: 3 });
    // Janela abrindo e fechando 20 vezes: nada de assinatura nova.
    for (let i = 0; i < 20; i++) {
      t.ver({ ...VISIVEL, janela: "visivel" });
      t.ver({ ...VISIVEL, janela: "fechada" });
    }
    expect(t.assinaturas).toEqual({ sinal: 1, push: 1, ouvintes: 3 });
    await andar(1000);
    t.desligar();
    t.desligar(); // idempotente
    expect(t.assinaturas).toEqual({ sinal: 0, push: 0, ouvintes: 0 });
    expect(t.gravacoes).toEqual([]);
  });

  it("a rota recebe fresh/pedido/valida do jeito de sempre", async () => {
    const urls: string[] = [];
    const buscar = criarBuscaAoVivo<Corpo>(async (url) => {
      urls.push(url);
      return new Response(JSON.stringify({ dia: DIA, atualizadoEm: 1, idsHoje: [], hoje: { vendas: 0, pedidos: 0, unidades: 0 } }), { status: 200 });
    });
    await buscar({ fresh: false, pedido: null });
    await buscar({ fresh: true, pedido: null });
    await buscar({ fresh: true, pedido: { orderId: "2000012345", valida: false } });
    expect(urls).toEqual(["/api/ml/ao-vivo", "/api/ml/ao-vivo?fresh=1", "/api/ml/ao-vivo?fresh=1&pedido=2000012345&valida=0"]);
  });

  it("resposta HTTP: status e Retry-After repassados; corpo sem o dia vira falha, nunca R$ 0,00", async () => {
    const r429 = await criarBuscaAoVivo<Corpo>(async () => new Response("", { status: 429, headers: { "Retry-After": "60" } }))({ fresh: false, pedido: null });
    expect(r429).toEqual({ tipo: "http", status: 429, retryAfter: "60" });
    const vazio = await criarBuscaAoVivo<Corpo>(async () => new Response("{}", { status: 200 }))({ fresh: false, pedido: null });
    expect(vazio).toEqual({ tipo: "http", status: 502 });
  });
});

describe("eventos de venda", () => {
  it("sinal e push da MESMA venda: soma uma vez na hora, uma busca (antes eram duas)", async () => {
    const t = montar();
    t.ver(VISIVEL);
    t.dono.iniciar();
    t.referencia();
    await andar(1000);
    expect(t.naTela()).toBe(0);
    t.sinal("111", true, 80);
    t.push("sale_new", "111", 80);
    expect(t.naTela()).toBe(80); // otimista, na hora, uma vez
    t.noMl.set("111", 80);
    await andar(2000);
    t.push("sale_new", "111", 80); // push repetido depois de refletido
    await andar(2000);
    expect(t.naTela()).toBe(80);
    expect(t.chamadas.length - 1).toBe(1);
    expect(eventosAntigos([{ em: 0, pedido: { orderId: "111", valida: true } }, { em: 50, pedido: { orderId: "111", valida: true } }], 300)).toBe(2);
  });

  it("sinal repetido (mesmo seq) não conta nem busca", async () => {
    const t = montar();
    t.ver(VISIVEL);
    t.dono.iniciar();
    t.referencia();
    t.referencia();
    await andar(1000);
    expect(t.chamadas.length).toBe(1);
    expect(t.pendentes).toEqual([]);
  });

  it("cancelamento antes da confirmação: sai na hora, e o push atrasado não a traz de volta", async () => {
    const t = montar();
    t.ver(VISIVEL);
    t.dono.iniciar();
    t.referencia();
    await andar(1000);
    t.sinal("222", true, 50);
    expect(t.naTela()).toBe(50);
    t.sinal("222", false);
    expect(t.naTela()).toBe(0);
    t.push("sale_new", "222", 50); // chegou fora de ordem
    expect(t.naTela()).toBe(0);
    await andar(3000);
    expect(t.naTela()).toBe(0);
    expect(t.pendentes).toEqual([]);
  });

  it("devolução pelo push: sai na hora", async () => {
    const t = montar();
    t.noMl.set("333", 70);
    t.ver(VISIVEL);
    t.dono.iniciar();
    t.referencia();
    await andar(1000);
    expect(t.naTela()).toBe(70);
    t.noMl.delete("333");
    t.push("return_created", "333");
    await andar(2000);
    expect(t.naTela()).toBe(0);
  });

  it("PDV: nunca somado no cliente (só pela rota) — sem conta dupla; e não se perde durante uma busca", async () => {
    const t = montar({ latenciaMs: 1500 });
    t.ver(VISIVEL);
    t.dono.iniciar();
    await andar(100); // primeira busca no ar
    t.pdv.total = 40; t.pdv.vendas = 1;
    t.disparar(EVENTO_PDV_MUDOU);
    await andar(5000);
    expect(t.naTela()).toBe(40);
    expect(t.pendentes).toEqual([]);
    expect(t.chamadas.at(-1)).toEqual({ fresh: true, pedido: null });
    // Antes: o PDV durante a busca era perdido (deNovo só guardava pedido).
    expect(eventosAntigos([{ em: 0, pedido: null }, { em: 100, pedido: null }], 1500)).toBe(1);
  });

  it("venda durante uma busca: entra no número na hora e a rodada seguinte confirma", async () => {
    const t = montar({ latenciaMs: 1500 });
    t.ver(VISIVEL);
    t.dono.iniciar();
    t.referencia();
    await andar(100);
    t.sinal("444", true, 30);
    t.noMl.set("444", 30);
    expect(t.naTela()).toBe(null); // ainda sem a primeira resposta
    await andar(5000);
    expect(t.naTela()).toBe(30);
    expect(t.chamadas.length).toBe(2);
    expect(t.maxEmVoo).toBe(1);
  });

  it("os três (barra, painel, janela) mostram o mesmo número: é o mesmo `dados`", async () => {
    const t = montar();
    t.ver({ origem: false, janela: "visivel", painelAberto: false });
    t.dono.iniciar();
    t.referencia();
    await andar(1000);
    t.sinal("555", true, 25);
    const barra = t.naTela(), painel = t.naTela(), janela = t.naTela();
    expect(new Set([barra, painel, janela]).size).toBe(1);
  });
});

describe("rede e sessão", () => {
  it("offline → 'Sem rede' sem martelar; online → UMA conferência", async () => {
    const t = montar({ falha: (n) => (n === 2 ? "rede" : null) });
    t.ver({ ...VISIVEL, painelAberto: true });
    t.dono.iniciar();
    await andar(1000);
    t.online = false;
    t.disparar("offline");
    await andar(40_000);
    expect(t.rede).toContain("sem-rede");
    const parado = t.chamadas.length;
    await andar(10 * 60_000);
    expect(t.chamadas.length).toBe(parado);
    t.online = true;
    t.disparar("online");
    await andar(1000);
    expect(t.chamadas.length).toBe(parado + 1);
  });

  it("sessão expirada (401 de novo depois da espera): apaga os dados e nunca mais busca", async () => {
    const t = montar({ falha: (n) => (n >= 2 ? { tipo: "http", status: 401 } : null) });
    t.ver({ ...VISIVEL, painelAberto: true });
    t.dono.iniciar();
    await andar(1000);
    expect(t.naTela()).toBe(0);
    await andar(HORA);
    expect(t.revogado).toBe(1);
    expect(t.naTela()).toBe(null);
    expect(t.pendentes).toEqual([]);
    expect(t.chamadas.length).toBe(3);
  });

  it("troca de empresa/perfil: desligar a sessão antiga descarta a resposta que chegar depois", async () => {
    const t = montar({ latenciaMs: 2000 });
    t.ver(VISIVEL);
    t.dono.iniciar();
    await andar(100);
    t.desligar(); // a barra remonta com outra chave
    await andar(5000);
    expect(t.naTela()).toBe(null);
  });
});

describe("consumo em uma hora sem vendas (com sinal e push ligados)", () => {
  it("as quatro situações da tabela", async () => {
    const cenarios: [string, VisibilidadeAoVivo, number, number][] = [
      ["sem janela", VISIVEL, 61, 61],
      ["aba + janela", { ...VISIVEL, janela: "visivel" }, 61, 61],
      ["só a janela", { origem: false, janela: "visivel", painelAberto: false }, 29, 31],
      ["nada visível", { origem: false, janela: "oculta", painelAberto: false }, 1, 1],
    ];
    for (const [, v, min, max] of cenarios) {
      vi.setSystemTime(INICIO);
      const t = montar();
      t.ver(v);
      t.dono.iniciar();
      t.referencia();
      await andar(HORA);
      expect(t.chamadas.length).toBeGreaterThanOrEqual(min);
      expect(t.chamadas.length).toBeLessThanOrEqual(max);
      expect(t.maxEmVoo).toBe(1);
      expect(t.gravacoes).toEqual([]);
      t.desligar();
    }
  });
});
