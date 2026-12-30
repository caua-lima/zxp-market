import { montarTudo } from "./textos-atuais";
import type { FichaDaCategoria } from "./ficha";
import type { EntradaDaLeitura, EntradaDoAnuncio, ParteDoAnuncio } from "./ia";
import type { Rascunho } from "./rascunho";
import { valorNoAr } from "./refazer";

/**
 * Do rascunho pro pedido da IA. O automático e o de copiar e colar montam
 * exatamente o mesmo pedido, então dão o mesmo resultado.
 */

export function entradaDaLeitura(r: Rascunho, ficha: FichaDaCategoria | null): EntradaDaLeitura {
  return {
    nome: r.produto.nome, marca: r.produto.marca, sobre: r.produto.sobre,
    atributos: ficha?.campos.map((c) => ({ id: c.id, nome: c.nome, obrigatorio: c.obrigatorio, valores: c.valores.map((v) => v.nome), livre: c.tipo === "texto", unidades: c.unidades })),
  };
}

export function entradaDoAnuncio(r: Rascunho, refazer?: { parte: ParteDoAnuncio; pedido?: string; imagem?: number }): EntradaDoAnuncio {
  return {
    nome: r.produto.nome, marca: r.produto.marca, descricaoVisual: r.produto.descricaoVisual, dados: r.dados, acompanha: r.acompanha,
    ...(r.refaz ? { noAr: { titulo: r.refaz.noAr.titulo, tituloFixo: r.refaz.vendeu, descricao: r.refaz.noAr.descricao, modelo: valorNoAr(r.refaz.noAr, "MODEL") } } : {}),
    referencia: r.produto.referencia, limiteTitulo: r.categoria?.limiteTitulo,
    ...(refazer ? { estrategia: r.estrategia, refazer: { ...refazer, atual: montarTudo(r, refazer.parte, refazer.imagem) } } : {}),
  };
}
