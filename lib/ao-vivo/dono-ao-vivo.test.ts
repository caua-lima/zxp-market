import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CICLO_MS, INTERVALO_BARRA_MS, criarDonoAoVivo, diaBR, lerRetryAfter, modoDeReleitura, msAteMeiaNoiteBR,
  type CorpoMinimo, type HostDeTimer, type PedidoQueMudou, type RespostaAoVivo, type VisibilidadeAoVivo,
} from "./dono-ao-vivo";

/**
 * O consumo do Ao vivo, medido: quantas vezes a rota é chamada em cada
 * situação. Cada chamada à rota pode custar uma busca no ML (fora do cache de
 * 45 s) e SEMPRE custa a leitura das vendas presenciais do mês (comBalcao) —
 * ver lib/ml/ao-vivo-calculo.consumo.test.ts. Aqui conta HTTP, não leitura faturada.
 */

const HORA = 3600_000;
// 18/12/2026 14:00 em Brasília.
const INICIO = Date.parse("2026-12-18T17:00:00.000Z");

type Corpo = CorpoMinimo & { n: number };

function montar(opcoes: { latenciaMs?: number; resposta?: (q: { fresh: boolean; pedido: PedidoQueMudou | null }, n: number) => RespostaAoVivo<Corpo> | "rede" } = {}) {
  const chamadas: { em: number; fresh: boolean; pedido: PedidoQueMudou | null }[] = [];
  let emVoo = 0;
  let maxEmVoo = 0;
  const dados: Corpo[] = [];
  const rede: string[] = [];
  let revogado = 0;
  let online = true;
  // Duas janelas, cada uma com os seus timers (o relógio falso é o mesmo).
  const origem: HostDeTimer = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const janela: HostDeTimer = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  let vis: VisibilidadeAoVivo = { origem: true, janela: "fechada", painelAberto: false };
  let ids: string[] = [];

  const dono = criarDonoAoVivo<Corpo>({
    agora: () => Date.now(),
    host: () => (!vis.origem && vis.janela === "visivel" ? janela : origem),
    online: () => online,
    aoDados: (c) => { dados.push(c); },
    aoRede: (e) => { rede.push(e); },
    aoRevogado: () => { revogado += 1; },
    buscar: (q) => {
      chamadas.push({ em: Date.now(), ...q });
      emVoo += 1;
      maxEmVoo = Math.max(maxEmVoo, emVoo);
      const n = chamadas.length;
      return new Promise((ok, falha) => {
        setTimeout(() => {
          emVoo -= 1;
          const r = opcoes.resposta?.(q, n);
          if (r === "rede") { falha(new TypeError("Failed to fetch")); return; }
          if (r) { ok(r); return; }
          if (q.pedido) ids = q.pedido.valida ? [...new Set([...ids, q.pedido.orderId])] : ids.filter((x) => x !== q.pedido!.orderId);
          ok({ tipo: "ok", corpo: { dia: diaBR(Date.now()), atualizadoEm: Date.now(), idsHoje: [...ids], n } });
        }, opcoes.latenciaMs ?? 300);
      });
    },
  });

  return {
    dono, chamadas, dados, rede,
    get maxEmVoo() { return maxEmVoo; },
    get revogado() { return revogado; },
    get online() { return online; },
    set online(v: boolean) { online = v; },
    /** O "pedido já está no ML" sem ter vindo por sinal (a busca normal o listaria). */
    jaNoMl(id: string) { ids = [...ids, id]; },
    ver(v: Partial<VisibilidadeAoVivo>) { vis = { ...vis, ...v }; dono.definirVisibilidade(vis); },
  };
}

async function andar(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

/**
 * A barra ANTES desta mudança (components/BarraAoVivo.tsx em e9face7), copiada
 * na lógica: setInterval de 30 s; relê se o painel está aberto ou se passaram
 * 55 s; nada com a aba escondida; ao voltar, relê se passou mais de 27,5 s.
 */
function politicaAntiga(vis: { origem: boolean; painelAberto: boolean }, duracaoMs: number): number {
  let ultima = 0;
  let n = 0;
  const buscar = (t: number) => { n += 1; ultima = t; };
  buscar(0);
  for (let t = CICLO_MS; t <= duracaoMs; t += CICLO_MS) {
    if (!vis.origem) continue;
    if (vis.painelAberto || t - ultima >= INTERVALO_BARRA_MS) buscar(t);
  }
  return n;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(INICIO);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a política periódica (uma hora sem vendas)", () => {
  it("sem janela destacada, aba visível: igual à de antes (1 inicial + 60)", async () => {
    const t = montar();
    t.ver({});
    t.dono.iniciar();
    await andar(HORA);
    expect(politicaAntiga({ origem: true, painelAberto: false }, HORA)).toBe(61);
    expect(t.chamadas.length).toBe(61);
    expect(t.maxEmVoo).toBe(1);
  });

  it("painel completo aberto: igual à de antes (a cada 30 s)", async () => {
    const t = montar();
    t.ver({ painelAberto: true });
    t.dono.iniciar();
    await andar(HORA);
    expect(t.chamadas.length).toBe(politicaAntiga({ origem: true, painelAberto: true }, HORA));
  });

  it("aba visível com a janela aberta: a janela não acelera nada", async () => {
    const t = montar();
    t.ver({ janela: "visivel" });
    t.dono.iniciar();
    await andar(HORA);
    expect(t.chamadas.length).toBe(61);
  });

  it("só a janela visível (aba do ZXP escondida): 1 conferência a cada 120 s, ≤ 30 por hora", async () => {
    const t = montar();
    t.ver({ origem: false, janela: "visivel" });
    t.dono.iniciar();
    await andar(HORA);
    const periodicas = t.chamadas.length - 1;
    expect(periodicas).toBeLessThanOrEqual(30);
    expect(periodicas).toBeGreaterThanOrEqual(29);
    const intervalos = t.chamadas.slice(1).map((c, i) => c.em - t.chamadas[i].em);
    expect(Math.min(...intervalos)).toBeGreaterThanOrEqual(120_000);
  });

  it("tudo escondido (ou janela fechada com a aba escondida): nenhuma releitura", async () => {
    for (const janela of ["fechada", "oculta"] as const) {
      const t = montar();
      t.ver({ origem: false, janela });
      t.dono.iniciar();
      await andar(HORA);
      expect(t.chamadas.length).toBe(1); // só a carga inicial
    }
  });

  it("20 aberturas e fechamentos da janela com dados válidos: zero chamadas a mais", async () => {
    const t = montar();
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    const antes = t.chamadas.length;
    for (let i = 0; i < 20; i++) {
      t.ver({ janela: "visivel" });
      await andar(200);
      t.ver({ janela: "oculta" });
      t.ver({ janela: "fechada" });
      await andar(200);
    }
    expect(t.chamadas.length).toBe(antes);
  });

  it("aba congelada por 10 min: na volta, UMA busca — nada de rajada", async () => {
    const t = montar();
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    t.ver({ origem: false });
    await andar(10 * 60_000);
    const antes = t.chamadas.length;
    t.ver({ origem: true });
    await andar(1000);
    expect(t.chamadas.length).toBe(antes + 1);
  });

  it("alternar entre aba e janela não soma intervalos nem duplica timer", async () => {
    const t = montar();
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    // A pessoa troca de app de minuto em minuto por uma hora.
    for (let i = 0; i < 30; i++) {
      t.ver({ origem: false, janela: "visivel" });
      await andar(60_000);
      t.ver({ origem: true });
      await andar(60_000);
    }
    // Teto: a política da aba (≈1/min) — nunca as duas somadas.
    expect(t.chamadas.length).toBeLessThanOrEqual(62);
    expect(t.maxEmVoo).toBe(1);
  });
});

describe("eventos", () => {
  it("sinal e push do MESMO pedido: uma busca só", async () => {
    const t = montar();
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    t.dono.evento({ orderId: "111", valida: true }); // sinal do Firestore
    t.dono.evento({ orderId: "111", valida: true }); // push
    await andar(2000);
    t.dono.evento({ orderId: "111", valida: true }); // push atrasado, já refletido
    await andar(2000);
    expect(t.chamadas.length).toBe(2);
    expect(t.chamadas[1]).toMatchObject({ fresh: true, pedido: { orderId: "111", valida: true } });
  });

  it("venda nova durante uma consulta: não se perde, sai na rodada seguinte", async () => {
    const t = montar({ latenciaMs: 2000 });
    t.ver({});
    t.dono.iniciar();
    await andar(100); // primeira em voo
    t.dono.evento({ orderId: "222", valida: true });
    await andar(2500);
    expect(t.chamadas.length).toBe(2);
    expect(t.chamadas[1].pedido?.orderId).toBe("222");
    expect(t.maxEmVoo).toBe(1);
  });

  it("PDV (sem id) durante uma consulta: não se perde mais", async () => {
    const t = montar({ latenciaMs: 2000 });
    t.ver({});
    t.dono.iniciar();
    await andar(100);
    t.dono.evento(null);
    await andar(5000);
    expect(t.chamadas.length).toBe(2);
    expect(t.chamadas[1]).toMatchObject({ fresh: true, pedido: null });
  });

  it("venda e cancelamento juntos, antes de qualquer busca: se anulam, nada a buscar", async () => {
    const t = montar();
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    t.dono.evento({ orderId: "333", valida: true });
    t.dono.evento({ orderId: "333", valida: false });
    await andar(2000);
    expect(t.chamadas.length).toBe(1);
    expect(t.dono.estado().fila).toBe(0);
  });

  it("cancelamento chega com a venda já em consulta: a rodada seguinte leva a cancelada", async () => {
    const t = montar({ latenciaMs: 1500 });
    t.ver({});
    t.dono.iniciar();
    await andar(2000);
    t.dono.evento({ orderId: "334", valida: true });
    await andar(600); // a busca da venda saiu
    t.dono.evento({ orderId: "334", valida: false });
    await andar(5000);
    expect(t.chamadas.map((c) => c.pedido)).toEqual([null, { orderId: "334", valida: true }, { orderId: "334", valida: false }]);
    expect(t.dados.at(-1)!.idsHoje).not.toContain("334");
  });

  it("rajada de 15 vendas: buscas limitadas e todas refletidas no fim", async () => {
    const t = montar({ latenciaMs: 800 });
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    const antes = t.chamadas.length;
    for (let i = 0; i < 15; i++) {
      t.jaNoMl(`9${i}`); // a busca do ML já lista (como acontece segundos depois)
      t.dono.evento({ orderId: `9${i}`, valida: true });
      await andar(100);
    }
    await andar(10_000);
    expect(t.chamadas.length - antes).toBeLessThanOrEqual(1 + 3 + 3);
    expect(t.dados.at(-1)!.idsHoje).toHaveLength(15);
    expect(t.dono.estado().fila).toBe(0);
    expect(t.maxEmVoo).toBe(1);
  });

  it("com tudo escondido o evento espera, e na volta é UMA conferência", async () => {
    const t = montar();
    t.ver({ origem: false });
    t.dono.iniciar();
    await andar(1000);
    t.dono.evento({ orderId: "444", valida: true });
    t.dono.evento(null);
    await andar(5 * 60_000);
    expect(t.chamadas.length).toBe(1);
    t.ver({ origem: true });
    await andar(2000);
    expect(t.chamadas.length).toBe(2);
    expect(t.chamadas[1]).toMatchObject({ fresh: true, pedido: { orderId: "444" } });
  });

  it("só a janela visível: a venda ainda chega pelo sinal na hora", async () => {
    const t = montar();
    t.ver({ origem: false, janela: "visivel" });
    t.dono.iniciar();
    await andar(1000);
    t.dono.evento({ orderId: "555", valida: true });
    await andar(1500);
    expect(t.chamadas.length).toBe(2);
  });
});

describe("falhas", () => {
  it("429 com Retry-After: respeita a espera", async () => {
    const t = montar({ resposta: (_q, n) => (n === 2 ? { tipo: "http", status: 429, retryAfter: "90" } : undefined as never) });
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    t.dono.evento({ orderId: "666", valida: true });
    await andar(1000);
    expect(t.chamadas.length).toBe(2);
    await andar(80_000);
    expect(t.chamadas.length).toBe(2);
    await andar(15_000);
    expect(t.chamadas.length).toBe(3);
    expect(t.chamadas[2].pedido?.orderId).toBe("666"); // a mudança não se perdeu
  });

  it("5xx seguidos: espera progressiva com teto, sem martelar", async () => {
    const t = montar({ resposta: (_q, n) => (n >= 2 ? { tipo: "http", status: 503 } : undefined as never) });
    t.ver({});
    t.dono.iniciar();
    await andar(HORA);
    // Sem espera seriam 60; com ela, bem menos.
    expect(t.chamadas.length).toBeLessThan(25);
    expect(t.rede.at(-1)).toBe("falhando");
  });

  it("sem rede: para de tentar; volta a rede, UMA conferência", async () => {
    const t = montar({ resposta: (_q, n) => (n === 2 ? "rede" : undefined as never) });
    t.ver({});
    t.dono.iniciar();
    await andar(1000);
    t.online = false;
    await andar(60_000);
    expect(t.rede.at(-1)).toBe("sem-rede");
    const parado = t.chamadas.length;
    await andar(10 * 60_000);
    expect(t.chamadas.length).toBe(parado);
    t.online = true;
    t.dono.voltouRede();
    await andar(1000);
    expect(t.chamadas.length).toBe(parado + 1);
    expect(t.rede.at(-1)).toBe("ok");
  });

  it("403: avisa a revogação e nunca mais busca", async () => {
    const t = montar({ resposta: (_q, n) => (n === 2 ? { tipo: "http", status: 403 } : undefined as never) });
    t.ver({});
    t.dono.iniciar();
    await andar(HORA);
    expect(t.revogado).toBe(1);
    expect(t.chamadas.length).toBe(2);
  });

  it("401 sozinho (token renovando): espera, tenta de novo e segue; 401 duas vezes: revoga", async () => {
    const uma = montar({ resposta: (_q, n) => (n === 2 ? { tipo: "http", status: 401 } : undefined as never) });
    uma.ver({ painelAberto: true });
    uma.dono.iniciar();
    await andar(10 * 60_000);
    expect(uma.revogado).toBe(0);
    expect(uma.dados.length).toBeGreaterThan(2);

    const duas = montar({ resposta: (_q, n) => (n >= 2 ? { tipo: "http", status: 401 } : undefined as never) });
    duas.ver({ painelAberto: true });
    duas.dono.iniciar();
    await andar(HORA);
    expect(duas.revogado).toBe(1);
    expect(duas.chamadas.length).toBe(3);
  });

  it("resposta mais velha que a que já temos (outra instância, cache antigo): ignorada", async () => {
    const t = montar({
      resposta: (_q, n) => (n === 2
        ? { tipo: "ok", corpo: { dia: diaBR(Date.now()), atualizadoEm: INICIO - 60_000, idsHoje: [], n } }
        : undefined as never),
    });
    t.ver({ painelAberto: true });
    t.dono.iniciar();
    await andar(35_000);
    expect(t.chamadas.length).toBe(2);
    expect(t.dados).toHaveLength(1);
    expect(t.dados[0].n).toBe(1);
  });

  it("parar: resposta que chega depois é descartada", async () => {
    const t = montar({ latenciaMs: 5000 });
    t.ver({});
    t.dono.iniciar();
    await andar(100);
    t.dono.parar();
    await andar(HORA);
    expect(t.dados).toHaveLength(0);
    expect(t.chamadas.length).toBe(1);
  });
});

describe("virada do dia", () => {
  it("só a janela visível: confere logo depois da meia-noite de Brasília", async () => {
    vi.setSystemTime(Date.parse("2026-12-19T02:59:00.000Z")); // 23:59 em Brasília
    const t = montar();
    t.ver({ origem: false, janela: "visivel" });
    t.dono.iniciar();
    await andar(1000);
    expect(t.dados[0].dia).toBe("2026-12-18");
    await andar(70_000);
    expect(t.dados.at(-1)!.dia).toBe("2026-12-19");
  });

  it("ajudantes do fuso", () => {
    expect(diaBR(Date.parse("2026-12-19T02:59:00.000Z"))).toBe("2026-12-18");
    expect(msAteMeiaNoiteBR(Date.parse("2026-12-19T02:59:00.000Z"))).toBe(60_000);
    expect(lerRetryAfter("30", 0)).toBe(30_000);
    expect(lerRetryAfter("Fri, 18 Dec 2026 17:01:00 GMT", INICIO)).toBe(60_000);
    expect(lerRetryAfter("", 0)).toBeNull();
    expect(modoDeReleitura({ origem: true, janela: "visivel" })).toBe("origem");
    expect(modoDeReleitura({ origem: false, janela: "visivel" })).toBe("so-janela");
    expect(modoDeReleitura({ origem: false, janela: "oculta" })).toBe("nenhuma");
  });
});
