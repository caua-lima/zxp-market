/**
 * MARGEM SEM OS PRODUTOS EM QUEIMA DE PREÇO.
 *
 * Pedido do dono em 03/11/2026: "excepcionalmente esse começo de mês estamos
 * queimando preço nos açaís" (margem de −28%, girando caixa). A margem do
 * período passa a ser mostrada SEM esses produtos, com o número "contando os
 * açaís" ao lado — a decisão de queimar preço não esconde a saúde do resto.
 *
 * Sem mexer no cálculo base: a rota de métricas já traz, por anúncio, o
 * retorno e o lucro (com ADS, taxa, frete, imposto e CMV). Então
 *   margem sem = (lucro do período − lucro dos tirados) ÷ (retorno − retorno dos tirados).
 * Os custos operacionais (aba Custos) continuam inteiros no "sem": são da
 * empresa, não dos açaís.
 */

/**
 * Quais produtos saem da margem, e desde quando.
 *
 *  - Novembro/2026: os açaís (pedido de 03/11/2026).
 *  - Desde dezembro/2026: o Mate Tostado e Limão — pedido de 06/12/2026:
 *    "estamos queimando preço e estoque". Vale para TODAS as vendas dele, até
 *    alguém fechar o recorte (preencher `ate`). A tela mostra um aviso
 *    lembrando que ele está fora, com a margem contando ele ao lado.
 *
 * Um termo casa quando TODAS as suas palavras aparecem no título, em qualquer
 * ordem ("mate tostado limão" casa com "Erva Mate Trot's Tostado Limão 500g").
 */
export type RecorteDaMargem = { de: string; ate?: string; termos: string[]; rotulo: string; motivo: string };

export const RECORTES_DA_MARGEM: readonly RecorteDaMargem[] = [
  { de: "2026-11", ate: "2026-11", termos: ["açaí"], rotulo: "açaís", motivo: "queima de preço pra girar caixa" },
  { de: "2026-12", termos: ["mate tostado limão"], rotulo: "Mate Tostado e Limão", motivo: "queima de preço e estoque" },
];

export function recortesDoMes(mes: string): RecorteDaMargem[] {
  const m = mes.slice(0, 7);
  return RECORTES_DA_MARGEM.filter((r) => m >= r.de && (!r.ate || m <= r.ate));
}

export function termosPadraoDoMes(mes: string): string[] {
  return recortesDoMes(mes).flatMap((r) => r.termos);
}

/** "Mate Tostado e Limão" / "açaís e Mate Tostado e Limão" — pro rótulo e o aviso da tela. null sem recorte. */
export function rotuloDoRecorte(mes: string): string | null {
  const r = recortesDoMes(mes);
  return r.length ? r.map((x) => x.rotulo).join(" e ") : null;
}

/** O aviso que fica na tela enquanto o recorte vale. */
export function avisoDoRecorte(mes: string): string | null {
  const r = recortesDoMes(mes);
  if (!r.length) return null;
  return r.map((x) => `${x.rotulo} fora da margem (${x.motivo})`).join(" · ");
}

/** Sem acento e em minúsculas: "Açaí", "ACAI" e "açai" são o mesmo termo. */
function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const LIGACOES = new Set(["e", "de", "da", "do", "com"]);

export function ehProdutoTirado(titulo: string, termos: readonly string[]): boolean {
  const t = normalizar(titulo);
  return termos.some((termo) => {
    const palavras = normalizar(termo).split(/\s+/).filter((p) => p && !LIGACOES.has(p));
    return palavras.length > 0 && palavras.every((p) => t.includes(p));
  });
}

/** O recorte em que este produto está neste dia ("2026-12-27"), se estiver em algum. */
export const recorteDoProduto = (titulo: string, dia: string): RecorteDaMargem | null => recortesDoMes(dia).find((r) => ehProdutoTirado(titulo, r.termos)) ?? null;

type Anuncio = { title: string; retorno: number; lucro: number };

export type MargemSemProdutos = {
  /** A margem sem os produtos tirados (null se não sobra retorno). */
  margemSem: number | null;
  lucroSem: number;
  retornoSem: number;
  /** O que saiu: quantos anúncios, quanto de retorno e de lucro, e a margem deles. */
  tirados: { anuncios: number; retorno: number; lucro: number; margem: number | null };
};

/**
 * @returns null quando nenhum anúncio do período bate com os termos — aí não
 *   há o que tirar e a tela mostra a margem normal.
 */
export function margemSemProdutos(
  m: { lucroComCustos: number; totalRetorno: number; anuncios: readonly Anuncio[] },
  termos: readonly string[],
): MargemSemProdutos | null {
  if (termos.length === 0) return null;
  const fora = m.anuncios.filter((a) => ehProdutoTirado(a.title ?? "", termos));
  if (fora.length === 0) return null;
  const retornoFora = fora.reduce((s, a) => s + (a.retorno || 0), 0);
  const lucroFora = fora.reduce((s, a) => s + (a.lucro || 0), 0);
  const retornoSem = m.totalRetorno - retornoFora;
  const lucroSem = m.lucroComCustos - lucroFora;
  return {
    margemSem: retornoSem > 0 ? (lucroSem / retornoSem) * 100 : null,
    lucroSem,
    retornoSem,
    tirados: {
      anuncios: fora.length,
      retorno: retornoFora,
      lucro: lucroFora,
      margem: retornoFora > 0 ? (lucroFora / retornoFora) * 100 : null,
    },
  };
}
