"use client";

import { useEffect, useSyncExternalStore } from "react";
import { corpoDoPedido, lerRespostaDoPlano, lerSituacao, PROGRAMA, type PedidoAoPlano, type RespostaDoPlano, type SituacaoDoPrograma } from "@/lib/domain/anuncio/programa";
import { falhar, falhou, type FalhaDaTarefa } from "@/lib/domain/anuncio/tarefas";
import { marcarEdicao } from "@/lib/edicao-em-andamento";

/**
 * O programa do ChatGPT deste computador, visto do Dash.
 *
 * O Chrome pergunta à pessoa antes de deixar um site falar com um programa do
 * computador. Por isso o Dash só procura sozinho onde alguém já ligou: a equipe
 * não vê pergunta nenhuma.
 */

const LEMBRETE = "dash-programa-chatgpt";
/** A pergunta do Chrome fica na tela até a pessoa responder. */
const PRAZO_COM_PERGUNTA = 120_000, PRAZO = 4_000;

let situacao: SituacaoDoPrograma = "desligado";
const deOlho = new Set<() => void>();
const mudar = (s: SituacaoDoPrograma) => { if (s === situacao) return; situacao = s; for (const f of [...deOlho]) f(); };

const jaLigou = () => { try { return localStorage.getItem(LEMBRETE) === "1"; } catch { return false; } };
const lembrar = (sim: boolean) => { try { if (sim) localStorage.setItem(LEMBRETE, "1"); else localStorage.removeItem(LEMBRETE); } catch { /* janela anônima: liga de novo da próxima vez */ } };

/** O que o navegador acha de um site falar com este computador. Navegador sem essa regra deixa. */
async function permissao(): Promise<PermissionState | "sem_regra"> {
  try { return (await navigator.permissions.query({ name: "loopback-network" as PermissionName })).state; } catch { return "sem_regra"; }
}

let indo: Promise<void> | null = null;
async function perguntar(clicou: boolean): Promise<void> {
  // Só a pergunta é que não pode aparecer do nada. Bloqueado, a tentativa falha calada e a permissão explica o porquê.
  if (!clicou && (await permissao()) === "prompt") return mudar("desligado");
  if (clicou || situacao === "desligado") mudar("procurando");
  try {
    const r = await fetch(`${PROGRAMA.endereco}/estado`, { cache: "no-store", signal: AbortSignal.timeout(clicou ? PRAZO_COM_PERGUNTA : PRAZO) }), s = lerSituacao(await r.json());
    if (clicou && s !== "fechado") lembrar(true);
    mudar(s);
  } catch { mudar((await permissao()) === "denied" ? "bloqueado" : "fechado"); }
}

/**
 * O texto feito pelo plano chega nesta aba, e não no servidor: fechar no meio perde.
 * Enquanto tem pedido andando, o navegador avisa antes de fechar e o Dash não se atualiza.
 */
let andando = 0;
const avisarAoFechar = (e: Event) => e.preventDefault();
function contar(n: 1 | -1) {
  andando += n;
  marcarEdicao("programa-chatgpt", andando > 0);
  if (typeof window === "undefined") return;
  if (andando) window.addEventListener("beforeunload", avisarAoFechar); else window.removeEventListener("beforeunload", avisarAoFechar);
}

export const programa = {
  ler: () => situacao,
  ligado: () => situacao === "ligado",
  /** Sem clique, só procura se a pessoa já ligou neste navegador. */
  procurar(clicou = false): Promise<void> {
    if (!clicou && !jaLigou()) return Promise.resolve();
    indo ??= perguntar(clicou).finally(() => { indo = null; });
    return indo;
  },
  /** Este navegador para de usar. O programa e o login continuam no computador. */
  desligar() { lembrar(false); mudar("desligado"); },

  async responder(p: PedidoAoPlano): Promise<RespostaDoPlano | FalhaDaTarefa> {
    let bruto: unknown;
    contar(1);
    try {
      const r = await fetch(`${PROGRAMA.endereco}/responder`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpoDoPedido(p)) });
      bruto = await r.json();
    } catch {
      void this.procurar();
      return falhar("programa_fechado", "O programa do ChatGPT fechou no meio. Abra de novo no seu computador e repita.");
    } finally { contar(-1); }
    const saida = lerRespostaDoPlano(bruto);
    if (falhou(saida) && (saida.codigo === "sem_login" || saida.codigo === "sem_plano")) mudar(saida.codigo);
    return saida;
  },
};

const assinar = (f: () => void) => { deOlho.add(f); return () => void deOlho.delete(f); };
export const usePrograma = (): SituacaoDoPrograma => useSyncExternalStore(assinar, programa.ler, () => "desligado");

/** O Dash faz os textos e a pesquisa sozinho? Pelo plano ou pela chave. As imagens são só pela chave. */
export function useAutomatico(ia: { ligada: boolean }): { automatico: boolean; plano: SituacaoDoPrograma } {
  const plano = usePrograma();
  return { plano, automatico: ia.ligada || plano === "ligado" };
}

/** Procura ao abrir a tela e ao voltar pra ela: a pessoa sai pra entrar no ChatGPT, volta, e já está ligado. */
export function useProcurarPrograma(): void {
  useEffect(() => {
    let ultima = 0;
    const olhar = () => { if (document.visibilityState !== "visible" || Date.now() - ultima < 3_000) return; ultima = Date.now(); void programa.procurar(); };
    olhar();
    window.addEventListener("focus", olhar);
    document.addEventListener("visibilitychange", olhar);
    return () => { window.removeEventListener("focus", olhar); document.removeEventListener("visibilitychange", olhar); };
  }, []);
}
