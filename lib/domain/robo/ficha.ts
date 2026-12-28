import type { GrupoDaDecisao } from "./regras-ads";

/** O que a tela mostra numa ficha do robô: campanha, promoção ou produto. `DecisaoAds` cabe aqui. */
export type FichaDoRobo = {
  id: string;
  nome: string;
  /** A ordem, em destaque. */
  titulo: string;
  porque: string;
  /** A regra que decidiu. Vazia = não tem regra, é explicação. */
  regra: string;
  avisos: readonly string[];
  /** O que as mudanças já feitas dizem deste movimento. */
  historico?: readonly string[];
  grupo: GrupoDaDecisao;
};
