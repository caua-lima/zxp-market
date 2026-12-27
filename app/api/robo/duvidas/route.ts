import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { ehDia, lerCampanhaCitada, limparTexto, MAX_PERGUNTA, MAX_RESPOSTA, type QuantoVale } from "@/lib/domain/robo/saber";
import { getAdminDb } from "@/lib/firebase/admin";
import { avisarPergunta, avisarResposta } from "@/lib/robo/avisar";
import { estadoPara, quemE } from "@/lib/robo/estado";
import { ensinamentoDa, ensinar, fecharDuvida, foiRecusa, perguntarAoDono, primeiroNome } from "@/lib/robo/saber";

/**
 * A pergunta que o robô não sabe: vai para o dono com aviso no celular, e a resposta dele
 * volta para quem perguntou e vira conhecimento.
 *
 *   POST { acao: "perguntar", pergunta, aba, campanha?, oQueEuDisse? }        qualquer Master
 *   POST { acao: "responder", id, resposta, quanto, ate?, segurar? }          só quem ensina
 *   POST { acao: "descartar", id }                                            só quem ensina
 */
export const maxDuration = 30;
const QUANTO: readonly QuantoVale[] = ["sempre", "campanha", "so_esta"];

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null, db = getAdminDb();

  if (c?.acao === "perguntar") {
    const pergunta = limparTexto(c.pergunta, MAX_PERGUNTA);
    if (pergunta.length < 3) return erro(400, "falta_texto", "Escreva a pergunta.");
    const r = await perguntarAoDono(db, { pergunta, de: await quemE(db, gate.email), aba: limparTexto(c.aba, 40), campanha: lerCampanhaCitada(c.campanha), oQueEuDisse: limparTexto(c.oQueEuDisse, 800) }, Date.now());
    const avisado = r.nova ? await avisarPergunta(r.duvida, r.para) : true;
    return ok({ ...(await estadoPara(db, gate.email)), nova: r.nova, avisado });
  }

  if (c?.acao !== "responder" && c?.acao !== "descartar") return erro(400, "acao_invalida", "Não entendi o que fazer. Atualize a tela.");
  const antes = await estadoPara(db, gate.email);
  if (!antes.ensino) return erro(403, "so_quem_ensina", "Só o Cauã responde as dúvidas do robô.");
  if (typeof c.id !== "string" || !/^[a-f0-9]{16}$/.test(c.id)) return erro(400, "sem_id", "Não achei essa dúvida. Atualize a lista.");

  const resposta = c.acao === "responder" ? limparTexto(c.resposta, MAX_RESPOSTA) : null, quanto = QUANTO.find((q) => q === c.quanto), ate = ehDia(c.ate) ? c.ate : undefined;
  if (resposta != null) {
    if (resposta.length < 2) return erro(400, "falta_texto", "Escreva a resposta.");
    if (!quanto) return erro(400, "sem_validade", "Escolha até quando a resposta vale.");
    if ((c.ate != null && c.ate !== "" && !ate) || (ate && ate < hojeNaOperacao())) return erro(400, "dia_invalido", "Escolha um dia de hoje em diante.");
  }
  const agora = Date.now(), d = await fecharDuvida(db, c.id, resposta, agora);
  if (foiRecusa(d)) return erro(d.recusa === "nao_existe" ? 404 : 409, d.recusa, d.recusa === "nao_existe" ? "Não achei essa dúvida. Atualize a lista." : "Essa dúvida já foi respondida.");
  if (resposta == null) return ok({ ...(await estadoPara(db, gate.email)), aprendi: false });

  const eu = await quemE(db, gate.email), licao = ensinamentoDa(d, { resposta, quanto: quanto!, ate, segurar: c.segurar === true });
  const aprendido = licao ? await ensinar(db, licao, primeiroNome(eu.nome) || "Cauã", agora) : null;
  await avisarResposta(d, eu, agora);
  return ok({ ...(await estadoPara(db, gate.email)), aprendi: Boolean(aprendido) && !foiRecusa(aprendido) });
}
