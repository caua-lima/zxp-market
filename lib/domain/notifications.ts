// ── Central de eventos de notificação ────────────────────────────
// Modelo único de "evento" (venda, cancelamento, devolução, alerta de
// sincronização) que alimenta três canais: push nativo, toast de foreground
// e a Central de Notificações. O evento persistido no Firestore é a fonte de
// verdade — push é só um canal de ENTREGA dele, pode falhar sem perder o
// registro (ver lib/notification-events.ts).
//
// Tudo neste arquivo é puro (sem Firestore/rede) de propósito: dá pra testar
// a classificação e o texto de cada regra sem precisar de um pedido real.

export type NotificationEventType =
  | "sale_paid"
  | "sale_high_value"
  | "sale_low_margin"
  | "sale_negative_margin"
  | "sale_cancelled"
  | "return_opened"
  | "return_completed"
  | "sync_warning"
  | "task_assigned"
  /** Lembrete de PRAZO de tarefa — antes saía como "task_assigned", e a Central não distinguia "te atribuíram" de "vence hoje". */
  | "task_due"
  /** Quem executa concluiu ou travou (vai pra quem criou); quem criou respondeu (vai pra quem executa). */
  | "task_done"
  | "task_blocked"
  | "task_unblocked"
  | "stock_low"
  /** O ML abriu data pra agendar um envio pro Full que estava sem agenda (vigia em lib/ml/vigia-agenda-full.ts). */
  | "full_agenda"
  /** "Ainda sem data": sinal discreto de que a vigia do Full está viva (a cada ~5 min, um substitui o outro). */
  | "full_agenda_status"
  /** O Full começou a dar entrada num envio, ou liberou mais produtos: hora de ativar as promoções. */
  | "full_entrada"
  /** Conquista: meta de faturamento batida, subida de nível no ML. */
  | "milestone"
  /** Pergunta nova de comprador num anúncio (tópico `questions` do ML). Direcionado a quem pode atender. */
  | "question_new"
  /** Mensagem pós-venda nova de comprador (tópico `messages` do ML). Direcionado a quem pode atender. */
  | "message_new"
  /**
   * Pedido de AGÊNCIA pago depois do início da separação (8h) que o ML manda
   * despachar HOJE: a etiqueta dele não estava no lote impresso. Ver
   * lib/domain/pedido-pra-hoje.ts. Direcionado a quem usa Etiquetas.
   */
  | "order_same_day"
  /** A equipe terminou de montar um anúncio (aba Criar anúncio). Direcionado a quem pode publicar. */
  | "listing_ready"
  /** Conta a pagar vencendo: 3 dias antes e no dia (lib/financeiro/lembretes.ts). Direcionado só ao dono. */
  | "bill_due"
  /** Alguém fez ao robô uma pergunta que ele não sabe. Direcionado a quem ensina o robô (lib/robo/saber.ts). */
  | "robot_question"
  /** O dono respondeu a pergunta. Direcionado só a quem perguntou. */
  | "robot_answer"
  /** Quem está aprendendo mudou uma campanha do Ads pelo Dash. Direcionado só ao dono (lib/robo/avisar.ts). */
  | "ads_changed"
  /** Push de teste: conteúdo sintético, só do próprio aparelho, com selo TESTE. Nunca é um aviso operacional. */
  | "test"
  | "system";

export type NotificationEventSeverity = "success" | "info" | "warning" | "danger";

/** A partir de que valor bruto uma venda é "alto valor" — ver classifySale(). */
export const HIGH_VALUE_SALE_THRESHOLD = 250;

/** Margem % abaixo da qual uma venda com lucro positivo já é "em atenção", quando a meta do mês não está disponível. */
export const DEFAULT_LOW_MARGIN_THRESHOLD = 8;

export type NotificationEvent = {
  id: string;
  type: NotificationEventType;
  severity: NotificationEventSeverity;
  entityType: "order" | "return" | "task" | "system" | "question" | "conversation" | "listing" | "bill";
  entityId: string;
  /** Chave estável de deduplicação, ex.: "sale_paid:2000123456". Também é o id do documento — reaproveita a garantia de unicidade do próprio Firestore. */
  dedupeKey: string;
  title: string;
  body: string;
  accountId?: string;
  orderId?: string;
  orderExternalId?: string;
  /** Pergunta do ML (question_new) — abre a pergunta na aba Atendimento. */
  questionId?: string;
  /** Conversa pós-venda (message_new): o pack, ou o pedido quando não há pack. */
  packId?: string;
  /** Pedido que caiu pra hoje (order_same_day): o limite de despacho do ML, em ms. */
  prazoDeDespacho?: number;
  productName?: string;
  productCount?: number;
  quantity?: number;
  /** Um item por produto distinto do pedido (nome + quantidade) — usado pelo "ver itens" da Central quando productCount > 1. */
  itens?: { title: string; quantity: number }[];
  grossAmount?: number;
  returnAmount?: number;
  estimatedProfit?: number;
  estimatedMargin?: number;
  financialState: "estimated" | "confirmed" | "unavailable";
  deepLink: string;
  createdAt: unknown; // FieldValue.serverTimestamp() na escrita, Timestamp na leitura
  /**
   * Quem pode ver este evento, quando ele é DIRECIONADO (tarefa, lembrete, teste). Ausente = do time.
   * Eventos direcionados vivem no feed da própria pessoa (notification_feed/{email}/itens), não nas
   * coleções compartilhadas: filtrar no React não é privacidade, as regras é que decidem quem lê.
   */
  audiencia?: string[];
  /**
   * Quando o FATO aconteceu e quando o sistema o viu (N03). Ausente em eventos
   * antigos. `certeza` diz o quanto se sabe do horário: "exata" (veio da origem),
   * "janela" (entre duas avaliações, ex.: marco) ou "desconhecida" — nunca se
   * fabrica um `ocorreuEm` igual a agora. `historico` = registrado sem push,
   * porque já não era recente quando foi descoberto.
   */
  tempo?: {
    ocorreuEm?: number | null;
    ocorreuDepoisDe?: number | null;
    detectadoEm: number;
    certeza: "exata" | "janela" | "desconhecida";
    historico?: boolean;
  };
  /** email -> timestamp (ms) de quando cada pessoa leu/dispensou. */
  readBy?: Record<string, number>;
  dismissedBy?: Record<string, number>;
  delivery?: {
    pushAttemptedAt?: unknown;
    /** Quando o provedor (FCM) ACEITOU a primeira mensagem. Não é "exibido no aparelho". */
    acceptedByProviderAt?: unknown;
    /** Nome antigo do campo acima, em eventos anteriores ao outbox — mesma coisa, nome enganoso. */
    pushDeliveredAt?: unknown;
    pushError?: string;
    /** Situação dos destinos (ver lib/domain/entrega-destino). */
    resumo?: {
      total: number; aceitos: number; pendentes: number; suprimidos: number; expirados: number; falhas: number;
      concluido: boolean; atualizadoEm: number;
    };
  };
};

export type SalePushPayload = {
  eventId: string;
  type: NotificationEventType;
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag: string;
  orderId?: string;
  deepLink: string;
  productName?: string;
  grossAmount?: string;
  estimatedProfit?: string;
  estimatedMargin?: string;
  financialState?: "estimated" | "confirmed" | "unavailable";
  /**
   * Itens do pedido (nome + quantidade), serializados em JSON — o payload
   * `data` do FCM só aceita string (ver serializarPayload em lib/push-send.ts).
   * Só o toast de foreground consome isto; a Central lê o array direto do
   * evento persistido (NotificationEvent.itens), sem passar por aqui.
   */
  itensJson?: string;
  /**
   * Quantas vendas este push RESUME, quando é um resumo agrupado. Existe pra a
   * versão sem financeiro dizer "N novas vendas" — o texto pronto traz o
   * faturamento da janela e não pode ser reaproveitado. Não vai no `data` do
   * FCM: só o servidor usa, ao projetar o payload por destinatário.
   */
  resumoCount?: number;
  timestamp: string;
};

function fmtBRL(v: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

/** deepLink pra abrir Pedidos já com o drawer daquele pedido — ver app/page.tsx (?tab=&order=). */
export function buildOrderDeepLink(orderId: string): string {
  return `/?tab=pedidos&order=${encodeURIComponent(orderId)}`;
}

/** deepLink pra abrir Tarefas já com o modal daquela tarefa — ver app/page.tsx (?tab=&task=). */
export function buildTaskDeepLink(taskId: string): string {
  return `/?tab=tarefas&task=${encodeURIComponent(taskId)}`;
}

export type SaleFinanceInput = {
  grossAmount: number;
  estimatedProfit: number | null; // null = indisponível (case 5 do spec)
  estimatedMargin: number | null; // %, null junto com estimatedProfit
  /** Meta de margem do mês, se configurada — vira o limiar de "margem em atenção" no lugar do DEFAULT_LOW_MARGIN_THRESHOLD fixo. */
  metaMargem: number | null;
};

/**
 * Prioridade da classificação: primeiro os que exigem ATENÇÃO de verdade
 * (prejuízo, depois margem baixa), só então a celebração de alto valor — uma
 * venda de R$ 500 com prejuízo NÃO deve virar "Venda de alto valor", isso
 * esconderia o problema atrás de uma comemoração. Dado indisponível vem
 * antes de tudo: sem número, não dá pra classificar por valor/margem.
 */
export function classifySale(input: SaleFinanceInput): { type: NotificationEventType; severity: NotificationEventSeverity } {
  if (input.estimatedProfit == null || input.estimatedMargin == null) {
    return { type: "sale_paid", severity: "info" };
  }
  if (input.estimatedProfit < 0) {
    return { type: "sale_negative_margin", severity: "danger" };
  }
  const limiarMargem = input.metaMargem ?? DEFAULT_LOW_MARGIN_THRESHOLD;
  if (input.estimatedMargin < limiarMargem) {
    return { type: "sale_low_margin", severity: "warning" };
  }
  if (input.grossAmount >= HIGH_VALUE_SALE_THRESHOLD) {
    return { type: "sale_high_value", severity: "success" };
  }
  return { type: "sale_paid", severity: "success" };
}

export type SaleContentInput = SaleFinanceInput & {
  type: NotificationEventType;
  /** Item do pedido sem produto cadastrado — o CMV entra como zero. */
  semCadastro?: boolean;
  /** Frete do vendedor ainda não publicado pelo ML — a margem sairia inflada. */
  freteDesconhecido?: boolean;
  /** Nome do primeiro/principal produto do pedido. */
  productName: string;
  /** Quantos itens DISTINTOS tem o pedido — 1 = só o produto principal; 2+ nomeia os produtos (ver buildSaleContent). */
  itemCount: number;
  /** Nome de cada item distinto, na ordem do pedido — usado só quando itemCount > 1. */
  itens?: { title: string; quantity: number }[];
};

export type SaleContent = { title: string; body: string };

/**
 * Título e corpo do push/evento — a MESMA regra de texto documentada no
 * spec, num lugar só, pra webhook e teste de cenário (Fase 9 do painel de
 * testes) usarem exatamente o mesmo resultado.
 */
/**
 * Nome a exibir pro pedido — 1 item usa o nome do produto; 2+ nomeia quem
 * são, em vez do genérico "N itens no pedido" que não dizia nada até você
 * abrir o pedido pra descobrir. 2 itens: os dois nomes. 3+: o primeiro + "e
 * outros N", porque listar tudo no título estoura a notificação nativa (o SO
 * corta o texto sem aviso). O detalhe completo (nome × quantidade de cada
 * item) fica disponível no "ver itens" do toast e da Central — ver
 * SaleNotificationToast.tsx e NotificationCenter.tsx.
 */
function nomeDoPedido(input: SaleContentInput): string {
  if (input.itemCount <= 1) return input.productName || "Produto";
  const nomes = (input.itens ?? []).map((i) => i.title).filter(Boolean);
  if (nomes.length === 0) return `${input.itemCount} itens no pedido`; // sem detalhe — fallback antigo
  if (nomes.length === 1) return nomes[0];
  if (nomes.length === 2) return `${nomes[0]} e ${nomes[1]}`;
  return `${nomes[0]} e outros ${nomes.length - 1}`;
}

/** Os dois títulos "padrão" de venda saudável. Personalizar por limiar de alto valor troca um pelo outro (ver personalizacao-push). */
export const TITULO_VENDA_PADRAO = "Nova venda confirmada";
export const TITULO_ALTO_VALOR = "Venda de alto valor";

export function buildSaleContent(input: SaleContentInput): SaleContent {
  const produto = nomeDoPedido(input);
  const valor = fmtBRL(input.grossAmount);

  switch (input.type) {
    case "sale_high_value":
      return { title: TITULO_ALTO_VALOR, body: `${valor} · ${produto}` };
    case "sale_low_margin":
      return {
        title: "Venda confirmada · margem em atenção",
        body: `${produto} · margem estimada ${(input.estimatedMargin ?? 0).toFixed(1)}%`,
      };
    case "sale_negative_margin":
      return {
        title: "Venda confirmada · revisar margem",
        body: `${produto} · prejuízo estimado de ${fmtBRL(Math.abs(input.estimatedProfit ?? 0))}`,
      };
    case "sale_paid":
    default:
      if (input.estimatedProfit == null) {
        /**
         * "Em atualização" soava temporário e não dizia o que fazer. Quando a
         * causa é produto sem cadastro, o número não vai chegar sozinho: o
         * custo entra como ZERO e o lucro do dia fica inflado até alguém
         * cadastrar o SKU. Vale dizer isso na hora, que é quando dá pra
         * corrigir barato.
         */
        if (input.semCadastro) {
          return {
            title: "Venda de produto sem cadastro",
            body: `${produto} · ${valor} — sem custo cadastrado, o lucro está inflado`,
          };
        }
        /**
         * Frete pendente tem cara de "em atualização", mas dizer QUAL dado
         * falta muda o que o usuário faz: sem cadastro ele age agora, sem
         * frete ele só espera. Antes os dois casos saíam com o mesmo texto —
         * e o de frete nem chegava aqui, porque frete ausente virava zero e a
         * margem era anunciada inflada.
         */
        if (input.freteDesconhecido) {
          return {
            title: "Nova venda confirmada",
            body: `${produto} · ${valor} — margem sai quando o ML publicar o frete`,
          };
        }
        return { title: "Nova venda confirmada", body: `${produto} · cálculo financeiro em atualização` };
      }
      return { title: TITULO_VENDA_PADRAO, body: `${produto} · ${valor}` };
  }
}

export function buildCancelContent(productName: string, itemCount: number, impactValue: number): SaleContent {
  const produto = itemCount > 1 ? `${itemCount} itens no pedido` : productName || "Produto";
  return { title: "Pedido cancelado", body: `${produto} · impacto de ${fmtBRL(Math.abs(impactValue))}` };
}

export function buildReturnCompletedContent(productName: string, itemCount: number): SaleContent {
  const produto = itemCount > 1 ? `${itemCount} itens no pedido` : productName || "Produto";
  return { title: "Devolução concluída", body: `${produto} · venda revertida` };
}

const PRIORITY_LABEL: Record<string, string> = { critica: "crítica", alta: "alta", media: "média", baixa: "baixa" };

/**
 * Tarefa atribuída a alguém — diferente de venda, isto vai só pra UMA pessoa
 * (quem recebeu a tarefa), não pro time todo. Severity "warning" pra
 * prioridade alta/crítica (chama mais atenção na Central/toast), "info" pro
 * resto — não é um alerta financeiro, só precisa ser notado.
 */
export function buildTaskAssignedContent(title: string, priority: string, dueDate?: string): SaleContent {
  const label = PRIORITY_LABEL[priority] ?? priority;
  const prazo = dueDate ? ` · prazo ${dueDate.split("-").reverse().join("/")}` : "";
  return { title: "Nova tarefa atribuída a você", body: `${title} · prioridade ${label}${prazo}` };
}

export function taskAssignedSeverity(priority: string): NotificationEventSeverity {
  return priority === "critica" || priority === "alta" ? "warning" : "info";
}

/**
 * Resumo de uma rajada de vendas (anti-spam) — ver lib/domain/janela-de-vendas.
 *
 * Relata a RAJADA, não "novas vendas": as primeiras já foram avisadas uma a
 * uma, e chamá-las de novas contaria a mesma venda duas vezes.
 */
export function buildGroupedSalesContent(count: number, totalGross: number, windowMinutes: number): SaleContent {
  return {
    title: `${count} vendas confirmadas em ${windowMinutes} min`,
    body: `${fmtBRL(totalGross)} em pedidos nesta rajada`,
  };
}

/**
 * O corpo do evento, com o valor bruto anexado — SÓ quando `body` ainda não
 * menciona esse mesmo valor.
 *
 * A maioria dos `body` acima (sale_high_value, sale_paid, sem cadastro, frete
 * desconhecido, rajada) já embute `fmtBRL(grossAmount)` no próprio texto —
 * é assim que a pessoa lê "R$ 19,30 · Produto X" na notificação. A Central
 * (`NotificationCenter.tsx`) guardava `grossAmount` separado (outros
 * consumidores do evento usam) e anexava de novo incondicionalmente: pra
 * quem já tinha o valor no corpo, virava "R$ 19,30 · Produto X · R$ 19,30"
 * (achado S29 da auditoria SaaS, visto ao vivo). Casos como sale_low_margin
 * (só mostra a margem %) continuam ganhando o valor anexado, porque ali ele
 * não aparece em nenhum outro lugar do texto.
 */
export function corpoComValor(body: string, grossAmount: number | undefined): string {
  if (grossAmount == null) return body;
  const valor = fmtBRL(grossAmount);
  return body.includes(valor) ? body : `${body} · ${valor}`;
}

export const NOTIFICATION_TYPE_META: Record<
  NotificationEventType,
  { label: string; severity: NotificationEventSeverity; group: "vendas" | "conquistas" | "alertas" | "atendimento" | "sistema" }
> = {
  sale_paid: { label: "Venda confirmada", severity: "success", group: "vendas" },
  sale_high_value: { label: "Venda de alto valor", severity: "success", group: "vendas" },
  sale_low_margin: { label: "Margem em atenção", severity: "warning", group: "alertas" },
  sale_negative_margin: { label: "Margem negativa", severity: "danger", group: "alertas" },
  sale_cancelled: { label: "Cancelamento", severity: "warning", group: "alertas" },
  return_opened: { label: "Devolução aberta", severity: "warning", group: "alertas" },
  return_completed: { label: "Devolução concluída", severity: "warning", group: "alertas" },
  sync_warning: { label: "Aviso de sincronização", severity: "warning", group: "sistema" },
  task_assigned: { label: "Tarefa atribuída", severity: "info", group: "alertas" },
  task_due: { label: "Prazo de tarefa", severity: "warning", group: "alertas" },
  task_done: { label: "Tarefa concluída", severity: "success", group: "alertas" },
  task_blocked: { label: "Tarefa travada", severity: "warning", group: "alertas" },
  task_unblocked: { label: "Tarefa liberada", severity: "info", group: "alertas" },
  test: { label: "Teste", severity: "info", group: "sistema" },
  stock_low: { label: "Full no mínimo (agendar coleta)", severity: "warning", group: "alertas" },
  full_agenda: { label: "Agenda do Full liberada", severity: "success", group: "alertas" },
  full_entrada: { label: "Entrada de estoque no Full", severity: "success", group: "alertas" },
  full_agenda_status: { label: "Vigia do Full: ainda sem data", severity: "info", group: "sistema" },
  /**
   * Conquista tem tipo próprio, e não "system", porque as duas coisas pedem
   * tratamento oposto: aviso de sistema é ruído técnico que o usuário
   * eventualmente silencia, e comemoração é a única notificação boa que ele
   * recebe. Enviadas no mesmo balde, desligar o ruído desligava a festa.
   */
  milestone: { label: "Conquista", severity: "success", group: "conquistas" },
  question_new: { label: "Pergunta de comprador", severity: "info", group: "atendimento" },
  message_new: { label: "Mensagem pós-venda", severity: "info", group: "atendimento" },
  order_same_day: { label: "Pedido caiu pra hoje", severity: "warning", group: "alertas" },
  bill_due: { label: "Conta a pagar", severity: "warning", group: "alertas" },
  listing_ready: { label: "Anúncio pronto pra publicar", severity: "info", group: "alertas" },
  robot_question: { label: "Dúvida para você responder", severity: "info", group: "alertas" },
  robot_answer: { label: "Resposta da sua dúvida", severity: "info", group: "alertas" },
  ads_changed: { label: "Mudança no Ads", severity: "info", group: "alertas" },
  system: { label: "Sistema", severity: "info", group: "sistema" },
};
