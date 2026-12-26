import type { DadoDoProduto } from "./dados";
import type { CampoDaFicha, FichaDaCategoria } from "./ficha";
import { mesmasPalavras } from "./palavras";

/**
 * Casa o que se sabe do produto com os campos que a categoria pede.
 *
 * Acontece quando a categoria é escolhida ou trocada, e quando a resposta vem
 * colada do ChatGPT: o dado "Altura" acha o campo "Altura" sem ninguém digitar
 * de novo, e um campo que não existe na categoria nova vira dado avulso, que
 * continua na descrição.
 */

export function ligarNaFicha(dados: readonly DadoDoProduto[], ficha: FichaDaCategoria): DadoDoProduto[] {
  const campos = new Map(ficha.campos.map((c) => [c.id, c]));
  const usados = new Set(dados.map((d) => d.atributo).filter((a): a is string => Boolean(a && campos.has(a))));
  return dados.map((d) => {
    if (d.atributo && campos.has(d.atributo)) return d;
    const campo = ficha.campos.find((c) => !usados.has(c.id) && mesmasPalavras(c.nome, d.nome));
    if (campo) { usados.add(campo.id); return { ...d, atributo: campo.id }; }
    const avulso = { ...d };
    delete avulso.atributo;
    return avulso;
  });
}

export type LinhaDaFicha = { campo: CampoDaFicha; dado: DadoDoProduto | null };

/** Como a tela mostra: os campos da categoria com a resposta de cada um, e os dados avulsos. */
export function linhasDaFicha(dados: readonly DadoDoProduto[], ficha: FichaDaCategoria): { linhas: LinhaDaFicha[]; avulsos: DadoDoProduto[] } {
  const porAtributo = new Map(dados.filter((d) => d.atributo).map((d) => [d.atributo!, d]));
  const ids = new Set(ficha.campos.map((c) => c.id));
  return {
    linhas: ficha.campos.filter((c) => c.id !== "BRAND").map((campo) => ({ campo, dado: porAtributo.get(campo.id) ?? null })),
    avulsos: dados.filter((d) => !d.atributo || !ids.has(d.atributo)),
  };
}
