import { NextResponse } from "next/server";
import { getMlAccessToken, getMlTokenData } from "@/app/api/ml/token";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { emTexto, lerMudancas, saltoGrande, type MotivoDaMudanca } from "@/lib/domain/ads-mudar";
import { getAdminDb } from "@/lib/firebase/admin";
import { log } from "@/lib/log";
import { registrarMudancasDoDash } from "@/lib/ml/ads-alteracoes-auto";
import { aplicarNoMl, recadoSemPermissao } from "@/lib/ml/ads-mudar";
import { avisarMudancaNoAds } from "@/lib/robo/avisar";
import { quemE } from "@/lib/robo/estado";
import { ehQuemAprende, lerTudoQueSabe } from "@/lib/robo/saber";

/**
 * Muda o ROAS objetivo e a verba das campanhas NO MERCADO LIVRE. Só Master, e só quando a
 * pessoa toca no botão: nada aqui roda sozinho.
 *
 *   POST { mudancas: [{ id, nome, campo: "roas" | "verba", de, para }], motivo, certeza?, falei? }
 *     certeza  a pessoa viu que o salto é grande e confirmou
 *     falei    quem está em treinamento confirmou que falou com o dono
 *   → { resultados: [{ ..., situacao, texto }], aviso? }
 */
export const maxDuration = 60;
const MOTIVOS: readonly MotivoDaMudanca[] = ["robo", "mao", "desfazer"];

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const c = (await req.json().catch(() => null)) as { mudancas?: unknown; motivo?: unknown; certeza?: unknown; falei?: unknown } | null, lido = lerMudancas(c?.mudancas), motivo = MOTIVOS.find((m) => m === c?.motivo);
  if ("erro" in lido) return erro(400, "mudanca_invalida", lido.erro);
  if (!motivo) return erro(400, "sem_motivo", "Não entendi o que fazer. Atualize a tela.");
  const { mudancas } = lido, salto = motivo === "desfazer" ? undefined : mudancas.find(saltoGrande);
  if (salto && c?.certeza !== true) return erro(409, "falta_certeza", `${salto.nome}: ${saltoGrande(salto)} Confirme que é isso mesmo.`);

  const db = getAdminDb(), [t, pessoa] = await Promise.all([lerTudoQueSabe(db), quemE(db, gate.email)]), aprende = ehQuemAprende(pessoa.nome) && t.professor !== pessoa.email;
  if (aprende && t.treino && c?.falei !== true) return erro(409, "falta_falar", "Você está em treinamento. Fale com o Cauã e marque que já falou.");

  const token = await getMlAccessToken().catch(() => null);
  if (!token) return erro(502, "sem_token", "O Dash está sem acesso ao Mercado Livre. Conecte a conta de novo.");
  const r = await aplicarNoMl(mudancas, token);
  if (!r) return erro(502, "ads_sem_leitura", "Não consegui ler as campanhas no Mercado Livre, então não mudei nada. Tente de novo em um minuto.");

  const feitas = r.feitas.map((f) => ({ ...f.mudanca, nome: f.depois.nome || f.mudanca.nome }));
  if (feitas.length) {
    // Já mudou no ML: falha daqui em diante não pode virar "não deu certo" na tela.
    await registrarMudancasDoDash(db, r.feitas, pessoa, motivo).catch((e) => log.error("ads", { mensagem: "mudou no ML, mas não guardou no histórico", erro: e }));
    const em = Date.now();
    await Promise.all([
      db.collection("auditLog").doc(`audit_${em}_${Math.random().toString(36).slice(2, 8)}`).set({ acao: "editar", entidade: "campanha", entidadeId: feitas[0].id, entidadeLabel: feitas.length === 1 ? feitas[0].nome.slice(0, 80) : `${feitas.length} mudanças no Ads`, detalhe: feitas.map((m) => `${m.nome}. ${emTexto(m)}`).join("; ").slice(0, 900), por: gate.email, em }).catch(() => {}),
      aprende ? avisarMudancaNoAds(feitas, pessoa, t.professor) : null,
    ]);
  }
  const aviso = r.semPermissao ? recadoSemPermissao((await getMlTokenData().catch(() => null))?.escopos) : null;
  return ok({ resultados: r.resultados, ...(aviso ? { aviso } : {}) });
}
