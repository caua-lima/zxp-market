/**
 * Cores dos GRÁFICOS no tema tropical.
 *
 * Chart.js desenha em canvas e não enxerga custom property de CSS: aqui as
 * cores precisam ser literais. Ficam num módulo só (e separadas de
 * lib/marca.ts, que guarda as cores OFICIAIS do símbolo ZXP), pra que o tema
 * da interface possa mudar sem mexer no desenho do logo.
 *
 * Os valores espelham os tokens de app/globals.css (--tp-*). Mudou lá, muda
 * aqui.
 */
export const GRAFICO = {
  /** Série principal (faturamento). */
  serie: "#FF2985",
  serieSuave: "rgba(255,41,133,.14)",
  eixo: "#C3B2D3",
  grade: "#3A2352",
  fundo: "#0B0314",
  tooltipFundo: "#241039",
  tooltipBorda: "#55387A",
  tooltipTitulo: "#FFF8FC",
  tooltipTexto: "#C3B2D3",
  centroValor: "#FFF8FC",
  centroRotulo: "#C3B2D3",
} as const;

/**
 * Composição de custos: uma matiz distinta por fatia (a barra do Dashboard e
 * o doughnut usam ESTE mapa — a cor de cada custo tem que bater nos dois).
 */
export const CORES_CUSTO = {
  cmv: "#FF2985", // produto — rosa da assinatura, maior bloco
  full: "#A9BBFF", // frete — azul informação
  taxa: "#FF7B39", // taxas do ML — coral
  imp: "#C3B2D3", // imposto — lavanda apagada
  ads: "#C39BFF", // anúncios — violeta
  op: "#FFD166", // operacional — sol
} as const;
