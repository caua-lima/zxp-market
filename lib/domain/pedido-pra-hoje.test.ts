import { describe, expect, it } from "vitest";
import {
  conteudoDoAvisoPraHoje,
  decidirAvisoPraHoje,
  dedupeDoPraHoje,
  pagoHojeDepoisDaSeparacao,
  pedidosPraHojeNaTela,
  resumoDosItens,
  validadeDoAvisoPraHoje,
  type PedidoPraHoje,
} from "./pedido-pra-hoje";
import { decidirDestinatario } from "./decisao-destinatario";
import { destinoDoAviso } from "./destino-notificacao";
import { categoriaVisual, rotuloDaAcaoDoAviso } from "./categoria-notificacao";
import { CRITICAL_NOTIFICATION_TYPES, DEFAULT_NOTIFICATION_PREFERENCES, preferenciasParaGravar } from "./notification-preferences";
import { redigirEvento } from "./notificacao-publico";

// Quinta, 10/12/2026, 11:00 em São Paulo (−03:00).
const AGORA = Date.parse("2026-12-10T11:00:00-03:00");

const base: PedidoPraHoje = {
  status: "paid",
  pagoEm: "2026-12-10T10:42:00.000-03:00",
  logistica: "xd_drop_off",
  statusDoEnvio: "ready_to_ship",
  substatusDoEnvio: "ready_to_print",
  prazoDeDespacho: "2026-12-10T15:00:00.000-03:00",
};

describe("decidirAvisoPraHoje", () => {
  it("avisa o pedido de agência pago às 10h42 com despacho hoje", () => {
    const d = decidirAvisoPraHoje(base, AGORA);
    expect(d.avisar).toBe(true);
  });

  it("pedido pago antes das 8h entrou no lote impresso: não avisa", () => {
    expect(decidirAvisoPraHoje({ ...base, pagoEm: "2026-12-10T07:40:00-03:00" }, AGORA)).toEqual({ avisar: false, motivo: "antes_da_separacao" });
  });

  it("8h em ponto já é depois do início da separação", () => {
    expect(decidirAvisoPraHoje({ ...base, pagoEm: "2026-12-10T08:00:00-03:00" }, AGORA).avisar).toBe(true);
  });

  it("despacho amanhã: não avisa", () => {
    expect(decidirAvisoPraHoje({ ...base, prazoDeDespacho: "2026-12-11T15:00:00-03:00" }, AGORA)).toEqual({ avisar: false, motivo: "prazo_nao_e_hoje" });
  });

  it("Full: o ML despacha, não avisa", () => {
    expect(decidirAvisoPraHoje({ ...base, logistica: "fulfillment" }, AGORA)).toEqual({ avisar: false, motivo: "full" });
  });

  it("sem o prazo do ML não chuta: não avisa", () => {
    expect(decidirAvisoPraHoje({ ...base, prazoDeDespacho: null }, AGORA)).toEqual({ avisar: false, motivo: "sem_prazo" });
  });

  it("etiqueta já impressa ou pacote já despachado: não avisa", () => {
    expect(decidirAvisoPraHoje({ ...base, substatusDoEnvio: "printed" }, AGORA)).toEqual({ avisar: false, motivo: "ja_impresso" });
    expect(decidirAvisoPraHoje({ ...base, statusDoEnvio: "shipped" }, AGORA)).toEqual({ avisar: false, motivo: "ja_despachado" });
  });

  it("pedido não pago ou de ontem: não avisa", () => {
    expect(decidirAvisoPraHoje({ ...base, status: "cancelled" }, AGORA)).toEqual({ avisar: false, motivo: "nao_pago" });
    expect(decidirAvisoPraHoje({ ...base, pagoEm: "2026-12-09T16:00:00-03:00" }, AGORA)).toEqual({ avisar: false, motivo: "nao_e_de_hoje" });
  });

  it("o dia é o de São Paulo, não o UTC: 22h de ontem em SP já é hoje em UTC", () => {
    const meiaNoiteUtc = Date.parse("2026-12-10T01:30:00Z"); // 22h30 do dia 9 em SP
    expect(decidirAvisoPraHoje({ ...base, pagoEm: "2026-12-10T00:30:00Z", prazoDeDespacho: "2026-12-10T02:00:00Z" }, meiaNoiteUtc).avisar).toBe(true);
  });
});

describe("filtro barato e texto", () => {
  it("pagoHojeDepoisDaSeparacao", () => {
    expect(pagoHojeDepoisDaSeparacao("2026-12-10T10:42:00-03:00", AGORA)).toBe(true);
    expect(pagoHojeDepoisDaSeparacao("2026-12-10T07:59:00-03:00", AGORA)).toBe(false);
    expect(pagoHojeDepoisDaSeparacao("2026-12-09T10:42:00-03:00", AGORA)).toBe(false);
    expect(pagoHojeDepoisDaSeparacao("lixo", AGORA)).toBe(false);
  });

  it("o texto traz pedido, hora, produto e prazo, e nenhum valor", () => {
    const c = conteudoDoAvisoPraHoje({
      orderId: "2000018192248924",
      pagoEm: Date.parse(base.pagoEm),
      prazo: Date.parse(base.prazoDeDespacho!),
      itens: [{ title: "Trot´s Menta Limão", quantity: 2 }, { title: "Trot´s Tradicional", quantity: 1 }],
    });
    expect(c.title).toBe("Pedido caiu pra hoje · 10:42");
    expect(c.body).toBe("Trot´s Menta Limão ×2 e mais 1 · pedido 2000018192248924. Chegou depois das etiquetas: imprimir e despachar hoje até 15:00.");
    expect(c.body).not.toMatch(/R\$/);
  });

  it("resumoDosItens e dedupe", () => {
    expect(resumoDosItens([])).toBe("");
    expect(resumoDosItens([{ title: "Varal", quantity: 0 }])).toBe("Varal ×1");
    expect(dedupeDoPraHoje("123")).toBe("order_same_day:123");
  });

  it("o push vale até o prazo, com um piso de 15 min", () => {
    expect(validadeDoAvisoPraHoje(AGORA + 4 * 3600_000, AGORA)).toBe(4 * 3600_000);
    expect(validadeDoAvisoPraHoje(AGORA - 1, AGORA)).toBe(15 * 60_000);
  });
});

describe("faixa da tela", () => {
  const item = (id: string, ocorreuEm: number, extra: object = {}) => ({ id, type: "order_same_day", orderId: id, tempo: { ocorreuEm, detectadoEm: ocorreuEm }, ...extra });
  it("só os de hoje, não dispensados, mais novos primeiro", () => {
    const lista = pedidosPraHojeNaTela([
      item("a", Date.parse("2026-12-10T09:10:00-03:00")),
      item("b", Date.parse("2026-12-10T10:30:00-03:00")),
      item("c", Date.parse("2026-12-09T10:30:00-03:00")),
      item("d", Date.parse("2026-12-10T10:50:00-03:00"), { dismissedBy: { "x@y.com": 1 } }),
      { id: "t", type: "task_assigned", orderId: "t", tempo: { ocorreuEm: AGORA } },
    ], "X@y.com", AGORA);
    expect(lista.map((e) => e.id)).toEqual(["b", "a"]);
  });
});

describe("encaixe no sistema de avisos", () => {
  const acesso = (papel: "owner" | "equipe" | "member" | "partner") => ({ papel, permissoesEdicao: [] });
  const decidir = (papel: "owner" | "equipe" | "member" | "partner") => decidirDestinatario({
    type: "order_same_day", isSummary: false, acesso: acesso(papel),
    payload: { type: "order_same_day" },
    leitura: { estado: "ok", prefs: DEFAULT_NOTIFICATION_PREFERENCES },
    adiamentos: 0, agora: AGORA,
  } as unknown as Parameters<typeof decidirDestinatario>[0]);

  it("chega na Colaboradora e no dono; não no Partner", () => {
    expect(decidir("equipe").acao).not.toBe("suprimir");
    expect(decidir("owner").acao).not.toBe("suprimir");
    expect(decidir("member")).toEqual({ acao: "suprimir", motivo: "fora_do_papel" });
  });

  it("destino, categoria, ação e criticidade", () => {
    expect(destinoDoAviso("order_same_day", { orderId: "1" })).toBe("/?tab=etiquetas");
    expect(categoriaVisual("order_same_day")).toBe("alerta");
    expect(rotuloDaAcaoDoAviso("order_same_day", { orderId: "1" })).toBe("Ver pedidos de hoje");
    expect(CRITICAL_NOTIFICATION_TYPES.has("order_same_day")).toBe(true);
  });

  it("o toggle novo ligado não vai pro banco (regra antiga do Firestore)", () => {
    const g = preferenciasParaGravar(DEFAULT_NOTIFICATION_PREFERENCES) as { toggles: Record<string, boolean> };
    expect("order_same_day" in g.toggles).toBe(false);
    const desligado = preferenciasParaGravar({ ...DEFAULT_NOTIFICATION_PREFERENCES, toggles: { ...DEFAULT_NOTIFICATION_PREFERENCES.toggles, order_same_day: false } }) as { toggles: Record<string, boolean> };
    expect(desligado.toggles.order_same_day).toBe(false);
  });

  it("a versão sem financeiro mantém o texto (não tem valor)", () => {
    const r = redigirEvento({ type: "order_same_day", title: "Pedido caiu pra hoje · 10:42", body: "Varal ×1 · pedido 1. Chegou depois das etiquetas." });
    expect(r.title).toBe("Pedido caiu pra hoje · 10:42");
  });
});
