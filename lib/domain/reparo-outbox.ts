/**
 * Quando a fila de um push (notification_outbox/{pushId}) pode nascer — N01.
 *
 * ─── O DEFEITO ──────────────────────────────────────────────────────────
 *
 * A limpeza apagava a fila e os destinos 14 dias depois da validade. O
 * produtor que repetia o mesmo evento (marcos reavaliados a cada sync, retry
 * do webhook) recebia `created: false` do evento — a deduplicação do EVENTO
 * funcionava —, mas a fila, ausente, era recriada com `agora` como base: uma
 * validade nova em folha, e o mesmo aviso ia de novo pro mesmo aparelho.
 *
 * "A fila não existe" tinha dois significados misturados: "nunca foi criada"
 * (o primeiro envio falhou antes do lote — tem que recuperar) e "já foi
 * entregue e limpa" (não pode voltar). Esta função separa os dois.
 *
 * ─── AS REGRAS ──────────────────────────────────────────────────────────
 *
 *  1. Fila existe → não cria nada (o publicador segue com a existente).
 *  2. Há LÁPIDE (a limpeza deixou registro de que este push já viveu) →
 *     nunca recria. A lápide não guarda payload nem valor: só identidade,
 *     datas e o resumo da entrega.
 *  3. A validade conta do FATO, não da tentativa: a base é o instante em que
 *     o evento nasceu (quando se sabe). Retry não rejuvenesce. Se a validade
 *     contada do fato já passou, não cria — é o caso do histórico legado
 *     limpo antes de existir lápide: sem prova de que ainda deve sair, não sai.
 *  4. Sem instante do fato (evento recém-criado no mesmo lote, resumo de
 *     rajada), a base é `agora` — o comportamento de sempre.
 */
export type DecisaoDaFila =
  | { acao: "criar"; base: number }
  | { acao: "existia" }
  | { acao: "lapide" }
  | { acao: "vencido"; base: number; expiraEm: number };

export function decidirCriacaoDaFila(entrada: {
  filaExiste: boolean;
  temLapide: boolean;
  /** Quando o evento nasceu (ms). `null` = não se sabe / evento ainda não existe. */
  instanteDoFato: number | null;
  /** Instante agendado do envio (fechamento de rajada); a validade conta a partir dele. */
  entregarApos?: number;
  validadeMs: number;
  agora: number;
}): DecisaoDaFila {
  if (entrada.filaExiste) return { acao: "existia" };
  if (entrada.temLapide) return { acao: "lapide" };
  // Fato no futuro (relógio torto) não ganha prazo extra: o limite é agora.
  const base = entrada.instanteDoFato != null && entrada.instanteDoFato > 0
    ? Math.min(entrada.instanteDoFato, entrada.agora)
    : entrada.agora;
  const inicio = Math.max(base, entrada.entregarApos ?? base);
  const expiraEm = inicio + entrada.validadeMs;
  if (expiraEm <= entrada.agora) return { acao: "vencido", base, expiraEm };
  return { acao: "criar", base };
}

/** Converte o `createdAt` do Firestore (Timestamp, número ou nada) em ms. */
export function instanteEmMs(valor: unknown): number | null {
  if (typeof valor === "number" && Number.isFinite(valor) && valor > 0) return valor;
  if (valor && typeof (valor as { toMillis?: unknown }).toMillis === "function") {
    const ms = (valor as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  return null;
}
