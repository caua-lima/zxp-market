import { log } from "@/lib/log";
import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";

/**
 * Registro da última execução do cron diário.
 *
 * ─── POR QUE ISTO EXISTE ────────────────────────────────────────────────
 *
 * O cron carrega cinco automações de uma vez: backup semanal, marcos,
 * alerta de estoque, lembrete de prazo das tarefas e aviso de devolução.
 * Quando ele não roda, nenhuma delas roda — e o sintoma é AUSÊNCIA, que não
 * dispara alarme nenhum. Foi exatamente o que aconteceu: `backups_semanais`
 * vazio, zero marcos, zero lembretes, zero alertas de estoque, todos
 * simultaneamente, e nada em lugar nenhum dizendo que o cron não passava.
 *
 * Um carimbo por execução transforma "não recebi notificação" (sintoma
 * ambíguo, que pode ser preferência, aparelho, regra de negócio ou cron) na
 * pergunta objetiva "o cron rodou ontem?".
 *
 * Best-effort: se o carimbo falhar, o cron segue. Ele serve pra diagnóstico,
 * e diagnóstico não pode derrubar o que diagnostica.
 */

const COLECAO = "cron_estado";
const DOC = "ultima_execucao";

export type ExecucaoDoCron = {
  /** Última TENTATIVA (rodou, deu certo ou não). */
  em: number;
  /** Última execução que terminou sem falha. Ausente em carimbo antigo. */
  sucessoEm?: number;
  estado?: string;
  /** Resumo do que a execução conseguiu fazer — o suficiente pra saber se foi completa. */
  resumo: Record<string, unknown>;
};

/**
 * @param executor qual execução carimbar. O padrão é o cron diário; o worker
 *   frequente (S09, app/api/worker) tem o próprio carimbo, porque as duas
 *   perguntas são diferentes: "o cron rodou ontem?" e "o worker está rodando?".
 */
export async function registrarExecucaoDoCron(
  resumo: Record<string, unknown>,
  executor: string = DOC,
  /**
   * N07: "rodou" não é "deu certo". Com `sucesso` informado, o carimbo guarda
   * os dois instantes separados — uma sequência de execuções falhando continua
   * atualizando `em`, mas `sucessoEm` para no último acerto.
   */
  opcoes: { sucesso?: boolean; estado?: string } = {},
): Promise<void> {
  try {
    const agora = Date.now();
    const dados: Record<string, unknown> = { em: agora, emISO: new Date(agora).toISOString(), resumo };
    if (opcoes.estado) dados.estado = opcoes.estado;
    if (opcoes.sucesso) { dados.sucessoEm = agora; dados.sucessoISO = new Date(agora).toISOString(); }
    // mergeFields: substitui só o que foi escrito agora (o resumo inteiro, sem
    // misturar chaves velhas) e preserva o `sucessoEm` anterior numa falha.
    await getAdminDb().collection(COLECAO).doc(executor).set(dados, { mergeFields: Object.keys(dados) });
  } catch (err) {
    log.error("cron", { mensagem: "nao consegui registrar a execucao", erro: err });
  }
}

export async function lerUltimaExecucaoDoCron(executor: string = DOC): Promise<ExecucaoDoCron | null> {
  try {
    const d = await getAdminDb().collection(COLECAO).doc(executor).get();
    if (!d.exists) return null;
    const x = d.data() ?? {};
    return {
      em: Number(x.em ?? 0),
      ...(typeof x.sucessoEm === "number" ? { sucessoEm: x.sucessoEm } : {}),
      ...(typeof x.estado === "string" ? { estado: x.estado } : {}),
      resumo: (x.resumo as Record<string, unknown>) ?? {},
    };
  } catch {
    return null;
  }
}
