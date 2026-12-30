import { temBloqueio, type Achado } from "./achado";
import { fichaDoCanal, type Conferencia } from "./conferencia";
import type { FichaDaCategoria } from "./ficha";
import { IMAGENS, type NumeroDaImagem } from "./imagens";
import { semAcento } from "./palavras";
import type { Rascunho } from "./rascunho";
import type { AtributoNoAr, EstadoNoAr, FotoNoAr, ParteDoRefaz, Refaz } from "./refazer";
import { valorNoAr } from "./refazer";

/**
 * O que muda no anúncio que está no ar, parte por parte. A tela mostra o antes e
 * o depois com isto, e o servidor aplica exatamente isto: ninguém aplica o que
 * não viu.
 */

type Parte = { mudou: boolean; /** Por que esta parte ainda não pode ir. */ impede?: string };
export type FotoDepois = { n: NumeroDaImagem; nome: string; /** A versão no Dash. */ id: string; /** O código no Mercado Livre, se já está lá. */ ml: string | null };
export type MudancaDaFicha = AtributoNoAr & { antes: string };
export type ComparacaoDoRefaz = {
  fotos: Parte & { depois: FotoDepois[]; saem: FotoNoAr[] };
  descricao: Parte & { antes: string; depois: string };
  ficha: Parte & { mudancas: MudancaDaFicha[] };
  titulo: Parte & { antes: string; depois: string };
};

/** Trocar a marca ou o código de barras transforma o anúncio em outro produto. SKU e pacote não são daqui. */
const NAO_MEXE = new Set(["BRAND", "GTIN", "EMPTY_GTIN_REASON"]);

export const igualNoAr = (a: string, b: string) => semAcento(a).replace(/\s+/g, " ").trim() === semAcento(b).replace(/\s+/g, " ").trim();
const mesmaDescricao = (a: string, b: string) => a.replace(/\r\n?/g, "\n").trim() === b.replace(/\r\n?/g, "\n").trim();
export const mesmasFotos = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** O código que uma versão tem no Mercado Livre: já estava lá, ou subiu numa aplicação de antes. */
export const codigoNoML = (refaz: Refaz, id: string): string | null => refaz.fotos.find((f) => f.id === id)?.ml ?? refaz.enviadas[id] ?? null;

function mudancasDaFicha(r: Rascunho, refaz: Refaz, ficha: FichaDaCategoria): MudancaDaFicha[] {
  const nomes = new Map<string, string>([...ficha.campos.map((c) => [c.id, c.nome] as const), ["MODEL", "Modelo"]]);
  return fichaDoCanal(r, ficha).atributos.flatMap((a) => {
    const nome = nomes.get(a.id), valor = String(a.value_name ?? "").trim(), antes = valorNoAr(refaz.noAr, a.id);
    // "Não se aplica" num campo que tem resposta no ar apagaria a resposta: isso é com o Mercado Livre.
    return nome && valor && !NAO_MEXE.has(a.id) && !(a.id === "MODEL" ? antes === valor : igualNoAr(antes, valor)) ? [{ id: a.id, nome, valor, antes }] : [];
  });
}

export function compararRefaz(r: Rascunho, ficha: FichaDaCategoria | null, c: Conferencia, maxFotos = 12): ComparacaoDoRefaz | null {
  const refaz = r.refaz;
  if (!refaz) return null;
  const barra = (lista: readonly Achado[], serve: (codigo: string) => boolean = () => true) => { const a = lista.filter((x) => serve(x.codigo)); return temBloqueio(a) ? { impede: a.find((x) => x.nivel === "bloqueia")!.texto } : {}; };
  const depois = IMAGENS.flatMap((i): FotoDepois[] => { const id = r.imagens[i.n].escolhida; return id ? [{ n: i.n, nome: i.nome, id, ml: codigoNoML(refaz, id) }] : []; }).slice(0, maxFotos);
  const mudancas = ficha ? mudancasDaFicha(r, refaz, ficha) : [], { titulo, descricao } = c.textos;
  return {
    fotos: { mudou: !mesmasFotos(depois.map((d) => d.ml ?? ""), refaz.noAr.fotos), ...barra(c.passos.imagens), depois, saem: refaz.fotos.filter((f) => refaz.noAr.fotos.includes(f.ml) && !depois.some((d) => d.ml === f.ml)) },
    descricao: { mudou: Boolean(descricao) && !mesmaDescricao(descricao, refaz.noAr.descricao), ...barra(c.passos.textos, (x) => /^(?:descricao|texto)_/.test(x)), antes: refaz.noAr.descricao, depois: descricao || refaz.noAr.descricao },
    ficha: { mudou: mudancas.length > 0, ...barra([...c.passos.ficha, ...c.passos.textos.filter((a) => /^modelo_|^texto_numero$/.test(a.codigo) && mudancas.some((m) => m.id === "MODEL" && (!a.trecho || a.codigo !== "texto_numero" || m.valor.includes(a.trecho))))]), mudancas },
    titulo: { mudou: Boolean(titulo) && titulo !== refaz.noAr.titulo, ...(refaz.vendeu ? { impede: "Este anúncio já vendeu, e o Mercado Livre não deixa mais trocar o título." } : barra(c.passos.textos, (x) => /^(?:titulo|texto)_/.test(x))), antes: refaz.noAr.titulo, depois: titulo },
  };
}

/** O que dá pra aplicar agora. */
export const partesProntas = (c: ComparacaoDoRefaz): ParteDoRefaz[] => (Object.keys(c) as ParteDoRefaz[]).filter((p) => c[p].mudou && !c[p].impede);

/** O que está diferente do que estava antes de tudo: é o que dá pra voltar. */
export function partesPraVoltar(refaz: Refaz): ParteDoRefaz[] {
  const { original: o, noAr: a } = refaz;
  return (refaz.aplicado?.partes ?? []).filter((p) => (p === "fotos" ? !mesmasFotos(o.fotos, a.fotos) : p === "descricao" ? !mesmaDescricao(o.descricao, a.descricao) : p === "titulo" ? o.titulo !== a.titulo : atributosPraVoltar(o, a).length > 0));
}
/** Valor vazio = o campo não existia antes, e sai. */
export const atributosPraVoltar = (o: EstadoNoAr, a: EstadoNoAr): { id: string; valor: string }[] =>
  a.atributos.filter((x) => valorNoAr(o, x.id) !== x.valor && !NAO_MEXE.has(x.id)).map((x) => ({ id: x.id, valor: valorNoAr(o, x.id) }));
