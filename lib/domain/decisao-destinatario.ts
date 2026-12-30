import type { NotificationEventType, SalePushPayload } from "@/lib/domain/notifications";
import {
  avaliarPush,
  mostrarValoresNoPush,
  relogioNoFuso,
  type LeituraDePreferencias,
  type MotivoDoBloqueio,
} from "@/lib/domain/notification-preferences";
import {
  nivelDoDestinatario,
  nivelEfetivoDoPush,
  type AcessoDoDestinatario,
  type NivelConteudo,
} from "@/lib/domain/notificacao-publico";
import { tipoEfetivoParaDestinatario } from "@/lib/domain/personalizacao-push";
import { podeCapacidade } from "@/lib/domain/capacidades";

/**
 * O que fazer com UM destinatário na hora de enviar — decidido no momento do
 * ENVIO, não no do agendamento.
 *
 * Acesso e preferência mudam entre o evento nascer e o worker chegar (um retry
 * acontece minutos depois; um agendamento, horas). Decidir no agendamento
 * mandaria push pra quem perdeu o acesso ou desligou o aviso nesse intervalo.
 * Aqui a decisão é refeita com o que vale AGORA.
 */
export type DecisaoDoDestinatario =
  | { acao: "enviar"; nivel: NivelConteudo; tipo: NotificationEventType }
  | { acao: "suprimir"; motivo: MotivoSupressao }
  | { acao: "adiar"; motivo: "preferencia_indisponivel"; ate: number };

/**
 * Por que um destinatário NÃO recebe. Nenhuma destas é falha de entrega: são
 * decisões legítimas, e o destino termina em `suppressed`, não em erro.
 *
 *  - `agrupada_em_resumo`: a venda entrou numa rajada e a pessoa recebe o
 *    resumo em vez do aviso avulso;
 *  - `prefere_individual`: o resumo da rajada não vale pra quem quer cada venda;
 *  - `fora_do_papel`: a equipe (funcionário) só recebe aviso de tarefa — venda,
 *    estoque, Full, marcos e sistema não são dela.
 */
export type MotivoSupressao = "sem_acesso" | MotivoDoBloqueio | "agrupada_em_resumo" | "prefere_individual" | "fora_do_papel";

/**
 * Avisos de atendimento (pergunta e mensagem de comprador): só pra quem pode
 * atender (`atender_clientes` — hoje, o time inteiro). O evento já nasce
 * direcionado a essas pessoas, mas o acesso pode mudar entre o evento e o
 * envio, e a checagem aqui é o que vale se a capacidade for restringida.
 */
export const TIPOS_DO_ATENDIMENTO: ReadonlySet<NotificationEventType> = new Set<NotificationEventType>(["question_new", "message_new"]);

/**
 * O que a equipe (funcionário) recebe: o que é tarefa dela, o atendimento de
 * comprador (a Colaboradora atende — decisão do dono em 08/12/2026) e o teste
 * do próprio aparelho. Venda, margem e estoque continuam fora.
 */
export const TIPOS_DA_EQUIPE: ReadonlySet<NotificationEventType> = new Set<NotificationEventType>([
  "task_assigned", "task_due", "task_done", "task_blocked", "task_unblocked", "test", "question_new", "message_new",
  // A Colaboradora é quem separa: o pedido que caiu pra hoje é trabalho dela (pedido do dono em 10/12/2026).
  "order_same_day",
]);

/** Avisos de expedição: só pra quem usa Etiquetas (`usar_etiquetas`), checado também na hora do envio. */
export const TIPOS_DA_EXPEDICAO: ReadonlySet<NotificationEventType> = new Set<NotificationEventType>(["order_same_day"]);

/** Conta a pagar da loja: só o dono (`ver_financeiro_privado`), checado também na hora do envio. */
export const TIPOS_DO_FINANCEIRO: ReadonlySet<NotificationEventType> = new Set<NotificationEventType>(["bill_due"]);

/** Dúvidas do robô: ele fala de margem e só atende Master (`administrar`), checado também na hora do envio. */
export const TIPOS_DO_ROBO: ReadonlySet<NotificationEventType> = new Set<NotificationEventType>(["robot_question", "robot_answer", "ads_changed"]);

/**
 * Onde este push está numa rajada de vendas (ver lib/domain/janela-de-vendas):
 *  - `individual_agrupada`: o aviso avulso de uma venda que caiu na rajada —
 *    quem AGRUPA não o recebe;
 *  - `resumo`: o resumo da rajada — quem NÃO agrupa não o recebe.
 * Ausente: push comum, sem relação com rajada.
 */
export type ContextoDeRajada = "individual_agrupada" | "resumo";

/** Adiamentos com espera curta (60 s) antes de a espera começar a crescer. */
export const MAX_ADIAMENTOS_POR_PREFERENCIA = 3;
const ESPERA_PREFERENCIA_MS = 60_000;
const ESPERA_PREFERENCIA_MAX_MS = 15 * 60_000;

/** 60 s nas primeiras tentativas; depois dobra até 15 min. A validade do push é quem encerra. */
export function esperaPorPreferencia(adiamentos: number): number {
  if (adiamentos < MAX_ADIAMENTOS_POR_PREFERENCIA) return ESPERA_PREFERENCIA_MS;
  return Math.min(ESPERA_PREFERENCIA_MS * 2 ** (adiamentos - MAX_ADIAMENTOS_POR_PREFERENCIA + 1), ESPERA_PREFERENCIA_MAX_MS);
}

export function decidirDestinatario(p: {
  type: NotificationEventType;
  isSummary: boolean;
  rajada?: ContextoDeRajada;
  /** O payload do push, pra a decisão por valor (limiar de alto valor da pessoa). */
  payload: Pick<SalePushPayload, "type" | "grossAmount" | "financialState">;
  /** `undefined` = a pessoa não está em controleAcesso (perdeu o acesso, ou nunca teve). */
  acesso: AcessoDoDestinatario | undefined;
  leitura: LeituraDePreferencias;
  adiamentos: number;
  agora: number;
}): DecisaoDoDestinatario {
  // Fail-closed: sem acesso registrado, sem envio — preferência nunca foi autorização.
  if (!p.acesso) return { acao: "suprimir", motivo: "sem_acesso" };
  // Funcionário: tarefa e atendimento. Nem venda sem valor — o resultado da loja não é dele.
  if (p.acesso.papel === "equipe" && !TIPOS_DA_EQUIPE.has(p.type)) return { acao: "suprimir", motivo: "fora_do_papel" };
  if (TIPOS_DO_ATENDIMENTO.has(p.type) && !podeCapacidade(p.acesso.papel, p.acesso.permissoesEdicao, "atender_clientes")) {
    return { acao: "suprimir", motivo: "fora_do_papel" };
  }
  if (TIPOS_DA_EXPEDICAO.has(p.type) && !podeCapacidade(p.acesso.papel, p.acesso.permissoesEdicao, "usar_etiquetas")) {
    return { acao: "suprimir", motivo: "fora_do_papel" };
  }
  if (TIPOS_DO_FINANCEIRO.has(p.type) && !podeCapacidade(p.acesso.papel, p.acesso.permissoesEdicao, "ver_financeiro_privado")) {
    return { acao: "suprimir", motivo: "fora_do_papel" };
  }

  if (TIPOS_DO_ROBO.has(p.type) && !podeCapacidade(p.acesso.papel, p.acesso.permissoesEdicao, "administrar")) {
    return { acao: "suprimir", motivo: "fora_do_papel" };
  }

  /**
   * Não deu pra ler a preferência: não se sabe se a pessoa quer este aviso, nem
   * se está no horário silencioso dela. N09: antes, depois de 3 adiamentos o
   * envio seguia com os PADRÕES (só sem financeiro) — e os padrões têm todas as
   * categorias ligadas e nenhum silêncio, ou seja, ignoravam um opt-out
   * confirmado. Agora adia sempre, com espera crescente, até a preferência
   * voltar ou a validade do push vencer; vencida, a entrega fica `expired` com
   * `motivoAdiado: preferencia_indisponivel` — auditável, e o aviso continua
   * na Central. Entregar melhor nunca vale passar por cima do que a pessoa pediu.
   *
   * "ausente" (nunca configurou) é diferente: aí os padrões SÃO a preferência.
   */
  if (p.leitura.estado === "indisponivel") {
    return { acao: "adiar", motivo: "preferencia_indisponivel", ate: p.agora + esperaPorPreferencia(p.adiamentos) };
  }

  const prefs = p.leitura.prefs;

  /**
   * Agrupar exige aceitar o resumo. Quem ligou "agrupar" mas desligou o resumo
   * ficaria sem NENHUM aviso durante uma rajada (o avulso suprimido e o resumo
   * também) — dois controles que, juntos, calam sem a pessoa ter pedido silêncio.
   * Nesse caso vale o que ela DEIXOU LIGADO: os avisos avulsos.
   */
  const agrupa = prefs.groupFastSales && prefs.toggles.sales_summary;
  if (p.rajada === "individual_agrupada" && agrupa) return { acao: "suprimir", motivo: "agrupada_em_resumo" };
  if (p.rajada === "resumo" && !agrupa) return { acao: "suprimir", motivo: "prefere_individual" };

  // O limiar de alto valor é da pessoa: o mesmo evento vira "venda comum" ou
  // "alto valor" conforme o que ELA configurou — e o toggle checado é o do tipo que ela vê.
  const tipo = p.isSummary ? p.type : tipoEfetivoParaDestinatario(p.payload, prefs);

  const relogio = relogioNoFuso(p.agora, prefs.quietHoursTimezone);
  const avaliacao = avaliarPush(tipo, prefs, relogio, p.isSummary);
  if (!avaliacao.permitido) return { acao: "suprimir", motivo: avaliacao.motivo };

  const nivel = nivelEfetivoDoPush(
    nivelDoDestinatario(p.acesso.papel, p.acesso.permissoesEdicao),
    mostrarValoresNoPush(p.leitura),
  );
  return { acao: "enviar", nivel, tipo };
}
