import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { lerImagem } from "@/lib/domain/anuncio/arquivo-imagem";
import { custoDaImagem, custoDaPesquisa, custoDoTexto, type Tarefa } from "@/lib/domain/anuncio/custo-ia";
import { ESQUEMA_DA_CONFERENCIA, lerConferencia, PARTES_DO_ANUNCIO, PEDIDO_DA_CONFERENCIA, type ParteDoAnuncio } from "@/lib/domain/anuncio/ia";
import { montarPrompt, montarPromptDeAjuste, QUANTAS_IMAGENS, type NumeroDaImagem } from "@/lib/domain/anuncio/imagens";
import { lerMudancas, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import { avaliarAsFotos, escreverOAnuncio, falhar, falhou, fotosDaPergunta, lerAsFotos, pesquisarAFicha, type FalhaDaTarefa, type Maos, type Pergunta } from "@/lib/domain/anuncio/tarefas";
import { abrirIA, somarGasto } from "@/lib/ia/chave";
import { criarImagem, responderNoFormato, type FotoParaIA } from "@/lib/ia/openai";
import { lerCategoria, sugerirCategorias } from "@/lib/ml/categorias";
import { buscarImagem, buscarRascunho, comecarTrabalho, falharTrabalho, gravarConferencia, gravarMudancas, guardarVersao, type Recusa } from "./banco";

/**
 * O automático: o que o Dash pede pra OpenAI em cada etapa do anúncio.
 *
 * O resultado é gravado aqui, no servidor, e não na tela: a pessoa pode fechar
 * o celular no meio de uma imagem de dois minutos e achar tudo pronto depois.
 *
 * O que foi cobrado é somado mesmo quando a resposta não serve.
 */

export { falhar, falhou, type FalhaDaTarefa };

const MAX_FOTOS_NO_PEDIDO = 3;
/** Depois disto não dá mais tempo de conferir a imagem antes da função acabar (300 s). */
const TEMPO_PRA_CONFERIR_MS = 200_000;

async function fotosReais(db: Firestore, r: Rascunho, quais: Pergunta["fotos"] = MAX_FOTOS_NO_PEDIDO): Promise<FotoParaIA[]> {
  return (await Promise.all(fotosDaPergunta(r, quais).map((id) => buscarImagem(db, id)))).flatMap((f) => (f ? [{ mime: f.mime, bytes: f.bytes }] : []));
}

export const somar = (db: Firestore, tarefa: Tarefa, usd: number) => somarGasto(db, tarefa, usd, Date.now()).catch((e) => console.error("ia_gasto", e));

/** A chave faz as perguntas, e cada resposta cobrada entra na soma do mês. */
function comAChave(db: Firestore, chave: string, r: Rascunho): Maos {
  return {
    ler: async () => (await buscarRascunho(db, r.id)) ?? r,
    categoria: (id) => lerCategoria(id).catch(() => null),
    sugerir: (busca) => sugerirCategorias(busca).catch(() => []),
    perguntar: async ({ tarefa, fotos, ...p }) => {
      const resposta = await responderNoFormato({ ...p, chave, fotos: await fotosReais(db, r, fotos) });
      if (resposta.ok || resposta.usage) await somar(db, tarefa, p.pesquisar ? custoDaPesquisa(resposta.usage, resposta.buscas ?? 0) : custoDoTexto(resposta.usage, tarefa));
      return resposta.ok ? { json: resposta.json, buscas: resposta.buscas, paginas: resposta.paginas } : falhar(resposta.erro.codigo, resposta.erro.texto);
    },
  };
}
const guardar = (db: Firestore, id: string, por: string, m: Record<string, unknown>) => gravarMudancas(db, id, lerMudancas(m, { preco: false }), por, Date.now());

/** Olha as fotos e sugere nome, aparência, dados da ficha e o que vem na caixa. */
export async function lerFotos(db: Firestore, id: string, por: string): Promise<Rascunho | Recusa | FalhaDaTarefa> {
  const r = await buscarRascunho(db, id);
  if (!r) return { recusa: "nao_existe" };
  if (r.situacao === "publicado") return { recusa: "ja_publicado" };
  if (!r.fotos.length) return falhar("sem_foto", "Ponha pelo menos uma foto do produto antes.");
  const ia = await abrirIA(db, "ler_fotos", Date.now());
  if (!ia.ok) return falhar(ia.codigo, ia.texto);
  const m = await lerAsFotos(comAChave(db, ia.chave, r), r);
  return falhou(m) ? m : guardar(db, id, por, m);
}

/** Pesquisa na internet o que ficou em branco na ficha. */
export async function pesquisarFicha(db: Firestore, id: string, por: string): Promise<Rascunho | Recusa | FalhaDaTarefa> {
  const r = await buscarRascunho(db, id);
  if (!r) return { recusa: "nao_existe" };
  if (r.situacao === "publicado") return { recusa: "ja_publicado" };
  const ia = await abrirIA(db, "pesquisar", Date.now());
  if (!ia.ok) return falhar(ia.codigo, ia.texto);
  const m = await pesquisarAFicha(comAChave(db, ia.chave, r), r);
  return falhou(m) ? m : guardar(db, id, por, m);
}

/** Diz quais fotos do anúncio no ar ficam e quais refazer. */
export async function avaliarFotos(db: Firestore, id: string, por: string): Promise<Rascunho | Recusa | FalhaDaTarefa> {
  const r = await buscarRascunho(db, id);
  if (!r) return { recusa: "nao_existe" };
  const ia = await abrirIA(db, "avaliar_fotos", Date.now());
  if (!ia.ok) return falhar(ia.codigo, ia.texto);
  const m = await avaliarAsFotos(comAChave(db, ia.chave, r), r);
  return falhou(m) ? m : guardar(db, id, por, m);
}

export type Refazer = { parte: ParteDoAnuncio; pedido?: string; imagem?: number };

export function lerRefazer(v: unknown): Refazer | undefined {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const parte = PARTES_DO_ANUNCIO.find((p) => p === b.parte);
  if (!parte) return undefined;
  const imagem = Number(b.imagem), pedido = String(b.pedido ?? "").trim().slice(0, 600);
  return { parte, ...(pedido ? { pedido } : {}), ...(parte === "imagens" && Number.isInteger(imagem) && imagem >= 1 && imagem <= QUANTAS_IMAGENS ? { imagem } : {}) };
}

/** Escreve o anúncio inteiro, ou só uma parte com o pedido da pessoa. */
export async function escreverAnuncio(db: Firestore, id: string, por: string, refazer?: Refazer, adiantar = false): Promise<Rascunho | Recusa | FalhaDaTarefa> {
  const r = await buscarRascunho(db, id);
  if (!r) return { recusa: "nao_existe" };
  if (r.situacao === "publicado") return { recusa: "ja_publicado" };
  if (!r.produto.nome) return falhar("sem_nome", "Escreva o nome do produto antes.");
  const ia = await abrirIA(db, "escrever", Date.now());
  if (!ia.ok) return falhar(ia.codigo, ia.texto);
  const m = await escreverOAnuncio(comAChave(db, ia.chave, r), r, refazer, adiantar);
  return falhou(m) ? m : guardar(db, id, por, m);
}

/** Compara a imagem pronta com a foto real. É conferência: se falhar, a imagem continua valendo. */
async function conferir(db: Firestore, id: string, n: NumeroDaImagem, versao: string, imagem: FotoParaIA, real: FotoParaIA): Promise<void> {
  const ia = await abrirIA(db, "conferir_imagem", Date.now());
  if (!ia.ok) return;
  const resposta = await responderNoFormato({ chave: ia.chave, pedido: PEDIDO_DA_CONFERENCIA, fotos: [imagem, real], esquema: ESQUEMA_DA_CONFERENCIA, nome: "conferencia", esforco: "low", maxTokens: 4_000, prazoMs: 80_000 });
  if (resposta.ok || resposta.usage) await somar(db, "conferir_imagem", custoDoTexto(resposta.usage, "conferir_imagem"));
  const c = resposta.ok ? lerConferencia(resposta.json) : null;
  if (c) await gravarConferencia(db, id, n, versao, c);
}

/**
 * Gera uma das imagens a partir da foto real, ou ajusta a versão escolhida.
 * Toda saída fecha o "gerando": ou com a imagem, ou com o motivo da falha.
 */
export async function gerarImagem(db: Firestore, id: string, n: NumeroDaImagem, por: string, ajuste?: string): Promise<{ versao: string } | Recusa | FalhaDaTarefa> {
  const inicio = Date.now();
  const comecou = await comecarTrabalho(db, id, n, por, inicio);
  if ("recusa" in comecou) return comecou;
  const { rascunho: r, trabalho } = comecou;
  const desistir = async (codigo: string, texto: string) => { await falharTrabalho(db, id, n, { id: trabalho, desde: inicio, por }, texto).catch(() => {}); return falhar(codigo, texto); };
  try {
    const reais = await fotosReais(db, r);
    if (!reais.length) return await desistir("sem_foto", "Ponha pelo menos uma foto real do produto antes.");
    const ia = await abrirIA(db, "imagem", Date.now());
    if (!ia.ok) return await desistir(ia.codigo, ia.texto);

    const { roteiro, escolhida } = r.imagens[n];
    const atual = ajuste ? await buscarImagem(db, escolhida) : null;
    if (ajuste && !atual) return await desistir("sem_imagem", "Gere a imagem primeiro e depois peça o ajuste.");
    const saida = await criarImagem({
      chave: ia.chave,
      prompt: atual ? montarPromptDeAjuste({ n, roteiro, pedido: ajuste! }) : montarPrompt({ n, roteiro, estilo: r.estilo, produto: { nome: r.produto.nome, descricaoVisual: r.produto.descricaoVisual, cores: r.produto.cores } }),
      fotos: atual ? [{ mime: atual.mime, bytes: atual.bytes }, reais[0]] : reais,
    });
    if (!saida.ok) return await desistir(saida.erro.codigo, saida.erro.texto);
    await somar(db, "imagem", custoDaImagem(saida.usage));
    const lida = lerImagem(saida.bytes);
    if (!lida) return await desistir("resposta_vazia", "A IA devolveu um arquivo que não é imagem. Tente de novo.");
    const versao = await guardarVersao(db, r, n, { bytes: saida.bytes, imagem: lida, origem: "gerada", por, agora: Date.now() });
    if ("recusa" in versao) return versao;
    if (Date.now() - inicio < TEMPO_PRA_CONFERIR_MS) await conferir(db, id, n, versao.id, { mime: lida.mime, bytes: saida.bytes }, reais[0]).catch((e) => console.error("ia_conferir", e));
    return { versao: versao.id };
  } catch (e) {
    console.error("gerar_imagem", id, n, e);
    return desistir("falhou", "Não consegui gerar esta imagem. Tente de novo.");
  }
}
