import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { ehCodigoDaProva, lerProva, type Prova } from "@/lib/domain/prova";
import { getAdminDb } from "@/lib/firebase/admin";

/**
 * As provas do treinamento, do lado de quem aplica. Só Master.
 *
 *   GET                              → as provas, com a entrega de cada uma
 *   POST { acao: "criar", prova }    → { id } (o link é /prova/{id})
 *   POST { acao: "corrigir", id, prova } → troca as questões sem mudar o link, só antes da entrega
 *   POST { acao: "reabrir", id }     → apaga a entrega e deixa fazer de novo
 *   POST { acao: "acompanhar", id }  → { andamento, entrega }: uma leitura só, para a tela ao vivo
 *   POST { acao: "apagar", id }
 */
export const maxDuration = 30;
const COLECAO = "provas_treinamento";
type Guardada = Prova & { empresa: string | null };

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const snap = await getAdminDb().collection(COLECAO).where("empresa", "==", gate.tenantId ?? null).get();
  const provas = snap.docs.map((d) => {
    const { titulo, aluno, criadaEm, entrega, questoes, andamento = null } = d.data() as Guardada;
    return { id: d.id, titulo, aluno, criadaEm, entrega, questoes, andamento };
  });
  return ok({ provas: provas.sort((a, b) => b.criadaEm - a.criadaEm) });
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null, col = getAdminDb().collection(COLECAO);

  if (c?.acao === "criar") {
    const prova = lerProva(c.prova);
    if (typeof prova === "string") return erro(400, "prova_invalida", prova);
    const id = randomBytes(16).toString("hex");
    await col.doc(id).create({ ...prova, criadaEm: Date.now(), entrega: null, empresa: gate.tenantId ?? null } satisfies Guardada);
    return ok({ id });
  }

  if (c?.acao !== "corrigir" && c?.acao !== "acompanhar" && c?.acao !== "reabrir" && c?.acao !== "apagar") return erro(400, "acao_invalida", "Não entendi o que fazer. Atualize a tela.");
  const snap = ehCodigoDaProva(c.id) ? await col.doc(c.id).get() : null;
  if (!snap?.exists || (snap.data() as Guardada).empresa !== (gate.tenantId ?? null)) return erro(404, "nao_existe", "Não achei essa prova. Atualize a lista.");
  if (c.acao === "acompanhar") {
    const { andamento = null, entrega } = snap.data() as Guardada;
    return ok({ andamento, entrega });
  }
  if (c.acao === "corrigir") {
    const prova = lerProva(c.prova);
    if (typeof prova === "string") return erro(400, "prova_invalida", prova);
    // Na transação: a entrega pode chegar no mesmo instante, e nota dada não muda de pergunta.
    const trocou = await getAdminDb().runTransaction(async (tx) => {
      const agora = await tx.get(snap.ref);
      if (!agora.exists || (agora.data() as Guardada).entrega) return false;
      tx.update(snap.ref, { ...prova, andamento: null });
      return true;
    });
    return trocou ? ok({}) : erro(409, "ja_entregue", "Esta prova já foi entregue. As questões não mudam mais.");
  }
  if (c.acao === "apagar") await snap.ref.delete();
  else await snap.ref.update({ entrega: null, andamento: null });
  return ok({});
}
