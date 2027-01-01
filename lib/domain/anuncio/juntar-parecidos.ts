import type { FonteDeDados } from "./achar-dados";
import { juntarSugestoes } from "./dados";
import { respostaPronta, sugerirPelaFicha } from "./ficha-de-parecidos";
import { gtinValido, type FichaDaCategoria } from "./ficha";
import type { PedidoDeMudanca } from "./juntar";
import { jaPesquisou } from "./pesquisa-da-ficha";
import type { Rascunho } from "./rascunho";

/** O que se procura no Mercado Livre, e a marca de que já se procurou isto. */
export function buscaDeParecidos(r: Pick<Rascunho, "produto" | "codigo">): { nome: string; gtin: string; chave: string } {
  const nome = r.produto.nome.replace(/\s+/g, " ").trim(), gtin = gtinValido(r.codigo.gtin) ? r.codigo.gtin : "";
  return { nome, gtin, chave: [nome, gtin].filter(Boolean).join(" | ") };
}

/**
 * As fichas dos parecidos viram sugestão. A da busca de antes que ninguém confirmou sai:
 * com o código de barras a de agora é a exata. A da internet custou uma pesquisa: fica, se
 * o nome ainda é o mesmo.
 */
export function juntarParecidos(r: Rascunho, ficha: FichaDaCategoria, fontes: readonly FonteDeDados[]): PedidoDeMudanca {
  const { nome, chave } = buscaDeParecidos(r), dados = r.dados.filter((d) => !respostaPronta(d) || (d.origem === "internet" && jaPesquisou(r)));
  return { categoria: { ...r.categoria, procurada: chave }, dados: juntarSugestoes(dados, sugerirPelaFicha({ nome, pesoDoPacote: r.pacote?.peso, campos: ficha.campos, dados, fontes })) };
}
