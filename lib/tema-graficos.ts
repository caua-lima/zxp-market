/**
 * Cores dos GRÁFICOS na identidade VAZXPRESS.
 *
 * Chart.js desenha em canvas e não enxerga custom property de CSS: aqui as
 * cores precisam ser literais. Ficam num módulo só (e separadas de
 * lib/marca.ts, que guarda as cores OFICIAIS das marcas), pra que o tema
 * da interface possa mudar sem mexer no desenho do logo.
 *
 * Os valores espelham os tokens de app/globals.css (--vx-*). Mudou lá, muda
 * aqui.
 */
export const GRAFICO = {
  /** Série principal (faturamento): o azul da marca. */
  serie: "#0095F6",
  serieSuave: "rgba(0,149,246,.16)",
  eixo: "#91A9C5", // --vx-texto-3
  grade: "#1C3352", // entre --vx-elevada e --vx-linha: recua atrás dos dados
  fundo: "#0B1930", // --vx-superficie (anel entre fatias do doughnut)
  tooltipFundo: "#112440", // --vx-elevada
  tooltipBorda: "#263D5C", // --vx-linha
  tooltipTitulo: "#F7FBFF", // --vx-texto
  tooltipTexto: "#BDCEE5", // --vx-texto-2
  centroValor: "#F7FBFF",
  centroRotulo: "#91A9C5",
} as const;

/**
 * Composição de custos: uma matiz distinta por fatia (a barra do Dashboard e
 * o doughnut usam ESTE mapa — a cor de cada custo tem que bater nos dois).
 *
 * Ordem = ordem das fatias (cmv, frete, taxas, imposto, ads, operacional).
 * Validada como paleta categórica no fundo escuro (#0B1930 e #071124):
 * banda de luminosidade, croma, separação para daltonismo entre vizinhas
 * (pior ΔE 12,5), visão normal (pior 20,1), contraste ≥ 3:1 — e o par que
 * fecha o anel (operacional ↔ produto) também passa. Rosa/coral ficam de
 * fora (não são da marca) e as cores de status (sucesso, atenção, erro)
 * também: custo não é alerta.
 */
export const CORES_CUSTO = {
  cmv: "#0095F6", // produto — azul da marca, maior bloco
  full: "#D28E05", // frete — ocre
  taxa: "#00A6D2", // taxas do ML — ciano escurecido (o #19CFFF da marca é claro demais pra fatia)
  imp: "#E76624", // imposto — laranja
  ads: "#9887EF", // anúncios — violeta
  op: "#2BA39A", // operacional — verde-azulado
} as const;
