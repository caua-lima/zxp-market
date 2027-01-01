import { simularPreco, type ResultadoSimulacao } from "../preco-simulacao";
import { avisa, type Achado } from "./achado";
import { ROTULO_CANAL, type CanalDoAnuncio } from "./rascunho";

/**
 * Quanto sobra em cada anúncio antes de ele existir.
 *
 * A comissão e o frete vêm do Mercado Livre pro preço, a categoria e o pacote
 * de verdade; custo e imposto vêm do Estoque. A conta é a mesma do resto do app
 * (preco-simulacao.ts), então a margem daqui é a que aparece nos Pedidos depois.
 *
 * Fora da conta, e a tela avisa: Ads, armazenagem do Full e cupom.
 */

/** Regra do dono: anúncio tem que deixar pelo menos 10%. */
export const MARGEM_MINIMA = 10;
/** O anúncio novo nasce com esta margem, porque a promoção vem depois (dono, 01/01/2027). */
export const MARGEM_DO_PRECO_CHEIO = 50;
/** A meta da margem bruta, com a promoção já ligada. */
export const MARGEM_NA_PROMOCAO = 15;
/** Desse preço pra cima o frete grátis deixa de ser opcional no ML. */
export const FRETE_GRATIS_DESDE = 79;
/** "Agências" do Dash é o que o ML chama de xd_drop_off (Mercado Envios Places). */
export const LOGISTICA_DO_CANAL: Record<CanalDoAnuncio, string> = { full: "fulfillment", agencias: "xd_drop_off" };

export type CustosDoCanal = {
  canal: CanalDoAnuncio;
  /** Em reais, pro preço perguntado. */
  comissao: number;
  comissaoPct: number;
  comissaoFixa: number;
  /** O que o vendedor paga de envio. `null` = o ML não informou. */
  frete: number | null;
  /** `null` = produto sem custo cadastrado. */
  custo: number | null;
  impostoPct: number;
  /** De onde veio o custo: nome no Estoque, ou vazio quando foi digitado. */
  produto: string;
};

export const fazerConta = (venda: number, c: CustosDoCanal): ResultadoSimulacao =>
  simularPreco({ preco: venda, comissao: c.comissao, frete: c.frete ?? 0, custo: c.custo ?? 0, impostoPct: c.impostoPct });

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
const porcento = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

export function conferirMargem(venda: number, custos: readonly CustosDoCanal[]): Achado[] {
  return custos.flatMap((c) => {
    const nome = ROTULO_CANAL[c.canal];
    if (c.custo === null) return [avisa(`margem_sem_custo_${c.canal}`, `${nome}: sem o custo do produto não dá pra saber quanto sobra. Escreva o custo ou cadastre o produto no Estoque.`)];
    const conta = fazerConta(venda, c), semFrete = c.frete === null ? " O Mercado Livre não informou o frete, então sobra menos que isso." : "";
    if (conta.lucro < 0) return [avisa(`margem_prejuizo_${c.canal}`, `${nome}: com este preço você perde ${reais(-conta.lucro)} por venda.${semFrete}`)];
    if (conta.margem < MARGEM_MINIMA) return [avisa(`margem_baixa_${c.canal}`, `${nome}: sobram ${reais(conta.lucro)} (${porcento(conta.margem)}). A sua regra é no mínimo ${MARGEM_MINIMA}%.${semFrete}`)];
    return c.frete === null ? [avisa(`margem_sem_frete_${c.canal}`, `${nome}: o Mercado Livre não informou o frete deste pacote. A margem real é menor.`)] : [];
  });
}

/** O preço em que sobra exatamente a margem pedida, com os custos deste ponto. `null` = nenhum preço chega lá. */
export function precoParaSobrar(margem: number, c: CustosDoCanal): number | null {
  if (c.custo === null) return null;
  const resto = 1 - (c.comissaoPct + c.impostoPct + margem) / 100;
  if (resto <= 0.01) return null;
  return Math.ceil(((c.custo + (c.frete ?? 0) + c.comissaoFixa) / resto) * 100) / 100;
}

/** Até que desconto a promoção ainda deixa a margem pedida, em todos os canais. `null` = falta o custo. */
export function descontoQueCabe(venda: number, custos: readonly CustosDoCanal[], margem = MARGEM_NA_PROMOCAO): number | null {
  const pisos = custos.map((c) => precoParaSobrar(margem, c));
  if (!venda || !pisos.length || pisos.some((p) => p === null)) return null;
  return Math.max(0, Math.floor((1 - Math.max(...(pisos as number[])) / venda) * 100));
}

/** Pra cima, terminando em ,90: 34,27 vira 34,90 e 34,95 vira 35,90. */
export function arredondarPreco(v: number): number {
  const inteiro = Math.floor(v), alvo = inteiro + 0.9;
  return Math.round((v <= alvo + 0.001 ? alvo : alvo + 1) * 100) / 100;
}

/**
 * O menor preço que deixa a margem pedida. Começa logo abaixo de R$ 79: dali
 * pra cima o frete muda, então a conta é refeita com o frete do preço achado
 * até os dois combinarem. Cada volta pergunta de novo ao ML, por isso são
 * poucas.
 */
export async function acharPrecoMinimo(margem: number, custosEm: (preco: number) => Promise<CustosDoCanal>): Promise<number | null> {
  let preco = FRETE_GRATIS_DESDE - 0.01;
  for (let volta = 0; volta < 4; volta++) {
    const alvo = precoParaSobrar(margem, await custosEm(preco));
    if (alvo === null) return null;
    if (Math.abs(alvo - preco) <= 0.05) return arredondarPreco(Math.max(alvo, preco));
    preco = alvo;
  }
  return arredondarPreco(preco);
}
