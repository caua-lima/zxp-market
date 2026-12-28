/**
 * O DIÁRIO DO ADS: um dia por vez, quanto cada campanha gastou e vendeu pelo clique, quanto
 * cada anúncio vendeu no total e a que preço ele estava. É daqui que sai o antes e depois de
 * cada mexida (lib/domain/robo/historico.ts).
 *
 * O Mercado Livre só devolve 90 dias de Ads: o que não é guardado some. Listas em vez de
 * objetos porque são meses de loja num punhado de documentos, lidos juntos.
 *
 * Puro: quem lê o Mercado Livre e guarda é lib/ml/ads-diario.ts.
 */
import type { MetricasCampanha } from "../ads-metricas-campanha";
import { hojeNaOperacao, somarDias } from "../periodos";
import type { AnuncioSnapshot } from "../snapshot-diff";
import { diasEntre } from "./regras-ads";

export type DiaDoAds = {
  /** Quando foi lido. */
  em: number;
  /** Por campanha: gasto, cliques, impressões, venda direta, unidades diretas, venda atribuída, unidades atribuídas. */
  c: Record<string, number[]>;
  /** Por anúncio dentro do Ads: campanha, gasto, venda direta. */
  a: Record<string, [string, number, number]>;
  /**
   * Por anúncio vendido: receita, lucro antes do Ads, unidades, produto do Estoque ("" = sem custo,
   * então o lucro não vale) e a tarifa do ML em reais, sem cupom. É nela que o ML paga a parte dele
   * numa promoção. Sem a tarifa, o dia foi guardado antes de ela existir aqui; null = não deu para saber.
   */
  v: Record<string, [number, number, number, string, (number | null)?]>;
  /** A foto da manhã de cada anúncio: preço, em promoção (1/0), estoque, no ar (1/0). */
  f: Record<string, [number, number, number, number]>;
  /** O ML não entrega mais o Ads deste dia (passou dos 90). A venda e o preço valem. */
  semAds?: true;
  /** Pedidos do dia sem o frete gravado: o lucro deles está um pouco acima do certo. */
  semFrete?: number;
};

/** Um dia do Ads como o ML entrega. */
export type DiaDasCampanhas = {
  campanhas: ({ id: string; nome: string } & MetricasCampanha)[];
  /** Em qual campanha cada anúncio rodou. */
  anuncios: { itemId: string; campaignId: string; cost: number; directSales: number }[];
};
export type VendaNoDia = { mlb: string; produtoId: string | null; receita: number; lucro: number; unidades: number; tarifa: number };

/** O ML guarda métrica de Ads por 90 dias. A folga é para ele não recusar por poucas horas. */
export const DIAS_DO_ML = 90, FOLGA_DO_ML = 5;
/** Com quantos dias de idade um dia é relido: ontem ainda entra venda, e cancelamento e devolução chegam depois. */
export const RELEITURAS: readonly number[] = [1, 2, 4, 15];

const centavos = (v: number) => Math.round(v * 100) / 100 || 0;

/** Falta ler este dia, ou ele já mudou desde a última leitura? O dia de hoje nunca entra: ainda está no meio. */
export function precisaLer(dia: string, hoje: string, guardado: Pick<DiaDoAds, "em"> | undefined): boolean {
  if (dia >= hoje) return false;
  if (!guardado) return true;
  const quando = diasEntre(dia, hojeNaOperacao(guardado.em)), idade = diasEntre(dia, hoje);
  return RELEITURAS.some((d) => idade >= d && quando < d);
}

/** Os dias de `de` até ontem em que `falta` é verdade, do mais novo para o mais antigo, em sequências seguidas de até `tamanho`. */
export function emBlocos(de: string, hoje: string, falta: (dia: string) => boolean, tamanho = 7): string[][] {
  const blocos: string[][] = [];
  for (let dia = somarDias(hoje, -1); dia >= de; dia = somarDias(dia, -1)) {
    if (!falta(dia)) continue;
    const ultimo = blocos.at(-1);
    if (ultimo && ultimo.length < tamanho && ultimo[0] === somarDias(dia, 1)) ultimo.unshift(dia);
    else blocos.push([dia]);
  }
  return blocos;
}
export const blocosQueFaltam = (de: string, hoje: string, guardados: Readonly<Record<string, Pick<DiaDoAds, "em">>>, tamanho?: number) => emBlocos(de, hoje, (dia) => precisaLer(dia, hoje, guardados[dia]), tamanho);

/** O dia tem venda guardada sem a tarifa: é de antes de 28/12/2026. */
export const semTarifa = (d: DiaDoAds | undefined) => Object.values(d?.v ?? {}).some((v) => v[4] === undefined);

/**
 * Põe a tarifa nas vendas de um dia já guardado. Vai pela fatia da venda, e não pelo valor: um
 * pedido cancelado depois tira venda dos dois lados, e a fatia continua a mesma. O Ads não é
 * relido, porque de dia velho o Mercado Livre já não entrega.
 */
export function comTarifas(d: DiaDoAds, vendas: readonly Pick<VendaNoDia, "mlb" | "receita" | "tarifa">[]): DiaDoAds {
  const v: DiaDoAds["v"] = {};
  for (const [mlb, x] of Object.entries(d.v)) {
    const delas = vendas.filter((y) => y.mlb === mlb), receita = delas.reduce((s, y) => s + y.receita, 0), tarifa = delas.reduce((s, y) => s + y.tarifa, 0);
    v[mlb] = [x[0], x[1], x[2], x[3], receita > 0 ? centavos((tarifa / receita) * x[0]) : null];
  }
  return { ...d, v };
}

export function montarDia(d: { em: number; ads: DiaDasCampanhas | null; vendas: readonly VendaNoDia[]; fotos: readonly AnuncioSnapshot[]; semFrete?: number }): DiaDoAds {
  const v: DiaDoAds["v"] = {};
  for (const x of d.vendas) {
    const [receita, lucro, unidades, produto, tarifa] = v[x.mlb] ?? [0, 0, 0, x.produtoId ?? "", 0];
    // Uma venda sem custo estraga o lucro do anúncio inteiro naquele dia: melhor não ter do que inflar.
    v[x.mlb] = [centavos(receita + x.receita), centavos(lucro + x.lucro), unidades + x.unidades, x.produtoId == null ? "" : produto, centavos((tarifa ?? 0) + x.tarifa)];
  }
  return {
    em: d.em,
    // Campanha parada não ocupa lugar: não ter a linha é o mesmo que zero.
    c: Object.fromEntries((d.ads?.campanhas ?? []).filter((c) => c.cost || c.prints || c.receitaAtribuida || c.receitaDireta)
      .map((c) => [c.id, [centavos(c.cost), c.clicks, c.prints, centavos(c.receitaDireta), c.vendasDiretas ?? 0, centavos(c.receitaAtribuida), c.vendasAtribuidas ?? 0]])),
    a: Object.fromEntries((d.ads?.anuncios ?? []).filter((a) => a.cost || a.directSales).map((a) => [a.itemId, [a.campaignId, centavos(a.cost), centavos(a.directSales)]])),
    v,
    f: Object.fromEntries(d.fotos.map((x) => [x.mlb, [centavos(x.preco), x.emPromocao ? 1 : 0, x.disponivel, x.status === "active" ? 1 : 0]])),
    ...(d.ads ? {} : { semAds: true as const }), ...(d.semFrete ? { semFrete: d.semFrete } : {}),
  };
}

/** Os meses ("2026-10") que cobrem o período. */
export function mesesDe(de: string, ate: string): string[] {
  const meses: string[] = [];
  for (let m = de.slice(0, 7); m <= ate.slice(0, 7); m = somarDias(`${m}-28`, 7).slice(0, 7)) meses.push(m);
  return meses;
}
