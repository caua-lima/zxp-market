import "server-only";
import { log } from "@/lib/log";
import { getAdminDb } from "@/lib/firebase/admin";
import { tenantAtual } from "@/lib/firebase/contexto-tenant";
import { quemPode } from "@/lib/quem-pode";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { destinoDoAviso } from "@/lib/domain/destino-notificacao";
import type { SalePushPayload } from "@/lib/domain/notifications";
import { gerarDaRecorrencia, type Obrigacao, type Recorrencia } from "./modelo";
import { chaveDoAviso, contasParaAvisar, DIAS_ANTES, DIAS_DE_ATRASO, passadaDe, relogioDeSaoPaulo, somarDias, textoDoAviso, validadeDoAviso } from "./lembretes";

/**
 * O lado de I/O do aviso de conta a pagar. A regra mora em ./lembretes.
 *
 * ─── VÁRIOS GATILHOS, DE PROPÓSITO ──────────────────────────────────────
 *
 * O cron da Vercel já parou dias sem ninguém notar (25 e 26/12/2026), e um aviso
 * de boleto que falha calado é multa. Então isto é chamado por todos: as quatro
 * rotinas diárias, o worker, o sync do painel aberto e cada notificação de venda
 * do Mercado Livre. O primeiro que passar depois das 7h manda; os outros veem a
 * passada feita e saem, ao custo de uma leitura (nenhuma, na mesma instância).
 *
 * Só marca a passada como feita DEPOIS de dar certo: falhou, o próximo tenta. Dois
 * ao mesmo tempo não repetem o aviso — a chave do evento é por conta e momento.
 */
const ESTADO = { colecao: "cron_estado", doc: "avisos_de_contas" };
const feitaAqui = new Map<string, string>();

export type ResultadoDosAvisos = { rodou: boolean; motivo?: "cedo" | "ja_feita" | "sem_dono" | "falhou"; contas?: number; novos?: number };

/** Nunca lança: é carona em rotinas que não podem cair por causa disto. */
export async function avisarContasSeDevido(agora = Date.now()): Promise<ResultadoDosAvisos> {
  const passada = passadaDe(agora), empresa = tenantAtual() ?? "";
  if (!passada) return { rodou: false, motivo: "cedo" };
  if (feitaAqui.get(empresa) === passada) return { rodou: false, motivo: "ja_feita" };
  try {
    const ref = getAdminDb().collection(ESTADO.colecao).doc(ESTADO.doc);
    if ((await ref.get()).data()?.passada === passada) { feitaAqui.set(empresa, passada); return { rodou: false, motivo: "ja_feita" }; }
    const r = await avisarContas(agora);
    if (r.motivo === "sem_dono") return r;
    await ref.set({ passada, em: agora, contas: r.contas ?? 0, novos: r.novos ?? 0 });
    feitaAqui.set(empresa, passada);
    return r;
  } catch (err) {
    log.error("financeiro", { mensagem: "aviso de conta a pagar falhou", erro: err });
    return { rodou: false, motivo: "falhou" };
  }
}

async function avisarContas(agora: number): Promise<ResultadoDosAvisos> {
  const db = getAdminDb(), { dia: hoje } = relogioDeSaoPaulo(agora);
  const de = somarDias(hoje, -DIAS_DE_ATRASO), ate = somarDias(hoje, DIAS_ANTES);
  const [abertas, recorrentes, audiencia] = await Promise.all([
    db.collection("fin_obrigacoes").where("vencimento", ">=", de).where("vencimento", "<=", ate).get(),
    db.collection("fin_recorrencias").get(),
    quemPode("ver_financeiro_privado"),
  ]);
  if (!audiencia.length) return { rodou: false, motivo: "sem_dono" };

  // A conta do mês de uma despesa que se repete nasce quando alguém abre o Financeiro.
  // Ninguém abriu: nasce aqui, senão o aviso dela não existiria.
  const contas = abertas.docs.map((d) => d.data() as Obrigacao);
  const faltam = recorrentes.docs.flatMap((d) => gerarDaRecorrencia(d.data() as Recorrencia, ate.slice(0, 7), new Set(contas.map((c) => c.id))))
    .filter((o) => o.vencimento >= de && o.vencimento <= ate);
  for (const o of faltam) {
    const ok = await db.collection("fin_obrigacoes").doc(o.id).create(o).then(() => true, () => false);
    if (ok) contas.push(o);
  }

  const avisos = contasParaAvisar(contas, hoje);
  let novos = 0;
  for (const a of avisos) {
    const chave = chaveDoAviso(a), texto = textoDoAviso(a), deepLink = destinoDoAviso("bill_due", { contaId: a.conta.id });
    const payload: SalePushPayload = { eventId: chave, type: "bill_due", ...texto, tag: `conta-${a.conta.id}`, deepLink, timestamp: new Date(agora).toISOString() };
    const r = await criarEventoEPublicar({
      type: "bill_due", severity: a.momento === "dia" ? "danger" : "warning", entityType: "bill", entityId: a.conta.id, dedupeKey: chave,
      ...texto, deepLink, financialState: "confirmed", tempo: { detectadoEm: agora, certeza: "desconhecida" },
    }, especDoPush(chave, "bill_due", payload, false, { audiencia, origem: "financeiro:conta", atualizaEvento: false, validadeMs: validadeDoAviso(agora) }), { audiencia });
    if (r.created) novos++;
  }
  return { rodou: true, contas: avisos.length, novos };
}
