// Tipos compartilhados entre os componentes da aba Ads — extraídos de
// AdsTab.tsx pra não duplicar entre AdsOverview/AdsFunnel/AdsDecisionPanel/
// AdsTable/AdDetailDrawer.

import type { AdRecommendation } from "@/lib/domain/ads";
import type { DecisaoAds } from "@/lib/domain/robo/regras-ads";

// Status da CAMPANHA (não do anúncio no catálogo) — é o que decide se o
// investimento está de fato rodando agora.
export type StatusAnuncio = "ativo" | "pausado" | "sem_campanha" | "config_indisponivel";

export type AdItem = {
  itemId: string; title: string;
  status: StatusAnuncio; campaignId: string; campaignName: string; mlStatus: string;
  clicks: number; prints: number; cost: number;
  directSales: number; directUnits: number;
  adSales: number; adUnits: number;
  /** Vendas atribuidas como o ML conta: direta + assistida. */
  adUnitsAtribuidas: number;
  indirectUnits: number;
  totalSales: number; totalUnits: number;
  lucroAntesAds: number; lucroLiquido: number;
  lucroDiretoAntesAds: number; lucroDiretoLiquido: number;
  /** false = sem venda vinculada no período pra calcular a margem do "direto"
   *  — não é prejuízo real, é falta de dado (ver route.ts). */
  diretoDisponivel: boolean;
  /**
   * Margem antes de ads (fração) do anúncio ou, sem venda própria, do
   * produto. `null` = sem custo/venda pra medir. Base do lucro por campanha.
   */
  margemAntesAds?: number | null;
  /** Todo item vendido tem custo cadastrado — sem isso não há lucro a afirmar. */
  custoDisponivel: boolean;
  dailyBudget: number; roasTarget: number; acosTarget: number;
  /**
   * O investimento deste anúncio fatiado por campanha. Um anúncio pode rodar
   * em mais de uma campanha no mesmo período (inclusive uma já excluída), e
   * só esta fatia bate com o painel do Mercado Ads — ver AdItemFull.campanhas
   * em lib/ml/ads.ts.
   */
  campanhas: AdItemCampanhaUI[];
};

export type AdItemCampanhaUI = {
  campaignId: string;
  campaignName: string;
  clicks: number; prints: number; cost: number;
  /** Receita/unidades atribuídas TOTAIS (direta + assistida) — base do ROAS do painel do ML. */
  sales: number; units: number;
  directSales: number; directUnits: number;
  indirectUnits: number;
  /** Unidades atribuídas (direta + assistida), como o painel conta. */
  vendasAtribuidas?: number | null;
};

export const STATUS_META: Record<StatusAnuncio, { label: string; cor: string; bg: string }> = {
  ativo: { label: "Ativa", cor: "var(--green)", bg: "rgba(var(--success-rgb),.12)" },
  pausado: { label: "Pausada", cor: "var(--warning)", bg: "var(--warning-soft)" },
  sem_campanha: { label: "Sem campanha", cor: "var(--muted)", bg: "rgba(var(--apagado-rgb),.14)" },
  config_indisponivel: { label: "Campanha ?", cor: "var(--warning)", bg: "var(--warning-soft)" },
};

export type Modo = "pub" | "geral" | "log";

/** Uma linha de anúncio já com tudo derivado (break-even, lucro do modo ativo, recomendação) — calculado uma vez só em AdsTab. */
export type LinhaAds = {
  i: AdItem;
  v: number; un: number; r: number; a: number; ctr: number; cpc: number; pctAds: number;
  breakEven: number | null; abaixoDoBreakEven: boolean;
  /**
   * Por que não há equilíbrio — pro "—" da coluna não significar três coisas
   * diferentes. "Custo não cadastrado", "sem venda no período" e "o produto
   * não cobre o próprio custo" pedem ações opostas.
   */
  motivoSemBreakEven: string | null;
  /**
   * ROAS ideal: o mínimo pra sobrar a margem alvo, não só pra empatar
   * (ver calculateTargetRoas). null = o produto não alcança essa margem nem
   * gastando zero em ads — não existe alvo possível.
   */
  roasIdeal: number | null; abaixoDoIdeal: boolean;
  /**
   * Quanto sobraria se o anúncio atingisse o ROAS ideal, mantendo a receita
   * de hoje (ver lucroNoRoas). É o ROAS ideal traduzido em dinheiro — "62,75x"
   * não move ninguém até virar "+R$ 38".
   */
  lucroNoIdeal: number | null;
  /** Ganho sobre o lucro de hoje se o ideal fosse atingido. null = sem base. */
  ganhoNoIdeal: number | null;
  /** Por que não há ROAS ideal — texto pro tooltip no lugar do "—" mudo. */
  motivoSemIdeal: string | null;
  /**
   * ROAS como o painel do Mercado Ads calcula: receita atribuída TOTAL
   * (clique direto + venda assistida) ÷ investido. Difere do `r` acima, que
   * segue o modo escolhido na tela — e é justamente essa diferença de
   * definição que faz o número daqui parecer errado ao lado do ML.
   * null quando não houve investimento.
   */
  roasMlAds: number | null;
  lucroAtual: number | null; margemAtual: number | null;
  reco: AdRecommendation;
  /**
   * Com o robô (Master), a decisão é a dele, e a `reco` antiga não aparece: duas réguas
   * na mesma tela dariam duas ordens. null = o robô ainda não olhou este anúncio.
   */
  robo?: DecisaoAds | null;
};

export const num = (n: number, d = 0): string => n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
/**
 * @deprecated Cortes fixos (3x / 1,5x) pra todo anuncio. O ROAS que faz um
 * anuncio empatar depende da margem do PRODUTO: com margem fina, 3,2x ja
 * queima dinheiro e isto pinta verde. Use corDoRoas (lib/domain/ads-cores),
 * que compara contra o equilibrio da propria linha.
 *
 * Sobrevive so na lista por CAMPANHA, onde nao ha equilibrio por linha pra
 * comparar — e la o proprio texto avisa que a referencia e generica.
 */
export const corRoas = (r: number): string => (r >= 3 ? "var(--green)" : r >= 1.5 ? "var(--yellow)" : "var(--red)");
export const corAcos = (a: number, tem: boolean): string => (!tem ? "var(--muted)" : a <= 25 ? "var(--green)" : a <= 45 ? "var(--yellow)" : "var(--red)");
// Margem de lucro líquido final: verde a partir de 15% (bom pra e-commerce
// com ADS no meio), amarelo entre 0-15% (positivo mas apertado), vermelho
// negativo — mesmos limiares usados no resto do dashboard.
export const corMargem = (m: number): string => (m >= 15 ? "var(--green)" : m >= 0 ? "var(--yellow)" : "var(--red)");
