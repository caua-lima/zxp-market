/**
 * Somar uma compra no estoque dos anúncios de agência.
 *
 * Nas agências, o "em casa" é o que o anúncio declara (cada venda desconta
 * sozinha no ML). Dar entrada grava o livro e o custo; sem somar no anúncio, a
 * mercadoria que chegou não está à venda.
 *
 * A conta é "o que está lá AGORA + o que chegou", feita no servidor com a
 * leitura do momento: mandar o número final pronto apagaria as vendas que
 * aconteceram entre abrir a tela e gravar.
 *
 * Puro e autossuficiente (sem `@/`).
 */

/** Maior quantidade que um anúncio recebe por esta tela. */
export const MAXIMO_NO_ANUNCIO = 99_999;

export type PedidoDeEstoque = { mlb: string; quantidade: number } | { mlb: string; somar: number };

const normMlb = (s: unknown) => {
  const up = String(s ?? "").trim().toUpperCase();
  return up ? (up.startsWith("MLB") ? up : `MLB${up}`) : "";
};

/**
 * Lê os itens do pedido. Cada um traz a quantidade FINAL ou quanto SOMAR —
 * os dois juntos é engano, e some da lista em vez de escolher por conta
 * própria. O mesmo anúncio duas vezes também: somaria duas vezes.
 */
export function lerPedidosDeEstoque(itens: unknown, maximo: number): PedidoDeEstoque[] {
  const out: PedidoDeEstoque[] = [];
  const vistos = new Set<string>();
  for (const bruto of Array.isArray(itens) ? itens.slice(0, maximo) : []) {
    const i = (bruto ?? {}) as { mlb?: unknown; quantidade?: unknown; somar?: unknown };
    const mlb = normMlb(i.mlb);
    if (!mlb || vistos.has(mlb)) continue;
    const temSoma = i.somar != null;
    if (temSoma === (i.quantidade != null)) continue;
    const n = Number(temSoma ? i.somar : i.quantidade);
    const valido = temSoma ? Number.isInteger(n) && n > 0 && n <= MAXIMO_NO_ANUNCIO : Number.isFinite(n) && Math.trunc(n) >= 0 && n <= MAXIMO_NO_ANUNCIO;
    if (!valido) continue;
    vistos.add(mlb);
    out.push(temSoma ? { mlb, somar: n } : { mlb, quantidade: Math.trunc(n) });
  }
  return out;
}

/** A quantidade que o anúncio deve ficar, dado o que ele tem agora. */
export function quantidadeFinal(p: PedidoDeEstoque, agora: number): number {
  return "somar" in p ? Math.min(Math.max(agora, 0) + p.somar, MAXIMO_NO_ANUNCIO) : p.quantidade;
}

export type AnuncioDoCadastro = { mlb: string; available: number; logistic: string; poolProprio?: string };
export type EstoqueDeAnuncio = {
  /** Anúncio em que se grava; os sincronizados com ele acompanham no ML. */
  mlb: string;
  /** Os outros anúncios do mesmo estoque. */
  juntos: string[];
  disponivel: number;
};

/** Os estoques de anúncio de agência de um produto: sincronizados contam como um; Full fica de fora. */
export function estoquesDeAgencia(anuncios: readonly AnuncioDoCadastro[]): EstoqueDeAnuncio[] {
  const pools = new Map<string, EstoqueDeAnuncio>();
  for (const a of anuncios) {
    if (a.logistic === "fulfillment") continue;
    const pool = a.poolProprio || a.mlb;
    const e = pools.get(pool);
    if (e) e.juntos.push(a.mlb);
    else pools.set(pool, { mlb: a.mlb, juntos: [], disponivel: a.available });
  }
  return [...pools.values()];
}
