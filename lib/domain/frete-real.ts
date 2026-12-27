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

/** Os pedidos "limpos" (um anúncio, uma unidade, sozinho no pacote e no envio) → MLB e frete. */
function pedidosLimpos(pedidos: readonly PedidoParaFrete[]): { mlb: string; frete: number; preco: number }[] {
  /**
   * Envio ou pacote usado por mais de um pedido = compra dividida: o frete é de todos.
   * Ter número de pacote não basta para sair: no Full o ML dá um até para a compra de um
   * item só, e tirar todos deixava o Full inteiro sem frete medido (27/12/2026).
   */
  const usos = new Map<string, number>();
  const chaves = (p: PedidoParaFrete) => [["s", p.shipping_id], ["p", p.pack_id]].flatMap(([tipo, v]) => { const id = String(v ?? "").trim(); return id ? [`${tipo}:${id}`] : []; });
  for (const p of pedidos) for (const k of chaves(p)) usos.set(k, (usos.get(k) ?? 0) + 1);
  const out: { mlb: string; frete: number; preco: number }[] = [];
  for (const p of pedidos) {
    if (ehStatusNaoVenda(p.status)) continue;
    if (chaves(p).some((k) => (usos.get(k) ?? 0) > 1)) continue;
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

/** Um preço em que já se vendeu, o frete pago nele, quantas vezes e em que dia. */
export type PontoDeFrete = [preco: number, frete: number, vezes: number, dia?: string];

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
 * Onde o envio muda de valor. O Mercado Livre cobra por faixa de preço: dentro dela o
 * envio de um anúncio não muda, e na virada ele pula (a R$ 78,90 é um, a R$ 79 é outro
 * bem maior). Conferido nos pedidos de dezembro/2026.
 */
export const FAIXAS_DO_ENVIO: readonly number[] = [19, 29, 49, 79, 100, 120, 150, 200];
/** O número da faixa deste preço: 0 é a mais barata. */
export const faixaDoEnvio = (preco: number) => FAIXAS_DO_ENVIO.filter((f) => preco >= f).length;

/** Quantas vendas olhar para trás: o ML às vezes mede o pacote de novo, e o envio antigo deixa de valer. */
const VENDAS_RECENTES = 5;

/**
 * O frete para vender a este preço, pelas vendas mais recentes da mesma faixa: o último
 * valor que se repetiu. null = não vendeu o bastante nessa faixa para afirmar.
 */
export function freteNoPreco(pontos: readonly PontoDeFrete[], preco: number): number | null {
  const faixa = faixaDoEnvio(preco);
  const ultimas = pontos.filter(([p]) => faixaDoEnvio(p) === faixa).sort((a, b) => (b[3] ?? "").localeCompare(a[3] ?? ""))
    .flatMap(([, f, n]) => Array.from({ length: n }, () => f)).slice(0, VENDAS_RECENTES);
  return ultimas.find((f) => ultimas.filter((x) => x === f).length >= 2) ?? null;
}
