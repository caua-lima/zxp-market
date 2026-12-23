/**
 * TRAVA DE DEVOLUÇÃO — o anúncio de agência não vende o que ainda não chegou.
 *
 * Pedido do dono (29/11/2026): numa venda cancelada depois de enviada, o
 * estoque do anúncio volta a aparecer antes de o pacote chegar; vende-se o que
 * não está em casa (aconteceu com o Abacaxi & Hortelã). A trava:
 *
 *  · registra a quantidade de cada anúncio de agência a cada leitura;
 *  · quando o ML AUMENTA a quantidade sem explicação e há devolução a caminho,
 *    abaixa de volta (só abaixa sozinha; nunca sobe);
 *  · só sobe quando o dono clica "Chegou", com a quantidade que chegou.
 *
 * ─── A CONTA ────────────────────────────────────────────────────────────
 *
 * Pra cada devolução: o que ela pôs de fato no anúncio tem de ser igual ao que
 * o dono confirmou que chegou.
 *     A = quanto o ML repôs sozinho por causa dela (detectado)
 *     B = quanto a trava já tirou
 *     R = quanto a trava pôs no "Chegou"
 *     C = quantas o dono disse que chegaram
 *     falta ajustar = C − (A − B + R)
 * Negativo: tirar do anúncio (automático). Positivo: pôr (só no clique). Se o
 * ML repuser DEPOIS do "Chegou", a conta volta a dar negativo e ele tira.
 *
 * Puro e autossuficiente (sem `@/`).
 */

/** Dias em que um aumento do ML ainda pode ser atribuído a uma devolução. */
export const JANELA_DEVOLUCAO_DIAS = 30;
/** Aumento sem explicação fica guardado este tempo, caso a devolução apareça depois. */
export const GUARDA_SOBRA_MS = 72 * 3600 * 1000;
/**
 * Maior tempo sem ler um anúncio em que a conta ainda vale: é até onde a rodada
 * relê os pedidos. Acima disso faltam vendas e cancelamentos na conta, e uma
 * mudança feita pelo dono poderia passar por devolução.
 */
export const LACUNA_MAXIMA_MS = 3 * 86400000;
/** A leitura anterior ainda serve de base? Se não, a rodada só registra a quantidade de agora. */
export const baseAindaVale = (lidaEm: unknown, agora: number): boolean => Number(lidaEm) > 0 && agora - Number(lidaEm) <= LACUNA_MAXIMA_MS;
/** Folga entre o cancelamento e o aumento que ele pode ter causado. */
export const FOLGA_ANTES_DO_CANCELAMENTO_MS = 2 * 3600 * 1000;

const ENVIADO = new Set(["shipped", "delivered", "not_delivered"]);

export type PedidoDaTrava = {
  orderId: string;
  status?: string | null;
  motivoCancelamento?: string | null;
  shippingStatus?: string | null;
  logisticType?: string | null;
  /** Hora do ML (date_created_ml quando a data foi herdada na separação). */
  criadoEm: string;
  canceladoEm?: string | null;
  daSeparacao?: boolean;
  itens: { mlb: string; quantidade: number }[];
};

const normMlb = (s: unknown) => {
  const up = String(s ?? "").trim().toUpperCase();
  return up ? (up.startsWith("MLB") ? up : `MLB${up}`) : "";
};

/**
 * A venda saiu de casa e vai voltar? Cancelada DEPOIS de enviada (o envio
 * chegou a "shipped"/"delivered"/"not_delivered"), ou devolução de uma entregue.
 * Cancelamento antes do envio NÃO conta (o produto está em casa e o ML repor é
 * certo), nem separação de pacote, nem Full (o estoque é do ML).
 */
export function ehRetornoACaminho(p: PedidoDaTrava, devolucaoAberta = false): boolean {
  if (String(p.logisticType ?? "") === "fulfillment") return false;
  if (String(p.motivoCancelamento ?? "") === "pack_splitted") return false;
  const enviado = ENVIADO.has(String(p.shippingStatus ?? ""));
  if (!enviado) return false;
  return String(p.status ?? "") === "cancelled" || devolucaoAberta;
}

/** Cancelada antes de sair de casa: o ML repor essas unidades é legítimo. */
export function ehCancelamentoAntesDoEnvio(p: PedidoDaTrava): boolean {
  return String(p.status ?? "") === "cancelled"
    && String(p.motivoCancelamento ?? "") !== "pack_splitted"
    && !ENVIADO.has(String(p.shippingStatus ?? ""));
}

const noIntervalo = (iso: string | null | undefined, deMs: number, ateMs: number) => {
  const t = Date.parse(String(iso ?? ""));
  return Number.isFinite(t) && t > deMs && t <= ateMs;
};

/** O que explica a mudança de quantidade de um estoque (um anúncio ou um grupo sincronizado) entre duas leituras. */
export function movimentoDesde(pedidos: readonly PedidoDaTrava[], mlbs: ReadonlySet<string>, deMs: number, ateMs: number): { vendidas: number; liberadas: number } {
  let vendidas = 0;
  let liberadas = 0;
  for (const p of pedidos) {
    const un = p.itens.filter((i) => mlbs.has(normMlb(i.mlb))).reduce((s, i) => s + Math.max(Number(i.quantidade) || 0, 0), 0);
    if (!un) continue;
    // Pedido recriado na separação de pacote não tira nada do anúncio (a compra já tinha tirado).
    if (!p.daSeparacao && noIntervalo(p.criadoEm, deMs, ateMs)) vendidas += un;
    if (ehCancelamentoAntesDoEnvio(p) && noIntervalo(p.canceladoEm, deMs, ateMs)) liberadas += un;
  }
  return { vendidas, liberadas };
}

/** Quanto o anúncio subiu SEM explicação. */
export function aumentoSemExplicacao(e: { antes: number; agora: number; vendidas: number; liberadas: number }): number {
  const esperado = Math.max(e.antes - e.vendidas, 0) + e.liberadas;
  return Math.max(e.agora - esperado, 0);
}

export type Devolucao = {
  id: string;
  orderId: string;
  mlb: string;
  unidades: number;
  /** A, B, R, C — ver o topo do arquivo. */
  repostoPeloML: number;
  tirado: number;
  posto: number;
  chegaram: number;
  canceladaEm: number;
  criadaEm: number;
  encerrada?: boolean;
};

export type Sobra = { qtd: number; em: number };

export function dentroDaJanela(d: Pick<Devolucao, "criadaEm">, agora: number): boolean {
  return agora - d.criadaEm <= JANELA_DEVOLUCAO_DIAS * 86400000;
}

/**
 * Atribui aumentos sem explicação às devoluções (a mais antiga primeiro, até o
 * tamanho de cada uma). `sobras` são aumentos de leituras anteriores que ainda
 * não tinham dono; só valem pra uma devolução se aconteceram depois do
 * cancelamento dela (com folga). Devolve as devoluções atualizadas e o que
 * continua sem dono.
 */
export function atribuirAumentos(
  devolucoes: readonly Devolucao[],
  sobras: readonly Sobra[],
  aumentoNovo: number,
  agora: number,
): { devolucoes: Devolucao[]; sobras: Sobra[] } {
  const pilha: Sobra[] = [...sobras.filter((s) => agora - s.em <= GUARDA_SOBRA_MS && s.qtd > 0).map((s) => ({ ...s }))];
  if (aumentoNovo > 0) pilha.push({ qtd: aumentoNovo, em: agora });
  const saida = devolucoes.map((d) => ({ ...d }));
  for (const d of [...saida].sort((a, b) => a.criadaEm - b.criadaEm)) {
    if (!dentroDaJanela(d, agora)) continue;
    for (const s of pilha) {
      const cabe = d.unidades - d.repostoPeloML;
      if (cabe <= 0) break;
      if (s.qtd <= 0 || s.em < d.canceladaEm - FOLGA_ANTES_DO_CANCELAMENTO_MS) continue;
      const usa = Math.min(cabe, s.qtd);
      d.repostoPeloML += usa;
      s.qtd -= usa;
    }
  }
  return { devolucoes: saida, sobras: pilha.filter((s) => s.qtd > 0) };
}

/** Quanto falta ajustar no anúncio por esta devolução: negativo = tirar, positivo = pôr. */
export function faltaAjustar(d: Pick<Devolucao, "chegaram" | "repostoPeloML" | "tirado" | "posto">): number {
  return d.chegaram - (d.repostoPeloML - d.tirado + d.posto);
}

/** Unidades que ainda não chegaram (o que está "a caminho"). */
export function aCaminho(d: Pick<Devolucao, "unidades" | "chegaram" | "encerrada">): number {
  return d.encerrada ? 0 : Math.max(d.unidades - d.chegaram, 0);
}

/**
 * O que a trava tira SOZINHA de um estoque: a soma do que falta tirar, sem
 * deixar o anúncio abaixo de zero. `porDevolucao` diz quanto de cada uma foi
 * de fato tirado.
 */
export function planejarRetirada(devolucoes: readonly Devolucao[], quantidadeNoAnuncio: number): { novo: number; tirar: number; porDevolucao: Record<string, number> } {
  let disponivel = Math.max(quantidadeNoAnuncio, 0);
  const porDevolucao: Record<string, number> = {};
  for (const d of [...devolucoes].sort((a, b) => a.criadaEm - b.criadaEm)) {
    const falta = faltaAjustar(d);
    if (falta >= 0) continue;
    const usa = Math.min(-falta, disponivel);
    if (usa <= 0) continue;
    porDevolucao[d.id] = usa;
    disponivel -= usa;
  }
  const tirar = Math.max(quantidadeNoAnuncio, 0) - disponivel;
  return { novo: Math.max(quantidadeNoAnuncio, 0) - tirar, tirar, porDevolucao };
}

/** "Chegou N": valida e devolve a devolução com C atualizado. */
export function registrarChegada(d: Devolucao, quantidade: number): Devolucao {
  const falta = d.unidades - d.chegaram;
  if (!Number.isInteger(quantidade) || quantidade <= 0) throw new Error("Informe quantas unidades chegaram.");
  if (quantidade > falta) throw new Error(`Esta devolução só tem ${falta} un a caminho.`);
  return { ...d, chegaram: d.chegaram + quantidade, encerrada: false };
}
