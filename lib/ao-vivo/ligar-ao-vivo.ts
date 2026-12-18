import {
  CANCELADO_VALE_MS, pendentesComMudanca, vendasAindaPendentes, type SinalAoVivo, type VendaNova,
} from "@/lib/domain/ao-vivo-tempo-real";
import { criarDonoAoVivo, type DonoAoVivo, type EstadoDaRede, type OpcoesDoDono, type RespostaAoVivo } from "./dono-ao-vivo";

/**
 * A FIAÇÃO do Ao vivo numa aba: o sinal do Firestore, o push com o app aberto,
 * o PDV e a rede, todos entrando no MESMO dono (dono-ao-vivo.ts). Sem React:
 * a barra liga uma vez e desliga ao sair; o teste liga com fontes falsas e
 * conta assinaturas, buscas e gravações (nenhuma — só lê).
 */

/** O que a barra precisa do corpo da rota (o resto vai direto pra tela). */
export type CorpoAoVivoCliente = {
  dia: string;
  atualizadoEm: number;
  idsHoje: string[];
  hoje: { vendas: number; pedidos: number; unidades: number };
};

/** O push com o app aberto (lib/firebase/push.ts → ForegroundPushEvent), só os campos usados. */
export type PushAoVivo = {
  type: string;
  orderId?: string;
  grossAmount?: string;
  itensJson?: string;
  productName?: string;
  timestamp: string;
};

type Ouvinte = (e: Event) => void;
export type AlvoDeEventos = {
  addEventListener: (tipo: string, fn: Ouvinte) => void;
  removeEventListener: (tipo: string, fn: Ouvinte) => void;
};

export type FontesAoVivo = {
  watchSinal: (cb: (s: SinalAoVivo | null) => void, erro?: (e: unknown) => void) => () => void;
  onPush: (cb: (evt: PushAoVivo) => void) => () => void;
  /** `window`: PDV (`zxp:pdv-mudou`), `online`, `offline`. */
  alvo: AlvoDeEventos;
};

/** O PDV avisa que registrou ou cancelou uma venda presencial. */
export const EVENTO_PDV_MUDOU = "zxp:pdv-mudou";

/**
 * A busca HTTP: monta a URL (fresh, pedido, valida) e traduz a resposta.
 * Corpo sem `hoje` conta como falha do servidor — nunca vira "R$ 0,00".
 */
export function criarBuscaAoVivo<T extends { hoje?: unknown }>(
  fetcher: (url: string, init: RequestInit) => Promise<Response>,
): OpcoesDoDono<T & CorpoAoVivoCliente>["buscar"] {
  return async ({ fresh, pedido }) => {
    const q = new URLSearchParams();
    if (fresh) q.set("fresh", "1");
    if (pedido) { q.set("pedido", pedido.orderId); q.set("valida", pedido.valida ? "1" : "0"); }
    const r = await fetcher(`/api/ml/ao-vivo${q.toString() ? `?${q}` : ""}`, { cache: "no-store" });
    if (!r.ok) return { tipo: "http", status: r.status, retryAfter: r.headers.get("retry-after") };
    const j = (await r.json()) as T & CorpoAoVivoCliente;
    if (!j || !j.hoje) return { tipo: "http", status: 502 } satisfies RespostaAoVivo<never>;
    return { tipo: "ok", corpo: j };
  };
}

export type OpcoesDaFiacao<T extends CorpoAoVivoCliente> = Omit<OpcoesDoDono<T>, "aoDados" | "aoRede" | "aoRevogado"> & {
  fontes: FontesAoVivo;
  aoDados: (corpo: T) => void;
  /** Atualiza as vendas pendentes (função pura: pode rodar duas vezes no Strict Mode). */
  aoPendentes: (f: (p: VendaNova[]) => VendaNova[]) => void;
  aoRede: (e: EstadoDaRede) => void;
  aoRevogado: () => void;
};

export function ligarAoVivo<T extends CorpoAoVivoCliente>(o: OpcoesDaFiacao<T>): { dono: DonoAoVivo; desligar: () => void } {
  const { fontes } = o;
  /** Pedidos cancelados há pouco: o push atrasado da venda não os traz de volta. */
  let cancelados = new Map<string, number>();

  const dono = criarDonoAoVivo<T>({
    buscar: o.buscar,
    agora: o.agora,
    host: o.host,
    online: o.online,
    aoDados: (j) => {
      o.aoDados(j);
      const agora = o.agora();
      o.aoPendentes((p) => vendasAindaPendentes(p, j, agora));
    },
    aoRede: o.aoRede,
    aoRevogado: () => {
      cancelados = new Map();
      o.aoPendentes(() => []);
      o.aoRevogado();
    },
  });

  /** Um pedido mudou: ajusta as pendentes, sem efeito colateral dentro do `setState`. */
  const mudou = (m: { orderId: string; valida: boolean; venda?: VendaNova | null; fonte: "sinal" | "push" }) => {
    const agora = o.agora();
    const marcas = cancelados;
    cancelados = pendentesComMudanca([], marcas, m, agora).cancelados;
    o.aoPendentes((p) => pendentesComMudanca(p, marcas, m, agora).pendentes);
  };
  const canceladoHaPouco = (id: string) => {
    const em = cancelados.get(id);
    return em !== undefined && o.agora() - em < CANCELADO_VALE_MS;
  };

  // Venda no balcão: o número dela entra na próxima leitura (fora do cache). Sem id; nunca somada aqui.
  const aoVenderNoBalcao: Ouvinte = () => dono.evento(null);
  const aoVoltarRede: Ouvinte = () => dono.voltouRede();
  const aoCairRede: Ouvinte = () => o.aoRede("sem-rede");
  fontes.alvo.addEventListener(EVENTO_PDV_MUDOU, aoVenderNoBalcao);
  fontes.alvo.addEventListener("online", aoVoltarRede);
  fontes.alvo.addEventListener("offline", aoCairRede);

  // O sinal em tempo real. A primeira leitura é só a referência (é o sinal da
  // ÚLTIMA venda, que a rota já conta); daí em diante, cada `seq` novo é uma mudança.
  let seqVisto: number | null = null;
  const pararSinal = fontes.watchSinal((sinal) => {
    if (!sinal) { seqVisto = seqVisto ?? 0; return; }
    if (seqVisto === null) { seqVisto = sinal.seq; return; }
    if (sinal.seq === seqVisto) return;
    seqVisto = sinal.seq;
    const venda: VendaNova | null = sinal.valida
      ? { orderId: sinal.orderId, valor: sinal.valor, unidades: sinal.unidades, titulo: sinal.titulo, dateCreated: sinal.dateCreated, recebidaEm: o.agora() }
      : null;
    mudou({ orderId: sinal.orderId, valida: sinal.valida, venda, fonte: "sinal" });
    dono.evento({ orderId: sinal.orderId, valida: sinal.valida });
  }, () => { /* sem o sinal (regras ainda não publicadas, sem rede): segue relendo sozinha */ });

  // O aviso de venda com o app aberto: mesma soma na hora, pra quem não tem o sinal.
  // O mesmo pedido pelo sinal e pelo push conta uma vez (pendentes por id; o dono não busca de novo).
  const pararPush = fontes.onPush((evt) => {
    if (evt.type.startsWith("return_") || evt.type === "sale_cancelled") {
      if (evt.orderId) { mudou({ orderId: evt.orderId, valida: false, fonte: "push" }); dono.evento({ orderId: evt.orderId, valida: false }); }
      else dono.evento(null);
      return;
    }
    if (!evt.type.startsWith("sale_")) return;
    // Push atrasado de uma venda que já foi cancelada: não volta.
    if (evt.orderId && canceladoHaPouco(evt.orderId)) return;
    const valor = Number(evt.grossAmount);
    if (evt.orderId && Number.isFinite(valor) && valor > 0) {
      let unidades = 1;
      try {
        const itens = JSON.parse(evt.itensJson ?? "[]") as { quantity?: number }[];
        if (Array.isArray(itens) && itens.length) unidades = itens.reduce((t, it) => t + (Number(it.quantity) || 0), 0) || 1;
      } catch { /* fica 1 */ }
      mudou({
        orderId: evt.orderId, valida: true, fonte: "push",
        venda: { orderId: evt.orderId, valor, unidades, titulo: evt.productName ?? "", dateCreated: evt.timestamp, recebidaEm: o.agora() },
      });
    }
    dono.evento(evt.orderId ? { orderId: evt.orderId, valida: true } : null);
  });

  let ligado = true;
  return {
    dono,
    desligar: () => {
      if (!ligado) return;
      ligado = false;
      dono.parar();
      fontes.alvo.removeEventListener(EVENTO_PDV_MUDOU, aoVenderNoBalcao);
      fontes.alvo.removeEventListener("online", aoVoltarRede);
      fontes.alvo.removeEventListener("offline", aoCairRede);
      pararSinal();
      pararPush();
    },
  };
}
