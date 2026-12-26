"use client";

import { createContext, useContext } from "react";
import type { Conferencia, Passo } from "@/lib/domain/anuncio/conferencia";
import type { EstadoDaFila } from "@/lib/domain/anuncio/fila";
import type { NumeroDaImagem } from "@/lib/domain/anuncio/imagens";
import type { PedidoDeMudanca } from "@/lib/domain/anuncio/juntar";
import type { ProdutoDoRascunho, Rascunho } from "@/lib/domain/anuncio/rascunho";
import type { ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import type { CategoriaDaTela, EstadoDaIA, PodeNaTela } from "./api";
import type { Falha, Oficina, TarefaDeTexto } from "./oficina";

/** O que os seis passos dividem: o anúncio aberto e como mexer nele. */
export type Montagem = {
  oficina: Oficina;
  anuncio: Rascunho;
  pode: PodeNaTela;
  ia: EstadoDaIA;
  /** A lista do painel do dono; a página da equipe busca a dela. */
  produtos?: ProdutoParaAnunciar[];
  categoria: { lida: CategoriaDaTela | null; erro: string; tentar: () => void };
  conferencia: Conferencia;
  textos: EstadoDaFila<TarefaDeTexto>;
  imagens: EstadoDaFila<NumeroDaImagem>;
  andamento: { desde: Record<string, number>; falhas: Record<string, Falha> };
  mudar: (m: PedidoDeMudanca) => void;
  mudarProduto: (campos: Partial<ProdutoDoRascunho>) => void;
  irPara: (p: Passo) => void;
  /** O trabalho da IA com o copiar e colar do ChatGPT aberto, se algum estiver. */
  manual: TarefaDeTexto;
  abrirManual: (tarefa: TarefaDeTexto) => void;
  /** Começa outro anúncio igual a este, pra outra cor ou sabor. */
  duplicar: () => void;
  /** Abre a janela de ligar o automático. Só o dono tem. */
  ligarIA?: () => void;
};

export const MontagemCtx = createContext<Montagem | null>(null);

export function useMontagem(): Montagem {
  const m = useContext(MontagemCtx);
  if (!m) throw new Error("useMontagem fora da montagem do anúncio");
  return m;
}
