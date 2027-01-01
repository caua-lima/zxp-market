"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import type { DadosDaDescricao, FonteDeDados } from "@/lib/domain/anuncio/achar-dados";
import type { ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import type { FichaDaCategoria } from "@/lib/domain/anuncio/ficha";
import type { ParteDoAnuncio } from "@/lib/domain/anuncio/ia";
import type { NumeroDaImagem } from "@/lib/domain/anuncio/imagens";
import type { PedidoDeMudanca } from "@/lib/domain/anuncio/juntar";
import type { ConferenciaNoAr } from "@/lib/domain/anuncio/no-ar";
import type { CustosDoCanal } from "@/lib/domain/anuncio/preco";
import type { ParteDoRefaz } from "@/lib/domain/anuncio/refazer";
import type { AnuncioPraRefazer, ResultadoDoRefaz } from "@/lib/ml/refazer";
import type { ErroDoML } from "@/lib/domain/anuncio/publicacao";
import type { CanalDoAnuncio, FotoDoProduto, PrecoDoAnuncio, Publicacao, Rascunho, ResumoDoRascunho, SituacaoDoRascunho, VersaoDaImagem } from "@/lib/domain/anuncio/rascunho";

/** As rotas do Criar anúncio, vistas da tela. Toda falha já vem com a frase pra mostrar. */

export type EstadoDaIA = { ligada: boolean; ilegivel?: boolean; origem?: "dash" | "vercel" | null; final?: string; limiteUsd?: number; gastoUsd?: number; imagens?: number };
export type PodeNaTela = { preco: boolean; publicar: boolean };
export type CategoriaDaTela = { id: string; nome: string; caminho: string; limiteTitulo: number; maxFotos: number; aceitaAnuncio: boolean; /** O navegador guarda a resposta por um dia: a de ontem pode não ter. */ dominio?: string; ficha: FichaDaCategoria };
export type Refazer = { parte: ParteDoAnuncio; pedido?: string; imagem?: number };
export type SaidaDaPublicacao = { resultados: { canal: CanalDoAnuncio; erros: ErroDoML[]; publicado: Publicacao | null }[]; geral: ErroDoML | null; anuncio: Rascunho | null };

export class FalhaDaApi extends Error {
  constructor(texto: string, readonly status: number, readonly codigo: string, readonly corpo: Record<string, unknown> = {}) { super(texto); }
}

function frase(status: number, corpo: Record<string, unknown>): string {
  if (typeof corpo.details === "string" && corpo.details) return corpo.details;
  if (status === 403) return "Seu acesso não inclui criar anúncio. Peça ao dono pra liberar em Acesso.";
  if (status === 401) return "Sua sessão expirou. Recarregue a página e entre de novo.";
  if (status === 413) return "Este arquivo é grande demais. Mande um menor.";
  if (status === 504 || status === 408) return "Demorou demais pra responder. Se terminar do outro lado, aparece aqui sozinho.";
  return `O Dash respondeu com erro ${status}. Tente de novo.`;
}

async function chamar<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try { r = await authedFetch(`/api/anuncios${caminho}`, init); } catch { throw new FalhaDaApi("Sem conexão. Confira a internet.", 0, "sem_rede"); }
  const corpo = ((await r.json().catch(() => null)) as Record<string, unknown> | null) ?? {};
  if (!r.ok) throw new FalhaDaApi(frase(r.status, corpo), r.status, String(corpo.error ?? "erro"), corpo);
  return corpo as T;
}

/** Escolher a categoria e abrir a ficha pedem a mesma coisa em seguida: vai ao servidor uma vez só. */
const categorias = new Map<string, Promise<CategoriaDaTela>>();
function lerCategoria(id: string): Promise<CategoriaDaTela> {
  const jaLida = categorias.get(id);
  if (jaLida) return jaLida;
  const nova = chamar<{ categoria: CategoriaDaTela }>(`/categoria${q({ id })}`).then((r) => r.categoria);
  categorias.set(id, nova);
  nova.catch(() => categorias.delete(id));
  return nova;
}

export type SaidaDaTroca = { trocas: { mlb: string; ok: boolean; texto?: string }[]; conferencia: ConferenciaNoAr | null };

type Lista = { anuncios: ResumoDoRascunho[]; pode: PodeNaTela; ia: EstadoDaIA; noAr?: ConferenciaNoAr | null };
/** Ir e voltar entre as abas do Dash não relê a lista toda: o que mudou nesta tela já está nela. */
let lista: { em: number; resposta: Promise<Lista> } | null = null;
const esquecerLista = () => { lista = null; };
function lerLista(): Promise<Lista> {
  if (lista && Date.now() - lista.em < 60_000) return lista.resposta;
  const resposta = chamar<Lista>("");
  lista = { em: Date.now(), resposta };
  resposta.catch(esquecerLista);
  return resposta;
}

const json = (method: string, corpo: unknown, extra: RequestInit = {}): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo), ...extra });
const q = (p: Record<string, string>) => `?${new URLSearchParams(p)}`;

export const api = {
  listar: lerLista,
  abrir: (id: string) => chamar<{ anuncio: Rascunho }>(q({ id })).then((r) => r.anuncio),
  criar: (corpo: PedidoDeMudanca) => chamar<{ anuncio: Rascunho }>("", json("POST", corpo)).then((r) => r.anuncio),
  duplicar: (id: string) => chamar<{ anuncio: Rascunho }>("", json("POST", { duplicar: id })).then((r) => r.anuncio),
  salvar: (id: string, mudancas: PedidoDeMudanca) => {
    const pedido = json("PATCH", { mudancas });
    // `keepalive` termina de salvar mesmo com a aba fechando, mas só até 64 KB.
    return chamar<{ anuncio: Rascunho }>(q({ id }), { ...pedido, keepalive: String(pedido.body).length < 50_000 }).then((r) => r.anuncio);
  },
  mudarSituacao: (id: string, situacao: Exclude<SituacaoDoRascunho, "publicado">) => chamar<{ anuncio: Rascunho }>(q({ id }), json("PATCH", { situacao })).then((r) => r.anuncio),
  apagar: (id: string) => { esquecerLista(); return chamar<{ ok: true }>(q({ id }), { method: "DELETE" }); },

  mandarImagem: (anuncio: string, uso: "foto" | NumeroDaImagem, arquivo: Blob) => chamar<{ imagem: FotoDoProduto | VersaoDaImagem }>(`/imagem${q({ anuncio, uso: String(uso) })}`, { method: "POST", headers: { "Content-Type": arquivo.type || "application/octet-stream" }, body: arquivo }).then((r) => r.imagem),
  tirarImagem: (anuncio: string, id: string) => chamar<{ ok: true }>(`/imagem${q({ anuncio, id })}`, { method: "DELETE" }),
  baixarImagem: async (id: string): Promise<Blob> => {
    const r = await authedFetch(`/api/anuncios/imagem${q({ id })}`).catch(() => null);
    if (!r?.ok) throw new FalhaDaApi("Não consegui abrir esta imagem.", r?.status ?? 0, "imagem");
    return r.blob();
  },

  ia: (id: string, tarefa: "ler_fotos" | "avaliar_fotos" | "escrever" | "pesquisar", refazer?: Refazer, adiantar?: boolean) => chamar<{ anuncio: Rascunho }>("/ia", json("POST", { id, tarefa, refazer, ...(adiantar ? { adiantar } : {}) })).then((r) => r.anuncio),
  gerarImagem: (id: string, n: NumeroDaImagem, ajuste?: string) => chamar<{ anuncio: Rascunho }>("/gerar-imagem", json("POST", { id, n, ajuste })).then((r) => r.anuncio),

  buscarCategorias: (busca: string) => chamar<{ sugestoes: { id: string; nome: string; dominio: string }[] }>(`/categoria${q({ q: busca })}`).then((r) => r.sugestoes),
  categoria: lerCategoria,
  /** As fichas do mesmo produto e dos parecidos no Mercado Livre, pra sugerir a deste. Só leitura. */
  parecidos: (p: { nome: string; dominio: string; gtin: string }) => chamar<{ fontes: FonteDeDados[] }>(`/parecidos${q(p)}`).then((r) => r.fontes),
  produtos: () => chamar<{ produtos: ProdutoParaAnunciar[] }>("/produtos").then((r) => r.produtos),

  preco: (id: string, preco: Partial<PrecoDoAnuncio>, minimo = false, margem?: number) => chamar<{ custos: CustosDoCanal[]; minimos: Partial<Record<CanalDoAnuncio, number | null>> | null }>("/preco", json("POST", { id, preco, minimo, margem })),
  conferirNoML: (id: string) => chamar<{ canais: { canal: CanalDoAnuncio; erros: ErroDoML[] }[] }>("/publicar", json("POST", { id, modo: "conferir" })).then((r) => r.canais),
  publicar: (id: string, mesmoAssim = false) => chamar<SaidaDaPublicacao>("/publicar", json("POST", { id, modo: "publicar", conferi: true, mesmoAssim })),

  /** As descrições dos anúncios que já vendem. Só `trocar` e `voltar` mexem no Mercado Livre. */
  noAr: {
    conferir: () => { esquecerLista(); return chamar<{ conferencia: ConferenciaNoAr }>("/no-ar", { method: "POST" }).then((r) => r.conferencia); },
    /** O texto que está no ar, com o que já se achou pros dados que faltam. Sem nenhum, vem o que o catálogo do Mercado Livre usa no produto. */
    ler: (mlb: string, catalogo: string | null) => chamar<{ texto: string; doCatalogo: string; dados: DadosDaDescricao | null }>(`/no-ar${q({ id: mlb, ...(catalogo ? { catalogo } : {}) })}`),
    trocar: (ids: readonly string[], antes: string, texto: string) => { esquecerLista(); return chamar<SaidaDaTroca>("/no-ar", json("PUT", { ids, antes, texto })); },
    /** Os dados que faltam: no Mercado Livre (só leitura), pela IA na internet, ou da resposta que a pessoa trouxe do ChatGPT. */
    procurarDados: (ids: readonly string[], irmaos: readonly string[], texto: string) => chamar<{ dados: DadosDaDescricao }>("/no-ar/dados", json("POST", { onde: "ml", ids, irmaos, texto })).then((r) => r.dados),
    pesquisarDados: (titulo: string, texto: string) => chamar<{ dados: DadosDaDescricao }>("/no-ar/dados", json("POST", { onde: "internet", titulo, texto })).then((r) => r.dados),
    colarDados: (texto: string, resposta: unknown, paginas?: readonly string[]) => chamar<{ dados: DadosDaDescricao }>("/no-ar/dados", json("PUT", { texto, resposta, paginas })).then((r) => r.dados),
    voltar: (mlb: string) => { esquecerLista(); return chamar<SaidaDaTroca>(`/no-ar${q({ id: mlb })}`, { method: "DELETE" }); },
  },

  /** Refazer um anúncio que está no ar. Só `aplicar` e `voltar` mexem no Mercado Livre. */
  refazer: {
    listar: () => chamar<{ anuncios: AnuncioPraRefazer[] }>("/refazer").then((r) => r.anuncios),
    trazer: (mlb: string) => { esquecerLista(); return chamar<{ anuncio: Rascunho }>("/refazer", json("POST", { mlb })).then((r) => r.anuncio); },
    lerDeNovo: (id: string) => chamar<{ anuncio: Rascunho }>("/refazer", json("PATCH", { id })).then((r) => r.anuncio),
    aplicar: (id: string, partes: readonly ParteDoRefaz[], rev: number) => { esquecerLista(); return chamar<ResultadoDoRefaz>("/refazer", json("PUT", { id, partes, rev, conferi: true })); },
    voltar: (id: string) => { esquecerLista(); return chamar<ResultadoDoRefaz>(`/refazer${q({ id })}`, { method: "DELETE" }); },
  },

  configIA: {
    salvar: (e: { chave?: string; limiteUsd?: number }) => chamar<{ ia: EstadoDaIA }>("/config-ia", json("PUT", e)).then((r) => { esquecerLista(); return r.ia; }),
    desligar: () => chamar<{ ia: EstadoDaIA }>("/config-ia", { method: "DELETE" }).then((r) => { esquecerLista(); return r.ia; }),
    ler: () => chamar<{ ia: EstadoDaIA }>("/config-ia").then((r) => r.ia),
  },
};
