"use client";

import type { DadosDaDescricao } from "@/lib/domain/anuncio/achar-dados";
import { perguntasDasLacunas } from "@/lib/domain/anuncio/dados-que-faltam";
import { lacunasDaDescricao } from "@/lib/domain/anuncio/descricao";
import type { PedidoDeMudanca } from "@/lib/domain/anuncio/juntar";
import { ESQUEMA_DA_ORDEM, pedidoDaOrdem } from "@/lib/domain/anuncio/ordem-das-imagens";
import { ESQUEMA_DA_PESQUISA, pedidoDaPesquisa } from "@/lib/domain/anuncio/pesquisa-web";
import type { Rascunho } from "@/lib/domain/anuncio/rascunho";
import { avaliarAsFotos, escreverOAnuncio, falhou, fotosDaPergunta, lerAsFotos, pesquisarAFicha, type Maos } from "@/lib/domain/anuncio/tarefas";
import { api, FalhaDaApi, type Refazer } from "./api";
import { fotoEmTexto } from "./fotos";
import { programa } from "./programa";

/**
 * Os trabalhos da IA feitos daqui, pelo programa do ChatGPT deste computador.
 *
 * São os mesmos passos do servidor (`tarefas.ts`). Muda quem pergunta: aqui é o
 * plano da pessoa. Nenhum valor em dólar entra na soma do mês, porque nada é cobrado.
 */

function comOPlano(ler: () => Rascunho): Maos {
  return {
    ler,
    categoria: (id) => api.categoria(id).catch(() => null),
    sugerir: (busca) => api.buscarCategorias(busca).catch(() => []),
    perguntar: async ({ nome, pedido, esquema, esforco, fotos, pesquisar }) => programa.responder({ nome, pedido, esquema, esforco, pesquisar, fotos: await Promise.all(fotosDaPergunta(ler(), fotos).map(fotoEmTexto)) }),
  };
}

/** Falha vira erro, como nas rotas do Dash: a tela trata as duas do mesmo jeito. */
function ouErro<T extends object>(v: T): Exclude<T, { falha: string }> {
  if (falhou(v)) throw new FalhaDaApi(v.falha, 0, v.codigo);
  return v as Exclude<T, { falha: string }>;
}

export const peloPlano = {
  lerFotos: async (ler: () => Rascunho): Promise<PedidoDeMudanca> => ouErro(await lerAsFotos(comOPlano(ler), ler())),
  escrever: async (ler: () => Rascunho, refazer?: Refazer, adiantar?: boolean): Promise<PedidoDeMudanca> => ouErro(await escreverOAnuncio(comOPlano(ler), ler(), refazer, adiantar)),

  avaliarFotos: async (ler: () => Rascunho): Promise<PedidoDeMudanca> => ouErro(await avaliarAsFotos(comOPlano(ler), ler())),

  /** Pesquisa na internet o que ficou em branco na ficha do anúncio novo. */
  pesquisarFicha: async (ler: () => Rascunho): Promise<PedidoDeMudanca> => ouErro(await pesquisarAFicha(comOPlano(ler), ler())),

  /** Olha as imagens que chegaram juntas e diz o lugar de cada uma. A primeira foto é a real. */
  ordenar: async (fotos: readonly string[], e: Parameters<typeof pedidoDaOrdem>[0]): Promise<unknown> => ouErro(await programa.responder({ nome: "ordem", pedido: pedidoDaOrdem(e), esquema: ESQUEMA_DA_ORDEM, esforco: "low", fotos })).json,

  /** Pesquisa na internet o que falta na descrição de um que já está no ar. Quem confere e guarda é o servidor. */
  async pesquisar(e: { titulo: string; texto: string; dados: DadosDaDescricao }): Promise<DadosDaDescricao> {
    const pedido = pedidoDaPesquisa({ ...e, perguntas: perguntasDasLacunas(lacunasDaDescricao(e.texto)) });
    const r = ouErro(await programa.responder({ nome: "pesquisa", pedido, esquema: ESQUEMA_DA_PESQUISA, esforco: "medium", fotos: [], pesquisar: true }));
    // Respondeu de memória, sem buscar nada: não vale.
    if (!r.buscas && !r.paginas.length) throw new FalhaDaApi("O ChatGPT respondeu sem pesquisar. Tente de novo.", 0, "sem_pesquisa");
    return api.noAr.colarDados(e.texto, r.json, r.paginas);
  },
};
