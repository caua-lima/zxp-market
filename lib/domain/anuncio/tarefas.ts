import type { Tarefa } from "./custo-ia";
import { comTudoConfirmado } from "./de-uma-vez";
import type { Esquema } from "./esquema";
import type { FichaDaCategoria } from "./ficha";
import {
  ESQUEMA_DA_CATEGORIA, ESQUEMA_DA_LEITURA, ESQUEMA_DO_ANUNCIO, esquemaDaParte, juntarCategorias, lerAnuncio, lerEscolhaDaCategoria, lerLeitura, pedidoDaCategoria, pedidoDaLeitura, pedidoDoAnuncio,
  type ParteDoAnuncio, type SugestaoDeCategoria,
} from "./ia";
import { juntarAnuncio, juntarLeitura, type PedidoDeMudanca } from "./juntar";
import { ligarNaFicha } from "./ligar-ficha";
import { entradaDaLeitura, entradaDoAnuncio } from "./pedidos";
import { juntarPesquisaDaFicha, nomePesquisado, oQuePesquisar, pedidoDaPesquisaDaFicha, sugestoesDaPesquisa, ESQUEMA_DA_PESQUISA_DA_FICHA } from "./pesquisa-da-ficha";
import type { Rascunho } from "./rascunho";
import { ESQUEMA_DA_AVALIACAO, FOTOS_POR_PERGUNTA, lerNotas, pedidoDaAvaliacao } from "./refazer";
import { emTurnos } from "@/lib/em-turnos";

/**
 * O que a IA faz num anúncio novo, do pedido à mudança pronta pra guardar.
 *
 * Serve aos dois automáticos: o servidor, com a chave da OpenAI, e o navegador,
 * com o programa que usa o plano do ChatGPT. Muda quem pergunta e quem lê o
 * Mercado Livre (`Maos`). A ordem e as travas são as mesmas nos dois.
 */

export type FalhaDaTarefa = { falha: string; codigo: string };
export const falhar = (codigo: string, falha: string): FalhaDaTarefa => ({ codigo, falha });
export const falhou = (v: unknown): v is FalhaDaTarefa => Boolean(v) && typeof v === "object" && "falha" in (v as object);

export type Pergunta = {
  tarefa: Tarefa; nome: string; pedido: string; esquema: Esquema; esforco: "low" | "medium" | "high";
  /** Quantas fotos reais vão junto, a principal primeiro. Ou quais imagens, pelo id. */
  fotos: number | readonly string[];
  /** Deixa a IA pesquisar na internet antes de responder. */
  pesquisar?: boolean;
  /** Só a chave aceita limite: no plano do ChatGPT a OpenAI recusa o campo. */
  maxTokens?: number; prazoMs?: number;
};
export type CategoriaDaTarefa = { id: string; nome: string; caminho: string; limiteTitulo: number; aceitaAnuncio: boolean; ficha: FichaDaCategoria };
export type Maos = {
  /** O anúncio como está agora: a pessoa pode mexer nele enquanto a IA pensa. */
  ler: () => Promise<Rascunho> | Rascunho;
  perguntar: (p: Pergunta) => Promise<{ json: unknown; /** Quantas buscas fez e que páginas abriu. */ buscas?: number; paginas?: readonly string[] } | FalhaDaTarefa>;
  /** `null` quando o Mercado Livre não respondeu. */
  categoria: (id: string) => Promise<CategoriaDaTarefa | null>;
  /** Sem resposta, lista vazia: a leitura segue e a pessoa escolhe na ficha. */
  sugerir: (busca: string) => Promise<readonly SugestaoDeCategoria[]>;
};

/** As que vão numa pergunta. */
export const fotosDaPergunta = (r: Rascunho, fotos: Pergunta["fotos"]): readonly string[] => (typeof fotos === "number" ? fotosNaOrdem(r, fotos) : fotos);

/** As fotos reais, a principal primeiro: é ela que manda no desenho do produto. */
export const fotosNaOrdem = (r: Pick<Rascunho, "fotos" | "fotoPrincipal">, quantas: number): string[] => [r.fotoPrincipal, ...r.fotos.map((f) => f.id).filter((id) => id !== r.fotoPrincipal)].filter(Boolean).slice(0, quantas);

async function primeiraQueAceita(m: Maos, ids: readonly string[]): Promise<CategoriaDaTarefa | null> {
  for (const id of ids.slice(0, 3)) { const c = await m.categoria(id); if (c?.aceitaAnuncio) return c; }
  return null;
}

/**
 * Qual categoria é a deste produto. A primeira que o ML sugere não serve sozinha:
 * pra "varal de janela" ele responde cortina. A IA olha a foto e escolhe entre as
 * sugeridas; se nenhuma é a dele, ela diz como procurar.
 */
async function escolherCategoria(m: Maos, r: Rascunho, nome: string, buscas: readonly string[]): Promise<CategoriaDaTarefa | null> {
  const lista = juntarCategorias(await Promise.all(buscas.map(m.sugerir)));
  // Uma sugestão só é o ML com certeza: "erva-mate" volta Erva-Mate e mais nada.
  if (lista.length < 2) return primeiraQueAceita(m, lista.map((c) => c.id));
  const resposta = await m.perguntar({
    tarefa: "ler_fotos", nome: "categoria", pedido: pedidoDaCategoria({ nome, marca: r.produto.marca, sobre: r.produto.sobre }, lista), fotos: 1, esquema: ESQUEMA_DA_CATEGORIA, esforco: "low", maxTokens: 3_000, prazoMs: 40_000,
  }).catch(() => null);
  const escolha = resposta && !falhou(resposta) ? lerEscolhaDaCategoria(resposta.json, lista) : null;
  if (escolha && !escolha.id) return primeiraQueAceita(m, (await m.sugerir(escolha.busca)).map((c) => c.id));
  return primeiraQueAceita(m, [...(escolha ? [escolha.id] : []), ...lista.map((c) => c.id).filter((id) => id !== escolha?.id)]);
}

/** Olha as fotos e sugere nome, aparência, dados da ficha e o que vem na caixa. */
export async function lerAsFotos(m: Maos, r: Rascunho): Promise<PedidoDeMudanca | FalhaDaTarefa> {
  // Com a categoria conhecida, a IA já responde nos campos que o ML exige.
  let categoria = r.categoria ? await m.categoria(r.categoria.id) : r.produto.nome ? await escolherCategoria(m, r, r.produto.nome, [r.produto.nome]) : null;
  const resposta = await m.perguntar({ tarefa: "ler_fotos", nome: "leitura", pedido: pedidoDaLeitura(entradaDaLeitura(r, categoria?.ficha ?? null)), fotos: 4, esquema: ESQUEMA_DA_LEITURA, esforco: "medium", maxTokens: 12_000 });
  if (falhou(resposta)) return resposta;
  const leitura = lerLeitura(resposta.json);
  if (!leitura) return falhar("resposta_vazia", "A IA não conseguiu ler as fotos. Tente com uma foto mais nítida.");

  if (!categoria && !r.categoria) categoria = await escolherCategoria(m, r, r.produto.nome || leitura.nome, [leitura.buscaDeCategoria, leitura.nome].filter(Boolean));
  // Relê antes de juntar: a pessoa pode ter preenchido algo enquanto a IA pensava.
  const agora = await m.ler(), mudancas = juntarLeitura(agora, leitura);
  // Escolheu a categoria nesse meio-tempo? Vale a dela, com a ficha dela.
  if (agora.categoria && agora.categoria.id !== categoria?.id) categoria = await m.categoria(agora.categoria.id);
  if (categoria) {
    mudancas.dados = ligarNaFicha(mudancas.dados as Rascunho["dados"], categoria.ficha);
    if (!agora.categoria) mudancas.categoria = { id: categoria.id, nome: categoria.nome, caminho: categoria.caminho, limiteTitulo: categoria.limiteTitulo, sugerida: true };
  }
  return mudancas;
}

/** Pesquisa na internet o que ficou em branco na ficha. Chega como sugestão, com a página de cada valor. */
export async function pesquisarAFicha(m: Pick<Maos, "ler" | "perguntar" | "categoria">, r: Rascunho): Promise<PedidoDeMudanca | FalhaDaTarefa> {
  if (!r.categoria) return falhar("sem_categoria", "Escolha a categoria antes: é ela que diz o que a ficha pede.");
  const categoria = await m.categoria(r.categoria.id);
  if (!categoria) return falhar("sem_categoria", "O Mercado Livre não respondeu o que esta categoria pede. Tente de novo.");
  const perguntas = oQuePesquisar(r, categoria.ficha);
  if (!perguntas.length) return juntarPesquisaDaFicha(r, []);
  const resposta = await m.perguntar({ tarefa: "pesquisar", nome: "pesquisa", pedido: pedidoDaPesquisaDaFicha(r, perguntas), fotos: 0, pesquisar: true, esquema: ESQUEMA_DA_PESQUISA_DA_FICHA, esforco: "medium", maxTokens: 16_000, prazoMs: 270_000 });
  if (falhou(resposta)) return resposta;
  // Respondeu de memória, sem buscar nada: não vale.
  if (!resposta.buscas && !resposta.paginas?.length) return falhar("sem_pesquisa", "A IA respondeu sem pesquisar. Tente de novo.");
  const agora = await m.ler();
  // Trocou de produto ou de categoria no meio: a resposta é do outro.
  if (agora.categoria?.id !== r.categoria.id || nomePesquisado(agora) !== nomePesquisado(r)) return falhar("mudou", "O nome ou a categoria mudou durante a pesquisa. Pesquise de novo.");
  return juntarPesquisaDaFicha(agora, sugestoesDaPesquisa(resposta.json, { perguntas, marca: r.produto.marca, paginas: resposta.paginas }));
}

/**
 * Olha as fotos do anúncio que está no ar: qual fica, qual refaz e por quê. Vão de
 * quatro em quatro, que é o que cabe numa pergunta sem a IA olhar por cima.
 */
export async function avaliarAsFotos(m: Pick<Maos, "perguntar">, r: Rascunho): Promise<PedidoDeMudanca | FalhaDaTarefa> {
  const fotos = r.refaz?.fotos ?? [];
  if (!fotos.length) return falhar("sem_foto", "Este anúncio não tem foto pra avaliar.");
  const grupos = Array.from({ length: Math.ceil(fotos.length / FOTOS_POR_PERGUNTA) }, (_, i) => fotos.slice(i * FOTOS_POR_PERGUNTA, (i + 1) * FOTOS_POR_PERGUNTA));
  const respostas = await emTurnos(grupos, 2, (g) => m.perguntar({
    tarefa: "avaliar_fotos", nome: "avaliacao", pedido: pedidoDaAvaliacao({ nome: r.produto.nome, quantas: g.length }), fotos: g.map((f) => f.id), esquema: ESQUEMA_DA_AVALIACAO, esforco: "medium", maxTokens: 8_000, prazoMs: 120_000,
  }));
  const caiu = respostas.find(falhou);
  if (caiu) return caiu;
  const notas = respostas.flatMap((x, i) => (falhou(x) ? [] : lerNotas(x.json, grupos[i]) ?? []));
  return notas.length ? { avaliacao: notas } : falhar("resposta_vazia", "A IA respondeu sem avaliar as fotos. Tente de novo.");
}

/**
 * Escreve o anúncio inteiro, ou só uma parte com o pedido da pessoa.
 *
 * `adiantar`: antes da conferência, conta com as sugestões como se já fossem certas. Nada
 * fica confirmado por isso, e o que a pessoa corrigir depois faz o texto ser refeito.
 */
export async function escreverOAnuncio(m: Pick<Maos, "ler" | "perguntar">, r: Rascunho, refazer?: { parte: ParteDoAnuncio; pedido?: string; imagem?: number }, adiantar = false): Promise<PedidoDeMudanca | FalhaDaTarefa> {
  const visto = (x: Rascunho) => (adiantar ? comTudoConfirmado(x) : x);
  const resposta = await m.perguntar({
    tarefa: "escrever", nome: "anuncio", pedido: pedidoDoAnuncio(entradaDoAnuncio(visto(r), refazer)), fotos: 2, esquema: refazer ? esquemaDaParte(refazer.parte) : ESQUEMA_DO_ANUNCIO, esforco: refazer ? "low" : "medium", maxTokens: 20_000,
  });
  if (falhou(resposta)) return resposta;
  const anuncio = lerAnuncio(resposta.json, r.categoria?.limiteTitulo);
  return anuncio ? juntarAnuncio(visto(await m.ler()), anuncio, refazer) : falhar("resposta_vazia", "A IA respondeu vazio. Tente de novo.");
}
