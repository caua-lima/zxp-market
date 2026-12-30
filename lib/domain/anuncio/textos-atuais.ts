import type { ParteDoAnuncio } from "./ia";
import { IMAGENS, IMAGENS_DE_OBJECAO } from "./imagens";
import type { Rascunho } from "./rascunho";

/** Como a parte está hoje, pra IA melhorar em cima em vez de começar do zero. */
export function montarTudo(r: Rascunho, parte: ParteDoAnuncio, imagem?: number): string {
  if (parte === "titulos") return [r.titulo, ...r.titulos.filter((t) => t !== r.titulo)].filter(Boolean).map((t) => `- ${t}`).join("\n");
  if (parte === "palavras") return r.modeloLivre || r.palavras.join(" ");
  if (parte === "descricao") return r.descricaoLivre || (r.descricao ? JSON.stringify(r.descricao) : "");
  return IMAGENS.filter((i) => (parte === "objecoes" ? IMAGENS_DE_OBJECAO.includes(i.n) : !imagem || i.n === imagem)).map((i) => `${i.n}. ${i.nome}: ${JSON.stringify(r.imagens[i.n].roteiro)}`).join("\n");
}
