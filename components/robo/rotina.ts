"use client";

import { watchTasks } from "@/lib/firebase/data";
import { getFirebase } from "@/lib/firebase/client";
import type { MetaDoDia } from "@/lib/domain/ao-vivo";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import type { AtendimentoDoRobo, ReputacaoDoML, TarefasDoDia } from "@/lib/domain/robo/rotina";
import type { Task } from "@/lib/domain/types";

/** O que o robô lê para falar do dia, fora do Ads e das promoções. Falhou, volta `null`. */
type Pedir = <T>(caminho: string) => Promise<{ ok: true; j: T } | { ok: false; texto: string }>;

export const lerAtendimento = async (pedir: Pedir) => { const r = await pedir<{ atendimento: AtendimentoDoRobo }>("/api/robo/atendimento"); return r.ok ? r.j.atendimento : null; };
export async function lerMetas(pedir: Pedir) {
  const r = await pedir<{ dia?: string; hoje?: { vendas?: number }; metaDoDia?: MetaDoDia | null }>("/api/ml/ao-vivo");
  return r.ok && typeof r.j.hoje?.vendas === "number" ? { hoje: r.j.dia ?? hojeNaOperacao(), vendasHoje: r.j.hoje.vendas, meta: r.j.metaDoDia ?? null } : null;
}
export async function lerReputacao(pedir: Pedir) {
  const r = await pedir<{ user?: { seller_reputation?: ReputacaoDoML } | null }>("/api/ml/account");
  return r.ok ? r.j.user?.seller_reputation ?? null : null;
}

/** As que estão com a pessoa. Quem pediu cada uma não aparece: é regra da aba Tarefas. */
export function paraODia(tarefas: readonly Task[], email: string, hoje: string): TarefasDoDia {
  return tarefas.filter((t) => t.assignedTo?.toLowerCase() === email && t.status !== "done")
    .map((t) => ({ titulo: t.title.trim(), atrasada: Boolean(t.dueDate) && t.dueDate! < hoje, hoje: t.dueDate === hoje, fazendo: t.status === "doing" }));
}
export function lerTarefas(): Promise<TarefasDoDia | null> {
  const email = getFirebase().auth.currentUser?.email?.toLowerCase();
  if (!email) return Promise.resolve(null);
  return new Promise((pronto) => {
    let parar = () => {};
    const fim = (v: TarefasDoDia | null) => { clearTimeout(prazo); pronto(v); setTimeout(() => parar()); };
    // A leitura não avisa quando falha: sem resposta em 8 segundos, a manhã sai sem ela.
    const prazo = setTimeout(() => fim(null), 8000);
    parar = watchTasks((t) => fim(paraODia(t, email, hojeNaOperacao())), { email, todas: false });
  });
}
