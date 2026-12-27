import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { custoDoTexto } from "@/lib/domain/anuncio/custo-ia";
import { ESQUEMA_DA_CONVERSA, lerConversa, montarPedido, type PedidoDeConversa, type RespostaDaIA } from "@/lib/domain/robo/conversa";
import { conhecimento } from "@/lib/domain/robo/saber";
import { abrirIA, somarGasto } from "@/lib/ia/chave";
import { responderNoFormato } from "@/lib/ia/openai";
import { lerTudoQueSabe } from "./saber";

export type Conversa = { ok: true; r: RespostaDaIA } | { ok: false; codigo: string; texto: string };

/** Duas tentativas: a segunda leva o motivo da recusa. Não passou, a tela responde sem IA. */
const TENTATIVAS = 2;

export async function conversar(db: Firestore, p: Omit<PedidoDeConversa, "saber">, agora = Date.now()): Promise<Conversa> {
  const [ia, sabe] = await Promise.all([abrirIA(db, "conversar", agora), lerTudoQueSabe(db)]);
  if (!ia.ok) return { ok: false, codigo: ia.codigo, texto: ia.codigo === "sem_chave" ? "A conversa livre está desligada: falta a chave da OpenAI." : "A conversa livre parou: o gasto com IA chegou no limite do mês. Dá para aumentar em Criar anúncio › ChatGPT." };
  const pedido: PedidoDeConversa = { ...p, saber: conhecimento(sabe.saber, p.hoje) };

  let motivo = "";
  for (let n = 1; n <= TENTATIVAS; n++) {
    const r = await responderNoFormato({ chave: ia.chave, pedido: montarPedido(pedido, motivo), esquema: ESQUEMA_DA_CONVERSA, nome: "conversa", esforco: "low", maxTokens: 4_000, prazoMs: 25_000 });
    if (r.ok || r.usage) await somarGasto(db, "conversar", custoDoTexto(r.usage, "conversar"), agora).catch((e) => console.error("ia_gasto", e));
    if (!r.ok) return { ok: false, codigo: r.erro.codigo, texto: `A conversa livre não respondeu agora. ${r.erro.texto}` };
    const lida = lerConversa(r.json, pedido);
    if (lida.ok) return lida;
    motivo = lida.motivo;
    // Sem os números: o registro do servidor não precisa saber quanto a loja vendeu.
    console.warn("[robo] resposta da IA recusada", n, motivo.replace(/\d[\d.,]*/g, "#"));
  }
  return { ok: false, codigo: "recusada", texto: "" };
}
