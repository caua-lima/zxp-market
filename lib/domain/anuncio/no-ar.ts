import { avisa, temBloqueio, type Achado } from "./achado";
import { conferirDescricao } from "./descricao";

/**
 * A conferência das descrições que já estão no ar.
 *
 * Quem lê os anúncios é o servidor, quando o dono pede. O resultado fica
 * guardado pra tela abrir sem ler o Mercado Livre de novo, e só com o que
 * precisa de alguém: anúncio certo entra na conta, não na lista. O texto não é
 * guardado. Ele é lido na hora de corrigir, pra ninguém trabalhar em cima de
 * uma versão velha.
 */
export type AnuncioNoAr = {
  mlb: string; titulo: string; miniatura: string; link: string; pausado: boolean; full: boolean;
  /** Igual em quem tem o mesmo texto. Full e Agências costumam ter: corrige um, corrige os dois. */
  marca: string;
  achados: Achado[];
  /** O produto do catálogo do Mercado Livre. Anúncio sem descrição parte do texto dele. */
  catalogo: string | null;
  /** Trocada por aqui: dá pra voltar ao texto de antes, se havia um. */
  trocada: { em: number; por: string; semAntes?: true } | null;
};

export type ConferenciaNoAr = { em: number; por: string; conferidos: number; /** O Mercado Livre não respondeu por eles. */ semLer: string[]; anuncios: AnuncioNoAr[] };

/**
 * "Falta a parte tal" vale pro anúncio novo. No que já vende seria um aviso em
 * quase todos, sem erro nenhum. E sem descrição num produto do catálogo não é
 * erro à vista: o Mercado Livre mostra a do catálogo no lugar.
 */
export function achadosNoAr(texto: string, catalogo: string | null = null): Achado[] {
  if (!texto.trim() && catalogo) return [avisa("descricao_vazia", "Sem descrição própria. O Dash traz a do catálogo do Mercado Livre pra você partir dela.")];
  return conferirDescricao(texto).filter((a) => a.codigo !== "descricao_secao").map((a) => ({ ...a, texto: a.texto.replace("O comprador veria", "O comprador vê") }));
}

export const precisaDeAlguem = (a: AnuncioNoAr): boolean => a.achados.length > 0 || Boolean(a.trocada);

const texto = (v: unknown, max = 300) => String(v ?? "").slice(0, max);
type Bruto = Record<string, unknown>;

function lerAnuncioNoAr(v: unknown): AnuncioNoAr | null {
  const a = (v ?? {}) as Bruto, mlb = texto(a.mlb, 20);
  if (!/^MLB\d+$/.test(mlb)) return null;
  const achados = (Array.isArray(a.achados) ? (a.achados as Bruto[]) : []).flatMap((x): Achado[] => (x?.codigo && x.texto ? [{ nivel: x.nivel === "avisa" ? "avisa" : "bloqueia", codigo: texto(x.codigo, 60), texto: texto(x.texto, 400), ...(x.trecho ? { trecho: texto(x.trecho, 200) } : {}) }] : []));
  const t = a.trocada as Bruto | null | undefined, catalogo = texto(a.catalogo, 20);
  return { mlb, titulo: texto(a.titulo), miniatura: texto(a.miniatura), link: texto(a.link), pausado: a.pausado === true, full: a.full === true, marca: texto(a.marca, 64) || mlb, achados, catalogo: /^MLB\d+$/.test(catalogo) ? catalogo : null, trocada: t?.em ? { em: Number(t.em) || 0, por: texto(t.por, 120), ...(t.semAntes === true ? { semAntes: true as const } : {}) } : null };
}

export function lerConferencia(bruto: unknown): ConferenciaNoAr | null {
  const c = (bruto ?? {}) as Bruto, em = Number(c.em);
  if (!Number.isFinite(em) || em <= 0) return null;
  return { em, por: texto(c.por, 120), conferidos: Number(c.conferidos) || 0, semLer: (Array.isArray(c.semLer) ? c.semLer : []).map((x) => texto(x, 20)), anuncios: (Array.isArray(c.anuncios) ? c.anuncios : []).flatMap((a) => lerAnuncioNoAr(a) ?? []) };
}

export type GrupoNoAr = { marca: string; anuncios: AnuncioNoAr[]; achados: Achado[]; /** O comprador vê o erro, ou o Mercado Livre pode derrubar. */ grave: boolean };

/** Os que têm algo a corrigir, juntos por texto igual. Primeiro o que está errado e vendendo agora. */
export function gruposPraCorrigir(c: ConferenciaNoAr): GrupoNoAr[] {
  const grupos = new Map<string, GrupoNoAr>();
  for (const a of c.anuncios) {
    if (!a.achados.length) continue;
    // Sem texto nenhum não é "o mesmo texto": são produtos diferentes, e cada um precisa da sua descrição.
    const tem = (codigo: string) => a.achados.some((x) => x.codigo === codigo), marca = tem("descricao_vazia") ? a.mlb : a.marca;
    const g = grupos.get(marca) ?? { marca, anuncios: [], achados: a.achados, grave: temBloqueio(a.achados) || tem("descricao_doenca") };
    g.anuncios.push(a);
    grupos.set(marca, g);
  }
  const parado = (g: GrupoNoAr) => g.anuncios.every((a) => a.pausado);
  for (const g of grupos.values()) g.anuncios.sort((a, b) => Number(a.pausado) - Number(b.pausado) || Number(b.full) - Number(a.full));
  return [...grupos.values()].sort((a, b) => Number(b.grave) - Number(a.grave) || Number(parado(a)) - Number(parado(b)) || a.anuncios[0].titulo.localeCompare(b.anuncios[0].titulo, "pt-BR"));
}

/** "Full e Agências", ou só um deles. */
export const ondeEstao = (anuncios: readonly AnuncioNoAr[]): string => [["Full", true], ["Agências", false]].filter(([, full]) => anuncios.some((a) => a.full === full)).map(([nome]) => nome).join(" e ");

/** Uma conferência nova não esquece o que foi trocado por aqui, enquanto o texto no ar for aquele. */
export function juntarComAnterior(nova: ConferenciaNoAr, antes: ConferenciaNoAr | null): ConferenciaNoAr {
  const trocados = new Map((antes?.anuncios ?? []).filter((a) => a.trocada).map((a) => [a.mlb, a]));
  const anuncios = nova.anuncios.map((a) => { const t = trocados.get(a.mlb); return t && t.marca === a.marca ? { ...a, trocada: t.trocada } : a; });
  return { ...nova, anuncios: anuncios.filter(precisaDeAlguem) };
}

/** O que muda na lista depois de trocar (ou voltar) a descrição de alguns anúncios. */
export function depoisDaTroca(c: ConferenciaNoAr, e: { mlbs: readonly string[]; texto: string; marca: string; trocada: AnuncioNoAr["trocada"] }): ConferenciaNoAr {
  return { ...c, anuncios: c.anuncios.map((a) => (e.mlbs.includes(a.mlb) ? { ...a, marca: e.marca, achados: achadosNoAr(e.texto, a.catalogo), trocada: e.trocada } : a)).filter(precisaDeAlguem) };
}
