import { ehStatusNaoVenda } from "./venda-status";

/**
 * FRETE REAL DE CADA ANÚNCIO — o que o vendedor pagou de envio, por venda,
 * nos pedidos de verdade.
 *
 * ─── POR QUE ────────────────────────────────────────────────────────────
 *
 * A página de promoções do ML calcula o "Você recebe" com um "Custo de envio
 * do Mercado Livre" que, nos anúncios em que o vendedor OFERECE frete grátis
 * abaixo de R$ 79, não é o que ele paga. Medido em 17/12/2026 no Sertanejo:
 * a página desconta R$ 16,45 de envio; os pedidos reais (e o próprio
 * `shipping_options` da API) cobram R$ 9,15. A margem aparecia 4,6% e era
 * 14%. Nos outros anúncios a página bate com os pedidos (Agências 7,15 × 7,15;
 * Full 2,40 × 2,38; meia 5,65–6,85 × 6,68).
 *
 * A régua aqui é a MEDIANA do frete do vendedor nos pedidos "limpos" — um
 * anúncio, uma unidade, fora de pacote, envio só dele —, porque pacote e
 * quantidade dividem o frete e puxariam o número pra baixo.
 */

export type PedidoParaFrete = {
  status?: unknown;
  pack_id?: unknown;
  shipping_id?: unknown;
  shipping_cost?: unknown;
  items?: { item_id?: unknown; quantity?: unknown; unit_price?: unknown }[] | null;
};

export type FreteReal = { frete: number; pedidos: number };

const normMlb = (s: unknown) => {
  const up = String(s ?? "").trim().toUpperCase();
  return up ? (up.startsWith("MLB") ? up : `MLB${up}`) : "";
};

function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  const x = v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  return Math.round(x * 100) / 100;
}

/** Os pedidos "limpos" (um anúncio, uma unidade, fora de pacote, envio só dele) → MLB e frete. */
function pedidosLimpos(pedidos: readonly PedidoParaFrete[]): { mlb: string; frete: number; preco: number }[] {
  // Envio usado por mais de um pedido = compra dividida: o frete é de todos.
  const usos = new Map<string, number>();
  for (const p of pedidos) {
    const s = String(p.shipping_id ?? "").trim();
    if (s) usos.set(s, (usos.get(s) ?? 0) + 1);
  }
  const out: { mlb: string; frete: number; preco: number }[] = [];
  for (const p of pedidos) {
    if (ehStatusNaoVenda(p.status)) continue;
    if (p.pack_id) continue;
    const envio = String(p.shipping_id ?? "").trim();
    if (envio && (usos.get(envio) ?? 0) > 1) continue;
    if (p.shipping_cost == null || p.shipping_cost === "") continue;
    const frete = Number(p.shipping_cost);
    if (!Number.isFinite(frete) || frete < 0) continue;
    const itens = Array.isArray(p.items) ? p.items : [];
    if (itens.length !== 1 || Number(itens[0]?.quantity ?? 1) !== 1) continue;
    const mlb = normMlb(itens[0]?.item_id);
    if (mlb) out.push({ mlb, frete, preco: Number(itens[0]?.unit_price) || 0 });
  }
  return out;
}

/**
 * Mediana do frete do vendedor por anúncio. Só entra anúncio com pelo menos
 * `minimoPedidos` pedidos limpos — com menos, a mediana é sorte.
 *
 * Anúncio com poucos pedidos herda a mediana do PRODUTO (os pedidos limpos de
 * todos os anúncios dele juntos): o Sertanejo tem três anúncios e um vende
 * pouco. `grupos` é a lista de MLBs de cada produto.
 */
export function freteRealPorAnuncio(
  pedidos: readonly PedidoParaFrete[],
  grupos: readonly (readonly string[])[] = [],
  minimoPedidos = 3,
): Record<string, FreteReal> {
  const porMlb = new Map<string, number[]>();
  for (const { mlb, frete } of pedidosLimpos(pedidos)) {
    const lista = porMlb.get(mlb) ?? [];
    lista.push(frete);
    porMlb.set(mlb, lista);
  }
  const out: Record<string, FreteReal> = {};
  for (const [mlb, lista] of porMlb) {
    if (lista.length >= minimoPedidos) out[mlb] = { frete: mediana(lista), pedidos: lista.length };
  }
  for (const grupo of grupos) {
    const mlbs = [...new Set(grupo.map(normMlb).filter(Boolean))];
    const faltam = mlbs.filter((m) => !out[m]);
    if (!faltam.length) continue;
    const junto = mlbs.flatMap((m) => porMlb.get(m) ?? []);
    if (junto.length < minimoPedidos) continue;
    const r = { frete: mediana(junto), pedidos: junto.length };
    for (const m of faltam) out[m] = r;
  }
  return out;
}

/** Um preço em que já se vendeu, o frete pago nele e quantas vezes. */
export type PontoDeFrete = [preco: number, frete: number, vezes: number];

/** O frete pago em cada preço, por anúncio: numa promoção, o frete muda junto com o preço. */
export function pontosDeFrete(pedidos: readonly PedidoParaFrete[]): Record<string, PontoDeFrete[]> {
  const m = new Map<string, Map<string, PontoDeFrete>>();
  for (const { mlb, frete, preco } of pedidosLimpos(pedidos)) {
    if (!(preco > 0)) continue;
    const doAnuncio = m.get(mlb) ?? new Map<string, PontoDeFrete>(), k = `${preco}|${frete}`;
    doAnuncio.set(k, [preco, frete, (doAnuncio.get(k)?.[2] ?? 0) + 1]);
    m.set(mlb, doAnuncio);
  }
  return Object.fromEntries([...m].map(([mlb, v]) => [mlb, [...v.values()]]));
}

/**
 * O frete para vender a este preço. `real` quando saiu de pelo menos 2 vendas com preço
 * parecido (6%, ou R$ 1 no item barato); senão vem das 3 vendas de preço mais próximo, e
 * é estimativa.
 */
export function freteNoPreco(pontos: readonly PontoDeFrete[], preco: number): { frete: number; real: boolean } | null {
  const abrir = (l: readonly PontoDeFrete[]) => l.flatMap(([, f, n]) => Array.from({ length: n }, () => f));
  const perto = abrir(pontos.filter(([p]) => Math.abs(p - preco) <= Math.max(preco * 0.06, 1)));
  if (perto.length >= 2) return { frete: mediana(perto), real: true };
  const proximos = abrir([...pontos].sort((a, b) => Math.abs(a[0] - preco) - Math.abs(b[0] - preco)));
  return proximos.length >= 3 ? { frete: mediana(proximos.slice(0, 3)), real: false } : null;
}

/** Junta os pontos de vários dias (ou de vários anúncios do mesmo produto). */
export function juntarPontos(listas: readonly (readonly PontoDeFrete[] | undefined)[]): PontoDeFrete[] {
  const m = new Map<string, PontoDeFrete>();
  for (const [preco, frete, n] of listas.flatMap((l) => l ?? [])) {
    const k = `${preco}|${frete}`;
    m.set(k, [preco, frete, (m.get(k)?.[2] ?? 0) + n]);
  }
  return [...m.values()];
}
