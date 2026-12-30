import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { ehDia, lerCampanhaCitada, limparTexto, MAX_PERGUNTA, MAX_RESPOSTA } from "@/lib/domain/robo/saber";
import { getAdminDb } from "@/lib/firebase/admin";
import { estadoDaIA } from "@/lib/ia/chave";
import { estadoPara, quemE } from "@/lib/robo/estado";
import { ensinar, esquecer, foiRecusa, mudarTreino, primeiroNome } from "@/lib/robo/saber";

/**
 * O que o robô aprendeu com o dono. Ler: todo Master. Ensinar, corrigir e tirar: só quem
 * ensina, porque o que entra aqui vira resposta com a palavra dele.
 *
 *   GET  → { saber, duvidas, ensino, treino, emTreino, ia }
 *   POST { acao: "ensinar", id?, pergunta, resposta, campanha?, ate?, segurar? }
 *   POST { acao: "apagar", id }
 *   POST { acao: "treino", aberto }   encerra (ou reabre) o treinamento
 */
const RECUSA = {
  nao_existe: [404, "Isso já foi tirado. Atualize a lista."], cheio: [409, "O robô chegou no limite do que consegue guardar. Tire o que não vale mais."], ja_fechada: [409, "Essa dúvida já foi respondida."],
} as const;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), [estado, ia] = await Promise.all([estadoPara(db, gate.email), estadoDaIA(db, Date.now())]);
  return ok({ ...estado, ia: ia.ligada });
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null, db = getAdminDb();
  if (!(await estadoPara(db, gate.email)).ensino) return erro(403, "so_quem_ensina", "Só o Cauã ensina o robô. Mande a pergunta para ele pela conversa.");

  const id = typeof c?.id === "string" && /^[a-f0-9]{16}$/.test(c.id) ? c.id : undefined;
  if (c?.acao === "apagar") {
    if (!id) return erro(400, "sem_id", "Não achei o que tirar. Atualize a lista.");
    const r = await esquecer(db, id);
    return foiRecusa(r) ? erro(RECUSA[r.recusa][0], r.recusa, RECUSA[r.recusa][1]) : ok(await estadoPara(db, gate.email));
  }
  if (c?.acao === "treino" && typeof c.aberto === "boolean") {
    await mudarTreino(db, c.aberto, Date.now());
    return ok(await estadoPara(db, gate.email));
  }
  if (c?.acao !== "ensinar" || (c.id != null && !id)) return erro(400, "acao_invalida", "Não entendi o que fazer. Atualize a tela.");

  const pergunta = limparTexto(c.pergunta, MAX_PERGUNTA), resposta = limparTexto(c.resposta, MAX_RESPOSTA), campanha = lerCampanhaCitada(c.campanha), ate = ehDia(c.ate) ? c.ate : undefined, segurar = c.segurar === true && Boolean(campanha);
  // Recado de campanha não tem pergunta: aparece na ficha dela.
  if (resposta.length < 2 || (!campanha && pergunta.length < 3)) return erro(400, "falta_texto", campanha ? "Escreva o recado." : "Escreva a pergunta e a resposta.");
  if (c.campanha != null && !campanha) return erro(400, "campanha_invalida", "Não reconheci a campanha. Atualize a tela.");
  if (c.ate != null && c.ate !== "" && !ate) return erro(400, "dia_invalido", "O dia não está certo.");
  if (ate && ate < hojeNaOperacao()) return erro(400, "dia_passou", "Esse dia já passou. Escolha de hoje em diante.");

  const r = await ensinar(db, { id, pergunta: pergunta || `Recado sobre ${campanha!.nome}`, resposta, campanha, ate, segurar }, primeiroNome((await quemE(db, gate.email)).nome) || "Cauã", Date.now());
  return foiRecusa(r) ? erro(RECUSA[r.recusa][0], r.recusa, RECUSA[r.recusa][1]) : ok(await estadoPara(db, gate.email));
}
