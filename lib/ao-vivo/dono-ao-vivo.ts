/**
 * O DONO DOS DADOS DO AO VIVO — um por aba do ZXP.
 *
 * A barra, o painel completo e a janela destacada mostram o MESMO número, e só
 * este objeto pergunta à rota (`/api/ml/ao-vivo`). Ele decide QUANDO perguntar;
 * a barra decide o que fazer com a resposta (somar vendas pendentes, pulsar,
 * avisar o leitor de tela).
 *
 * Sem React e sem DOM: relógio, timers e a busca entram por parâmetro, pra que o
 * consumo possa ser medido em teste (lib/ao-vivo/dono-ao-vivo.test.ts).
 *
 * ─── QUANDO RELÊ SEM NENHUM EVENTO ──────────────────────────────────────
 *
 *  · aba do ZXP visível (com ou sem janela destacada): a política de sempre —
 *    confere a cada 30 s e relê se passou 55 s da última resposta (ou a cada
 *    30 s com o painel completo aberto). A janela aberta NÃO acelera nada;
 *  · só a janela destacada visível (a aba do ZXP escondida): uma conferência a
 *    cada 120 s — no máximo 30 por hora. É a rede de segurança pra um sinal
 *    perdido; as vendas continuam chegando pelo sinal;
 *  · nada visível: nenhuma releitura.
 *
 * Um timer só, nunca dois. Conta tempo decorrido: ciclo perdido (aba
 * congelada, computador dormindo) não vira rajada de buscas na volta.
 *
 * ─── EVENTOS (sinal do Firestore, push, PDV) ────────────────────────────
 *
 *  · sinais próximos viram UMA busca (janela de AGRUPAR_MS);
 *  · o mesmo pedido pelo sinal e pelo push conta uma vez; pedido que a última
 *    resposta já reflete não pede busca;
 *  · mudança que chega durante uma busca não se perde: entra na fila (antes
 *    guardava só o último pedido e perdia o PDV, que não tem id);
 *  · rodadas extras pra esvaziar a fila são limitadas (MAX_RODADAS); passou
 *    disso, a releitura periódica e a validade das pendências convergem;
 *  · com nada visível, os eventos esperam: na volta, UMA conferência.
 *
 * ─── FALHAS ─────────────────────────────────────────────────────────────
 *
 *  · 429/5xx: espera progressiva (ou o Retry-After), com teto;
 *  · sem rede: para de tentar até o navegador avisar que voltou;
 *  · 403, ou 401 duas vezes seguidas: a sessão não vale mais — para tudo e
 *    manda apagar os dados. Um 401 sozinho (o token renovando bem na hora)
 *    espera e tenta de novo.
 */

export type PedidoQueMudou = { orderId: string; valida: boolean };

export type RespostaAoVivo<T> =
  | { tipo: "ok"; corpo: T }
  | { tipo: "http"; status: number; retryAfter?: string | null };

export type JanelaDestacada = "fechada" | "visivel" | "oculta";

export type VisibilidadeAoVivo = {
  /** A aba do ZXP está na tela (document.visibilityState). */
  origem: boolean;
  /** A janela destacada: fechada, aberta e visível, ou aberta mas escondida. */
  janela: JanelaDestacada;
  /** O painel completo (modal) está aberto. */
  painelAberto: boolean;
};

export type EstadoDaRede = "ok" | "sem-rede" | "falhando";

/** O que este objeto precisa saber do corpo da rota. */
export type CorpoMinimo = { dia: string; atualizadoEm: number; idsHoje?: string[] };

/** Timers de UMA janela (a do ZXP ou a destacada). */
export type HostDeTimer = {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
};

export type OpcoesDoDono<T extends CorpoMinimo> = {
  buscar: (q: { fresh: boolean; pedido: PedidoQueMudou | null }) => Promise<RespostaAoVivo<T>>;
  agora: () => number;
  /** Os timers da janela que está na tela — a aba escondida tem timers estrangulados. */
  host: () => HostDeTimer;
  online: () => boolean;
  aoDados: (corpo: T) => void;
  aoRede?: (e: EstadoDaRede) => void;
  aoRevogado?: () => void;
};

export const CICLO_MS = 30_000;
export const INTERVALO_BARRA_MS = 55_000;
export const INTERVALO_SO_JANELA_MS = 120_000;
export const AGRUPAR_MS = 400;
export const MAX_RODADAS = 3;
export const ESPERA_BASE_MS = 15_000;
export const ESPERA_TETO_MS = 5 * 60_000;

const FUSO_MS = 3 * 3600 * 1000;

/** AAAA-MM-DD em Brasília. */
export function diaBR(ms: number): string {
  return new Date(ms - FUSO_MS).toISOString().slice(0, 10);
}

/** Milissegundos até a próxima meia-noite de Brasília. */
export function msAteMeiaNoiteBR(ms: number): number {
  const local = ms - FUSO_MS;
  const dia = 24 * 3600 * 1000;
  return dia - (((local % dia) + dia) % dia);
}

/** "120" ou uma data HTTP → milissegundos de espera. null = não veio ou não deu pra ler. */
export function lerRetryAfter(valor: string | null | undefined, agoraMs: number): number | null {
  const v = String(valor ?? "").trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.max(t - agoraMs, 0) : null;
}

export type ModoDeReleitura = "origem" | "so-janela" | "nenhuma";

/** A tabela da política periódica. */
export function modoDeReleitura(v: Pick<VisibilidadeAoVivo, "origem" | "janela">): ModoDeReleitura {
  if (v.origem) return "origem";
  if (v.janela === "visivel") return "so-janela";
  return "nenhuma";
}

const algoVisivel = (v: VisibilidadeAoVivo) => modoDeReleitura(v) !== "nenhuma";

export type DonoAoVivo = {
  iniciar: () => void;
  parar: () => void;
  definirVisibilidade: (v: VisibilidadeAoVivo) => void;
  /** Um pedido mudou (sinal ou push), ou `null`: mudou algo sem id (PDV, devolução sem pedido). */
  evento: (pedido: PedidoQueMudou | null) => void;
  voltouRede: () => void;
  /** Pra teste e diagnóstico. */
  estado: () => { emVoo: boolean; fila: number; modo: ModoDeReleitura; bloqueadoAte: number; semRede: boolean; revogado: boolean };
};

export function criarDonoAoVivo<T extends CorpoMinimo>(o: OpcoesDoDono<T>): DonoAoVivo {
  let vis: VisibilidadeAoVivo = { origem: true, janela: "fechada", painelAberto: false };
  let parado = false;
  let revogado = false;
  let geracao = 0;

  let emVoo = false;
  /** Instante da última resposta boa (relógio do navegador, não `atualizadoEm`). */
  let ultima = 0;
  let corpo: T | null = null;

  /** Pedidos que mudaram e ainda não estão refletidos (o último `valida` vence). */
  const fila = new Map<string, boolean>();
  /** Mudança sem id (PDV) esperando uma busca `fresh`. */
  let semId = false;
  /** Chegou evento com nada visível: confere ao voltar. */
  let adiado = false;
  let rodadas = 0;

  let falhas = 0;
  let negados = 0;
  let bloqueadoAte = 0;
  let semRede = false;

  type Timer = { h: unknown; host: HostDeTimer; tipo: "ciclo" | "agrupar" | "espera" };
  let timer: Timer | null = null;
  let agrupar: Timer | null = null;

  const limpar = (t: Timer | null) => {
    if (!t) return;
    try { t.host.clearTimeout(t.h); } catch { /* janela já fechada: o timer morreu com ela */ }
  };
  const marcar = (fn: () => void, ms: number, tipo: Timer["tipo"]): Timer => {
    const host = o.host();
    return { h: host.setTimeout(fn, Math.max(ms, 0)), host, tipo };
  };

  const reflete = (c: T, id: string, valida: boolean) => (c.idsHoje ?? []).includes(id) === valida;
  const temPendencia = () => fila.size > 0 || semId;

  function podeBuscarAgora(): boolean {
    if (parado || revogado || emVoo) return false;
    if (semRede && !o.online()) return false;
    return o.agora() >= bloqueadoAte;
  }

  /** Busca agora, se pode. Com pendência, leva o pedido mais recente da fila e `fresh`. */
  function disparar(): void {
    if (!podeBuscarAgora()) { reagendar(); return; }
    const ids = [...fila.keys()];
    const id = ids[ids.length - 1];
    const pedido = id !== undefined ? { orderId: id, valida: fila.get(id)! } : null;
    const fresh = pedido !== null || semId;
    semId = false;
    void executar({ fresh, pedido });
  }

  async function executar(q: { fresh: boolean; pedido: PedidoQueMudou | null }): Promise<void> {
    emVoo = true;
    const minha = geracao;
    let r: RespostaAoVivo<T> | "rede";
    try {
      r = await o.buscar(q);
    } catch {
      r = "rede";
    }
    if (minha !== geracao || parado) return; // resposta de uma sessão que já acabou
    emVoo = false;
    const agora = o.agora();

    if (r !== "rede" && r.tipo === "ok") {
      falhas = 0;
      negados = 0;
      bloqueadoAte = 0;
      semRede = false;
      ultima = agora;
      o.aoRede?.("ok");
      const c = r.corpo;
      // Resposta mais velha que a que já temos (outra instância com cache antigo): não volta no tempo.
      const velha = corpo && c.dia === corpo.dia && c.atualizadoEm < corpo.atualizadoEm;
      if (!velha) { corpo = c; o.aoDados(c); }
      // Só sai da fila o estado que esta busca levou: um cancelamento que chegou no meio fica.
      if (q.pedido && fila.get(q.pedido.orderId) === q.pedido.valida) fila.delete(q.pedido.orderId);
      if (corpo) for (const [id, valida] of [...fila]) if (reflete(corpo, id, valida)) fila.delete(id);
    } else if (r !== "rede" && (r.status === 403 || (r.status === 401 && negados >= 1))) {
      revogado = true;
      fila.clear();
      semId = false;
      limpar(timer); timer = null;
      limpar(agrupar); agrupar = null;
      o.aoRevogado?.();
      return;
    } else {
      // Não deu: a mudança volta pra fila — nunca se perde uma invalidação.
      if (q.pedido && !fila.has(q.pedido.orderId)) fila.set(q.pedido.orderId, q.pedido.valida);
      if (q.fresh && !q.pedido) semId = true;
      if (r !== "rede" && r.status === 401) negados += 1;
      if (r === "rede" && !o.online()) {
        semRede = true;
        o.aoRede?.("sem-rede");
      } else {
        falhas += 1;
        const pedida = r === "rede" ? null : lerRetryAfter(r.retryAfter, agora);
        const espera = Math.min(pedida ?? ESPERA_BASE_MS * 2 ** (falhas - 1), ESPERA_TETO_MS);
        bloqueadoAte = agora + espera;
        o.aoRede?.("falhando");
      }
      reagendar();
      return;
    }

    // Sobrou mudança na fila: mais uma rodada, com limite.
    if (temPendencia()) {
      if (!algoVisivel(vis)) adiado = true;
      else if (rodadas < MAX_RODADAS) { rodadas += 1; disparar(); return; }
      else { fila.clear(); semId = false; rodadas = 0; } // a periódica e a validade das pendências convergem
    } else {
      rodadas = 0;
    }
    reagendar();
  }

  /** O único timer de releitura, conforme o que está na tela. */
  function reagendar(): void {
    if (parado || revogado) return;
    const modo = modoDeReleitura(vis);
    const agora = o.agora();

    // Esperando o fim de um bloqueio (429/5xx) com mudança na fila: tenta no fim dele.
    if (bloqueadoAte > agora && temPendencia() && algoVisivel(vis)) {
      if (timer?.tipo === "espera" && timer.host === o.host()) return;
      limpar(timer);
      timer = marcar(() => { timer = null; disparar(); }, bloqueadoAte - agora, "espera");
      return;
    }
    if (semRede || modo === "nenhuma") { limpar(timer); timer = null; return; }

    if (modo === "origem") {
      // Mantém a cadência de 30 s: não reinicia o ciclo a cada resposta.
      if (timer?.tipo === "ciclo" && timer.host === o.host()) return;
      limpar(timer);
      timer = marcar(cicloDaOrigem, CICLO_MS, "ciclo");
      return;
    }

    // Só a janela: na hora em que completar 120 s da última resposta (ou na virada do dia).
    limpar(timer);
    const devido = Math.max(ultima + INTERVALO_SO_JANELA_MS, bloqueadoAte) - agora;
    const espera = Math.min(Math.max(devido, 1000), msAteMeiaNoiteBR(agora) + 2000);
    timer = marcar(() => { timer = null; cicloDaJanela(); }, espera, "ciclo");
  }

  const viradaDoDia = () => corpo !== null && corpo.dia !== diaBR(o.agora());

  function cicloDaOrigem(): void {
    timer = null;
    if (parado || revogado) return;
    if (modoDeReleitura(vis) === "origem") {
      const passou = o.agora() - ultima;
      if (temPendencia() || adiado || vis.painelAberto || passou >= INTERVALO_BARRA_MS || viradaDoDia()) {
        adiado = false;
        disparar();
      }
    }
    reagendar();
  }

  function cicloDaJanela(): void {
    if (parado || revogado) return;
    if (modoDeReleitura(vis) === "so-janela") {
      const passou = o.agora() - ultima;
      if (temPendencia() || adiado || passou >= INTERVALO_SO_JANELA_MS || viradaDoDia()) {
        adiado = false;
        disparar();
        return; // reagenda ao terminar
      }
    }
    reagendar();
  }

  /** Tira da fila o que a última resposta já mostra (venda e cancelamento que se anularam, push repetido). */
  function podar(): void {
    if (!corpo || corpo.dia !== diaBR(o.agora())) return;
    for (const [id, valida] of [...fila]) if (reflete(corpo, id, valida)) fila.delete(id);
  }

  function agendarAgrupado(): void {
    if (agrupar) return;
    agrupar = marcar(() => {
      agrupar = null;
      if (!emVoo) podar();
      if (temPendencia()) disparar();
    }, AGRUPAR_MS, "agrupar");
  }

  return {
    iniciar() {
      if (parado) return;
      // A primeira leitura sempre sai: sem ela a barra nem aparece.
      disparar();
    },

    parar() {
      parado = true;
      geracao += 1;
      limpar(timer); timer = null;
      limpar(agrupar); agrupar = null;
      fila.clear();
    },

    definirVisibilidade(novo) {
      if (parado || revogado) return;
      const antes = vis;
      vis = novo;
      const agora = o.agora();
      const passou = agora - ultima;
      const voltouOrigem = !antes.origem && novo.origem;
      const voltouJanela = modoDeReleitura(antes) === "nenhuma" && modoDeReleitura(novo) === "so-janela";
      // O agrupamento foi marcado na janela que fechou? Refaz na que está na tela.
      if (agrupar && agrupar.host !== o.host()) { limpar(agrupar); agrupar = null; agendarAgrupado(); }
      if (voltouOrigem || voltouJanela) {
        const limiar = voltouOrigem ? INTERVALO_BARRA_MS / 2 : INTERVALO_SO_JANELA_MS / 2;
        if (temPendencia() || adiado || viradaDoDia() || (ultima > 0 && passou > limiar)) {
          adiado = false;
          limpar(timer); timer = null;
          disparar();
          return;
        }
      }
      // Mudou só de quem é o timer (a janela abriu/fechou): troca sem buscar.
      if (timer && timer.host !== o.host()) { limpar(timer); timer = null; }
      if (modoDeReleitura(antes) !== modoDeReleitura(novo)) { limpar(timer); timer = null; }
      reagendar();
    },

    evento(pedido) {
      if (parado || revogado) return;
      if (pedido) {
        // Já refletido na última resposta (o push repetindo o sinal) e nada em consulta: nada a buscar.
        // Com uma busca no ar, a resposta dela pode estar mais velha que este evento: entra na fila.
        const jaNaFila = fila.has(pedido.orderId);
        if (!emVoo && !jaNaFila && corpo && corpo.dia === diaBR(o.agora()) && reflete(corpo, pedido.orderId, pedido.valida)) return;
        if (fila.get(pedido.orderId) === pedido.valida && (emVoo || agrupar)) return;
        fila.delete(pedido.orderId); // reinsere no fim: é o mais recente
        fila.set(pedido.orderId, pedido.valida);
      } else {
        semId = true;
      }
      rodadas = 0;
      if (!algoVisivel(vis)) { adiado = true; return; }
      if (emVoo) return; // sai na rodada seguinte, ao terminar
      agendarAgrupado();
    },

    /** O navegador avisou que a rede voltou: UMA conferência (o que mudou no meio pode ter se perdido). */
    voltouRede() {
      if (parado || revogado) return;
      semRede = false;
      if (!algoVisivel(vis)) { adiado = true; return; }
      adiado = false;
      if (!emVoo) disparar();
    },

    estado() {
      return { emVoo, fila: fila.size + (semId ? 1 : 0), modo: modoDeReleitura(vis), bloqueadoAte, semRede, revogado };
    },
  };
}
