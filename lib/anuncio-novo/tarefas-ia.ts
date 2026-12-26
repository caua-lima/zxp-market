import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { lerImagem } from "@/lib/domain/anuncio/arquivo-imagem";
import { custoDaImagem, custoDoTexto, type Tarefa } from "@/lib/domain/anuncio/custo-ia";
import {
  ESQUEMA_DA_CONFERENCIA, ESQUEMA_DA_LEITURA, ESQUEMA_DO_ANUNCIO, esquemaDaParte, lerAnuncio, lerConferencia, lerLeitura, PARTES_DO_ANUNCIO, PEDIDO_DA_CONFERENCIA, pedidoDaLeitura, pedidoDoAnuncio, type ParteDoAnuncio,
} from "@/lib/domain/anuncio/ia";
import { montarPrompt, montarPromptDeAjuste, type NumeroDaImagem } from "@/lib/domain/anuncio/imagens";
import { juntarAnuncio, juntarLeitura } from "@/lib/domain/anuncio/juntar";
import { ligarNaFicha } from "@/lib/domain/anuncio/ligar-ficha";
import { entradaDoAnuncio, entradaDaLeitura } from "@/lib/domain/anuncio/pedidos";
import { lerMudancas, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import { abrirIA, somarGasto } from "@/lib/ia/chave";
import { criarImagem, responderNoFormato, type FotoParaIA } from "@/lib/ia/openai";
import { lerCategoria, sugerirCategorias, type CategoriaLida } from "@/lib/ml/categorias";
import { buscarImagem, buscarRascunho, comecarTrabalho, falharTrabalho, gravarConferencia, gravarMudancas, guardarVersao, type Recusa } from "./banco";

/**
 * O automático: o que o Dash pede pra OpenAI em cada etapa do anúncio.
 *
 * O resultado é gravado aqui, no servidor, e não na tela: a pessoa pode fechar
 * o celular no meio de uma imagem de dois minutos e achar tudo pronto depois.
 *
 * O que foi cobrado é somado mesmo quando a resposta não serve.
 */

export type FalhaDaTarefa = { falha: string; codigo: string };
const falhar = (codigo: string, falha: string): FalhaDaTarefa => ({ codigo, falha });
export const falhou = (v: unknown): v is FalhaDaTarefa => Boolean(v) && typeof v === "object" && "falha" in (v as object);

const MAX_FOTOS_NO_PEDIDO = 3;
/** Depois disto não dá mais tempo de conferir a imagem antes da função acabar (300 s). */
const TEMPO_PRA_CONFERIR_MS = 200_000;

/** As fotos reais, a principal primeiro: é ela que manda no desenho do produto. */
async function fotosReais(db: Firestore, r: Rascunho, quantas = MAX_FOTOS_NO_PEDIDO): Promise<FotoParaIA[]> {
  const ids = [r.fotoPrincipal, ...r.fotos.map((f) => f.id).filter((id) => id !== r.fotoPrincipal)].filter(Boolean).slice(0, quantas);
  return (await Promise.all(ids.map((id) => buscarImagem(db, id)))).flatMap((f) => (f ? [{ mime: f.mime, bytes: f.bytes }] : []));
}

const somar = (db: Firestore, tarefa: Tarefa, usd: number) => somarGasto(db, tarefa, usd, Date.now()).catch((e) => console.error("ia_gasto", e));

const categoriaPeloNome = async (nome: string): Promise<CategoriaLida | null> => {
  try {
    for (const s of (await sugerirCategorias(nome)).slice(0, 3)) { const c = await lerCategoria(s.id); if (c.aceitaAnuncio) return c; }
  } catch { /* sem categoria a leitura segue: a pessoa escolhe na ficha */ }
  return null;
};

/** Olha as fotos e sugere nome, aparência, dados da ficha e o que vem na caixa. */
export async function lerFotos(db: Firestore, id: string, por: string): Promise<Rascunho | Recusa | FalhaDaTarefa> {
  const r = await buscarRascunho(db, id);
  if (!r) return { recusa: "nao_existe" };
  if (r.situacao === "publicado") return { recusa: "ja_publicado" };
  if (!r.fotos.length) return falhar("sem_foto", "Ponha pelo menos uma foto do produto antes.");
  const ia = await abrirIA(db, "ler_fotos", Date.now());
  if (!ia.ok) return falhar(ia.codigo, ia.texto);

  // Com a categoria conhecida, a IA já responde nos campos que o ML exige.
  let categoria = r.categoria ? await lerCategoria(r.categoria.id).catch(() => null) : r.produto.nome ? await categoriaPeloNome(r.produto.nome) : null;
  const resposta = await responderNoFormato({ chave: ia.chave, pedido: pedidoDaLeitura(entradaDaLeitura(r, categoria?.ficha ?? null)), fotos: await fotosReais(db, r, 4), esquema: ESQUEMA_DA_LEITURA, nome: "leitura", esforco: "medium", maxTokens: 12_000 });
  if (resposta.ok || resposta.usage) await somar(db, "ler_fotos", custoDoTexto(resposta.usage, "ler_fotos"));
  if (!resposta.ok) return falhar(resposta.erro.codigo, resposta.erro.texto);
  const leitura = lerLeitura(resposta.json);
  if (!leitura) return falhar("resposta_vazia", "A IA não conseguiu ler as fotos. Tente com uma foto mais nítida.");

  categoria ??= await categoriaPeloNome(leitura.buscaDeCategoria || leitura.nome);
  // Relê antes de juntar: a pessoa pode ter preenchido algo enquanto a IA pensava.
  const agora = (await buscarRascunho(db, id)) ?? r;
  const mudancas = juntarLeitura(agora, leitura);
  if (categoria) {
    mudancas.dados = ligarNaFicha(mudancas.dados as Rascunho["dados"], categoria.ficha);
    if (!agora.categoria) mudancas.categoria = { id: categoria.id, nome: categoria.nome, caminho: categoria.caminho, limiteTitulo: categoria.limiteTitulo };
  }
  return gravarMudancas(db, id, lerMudancas(mudancas, { preco: false }), por, Date.now());
}

export type Refazer = { parte: ParteDoAnuncio; pedido?: string; imagem?: number };

export function lerRefazer(v: unknown): Refazer | undefined {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const parte = PARTES_DO_ANUNCIO.find((p) => p === b.parte);
  if (!parte) return undefined;
  const imagem = Number(b.imagem), pedido = String(b.pedido ?? "").trim().slice(0, 600);
  return { parte, ...(pedido ? { pedido } : {}), ...(parte === "imagens" && Number.isInteger(imagem) && imagem >= 1 && imagem <= 7 ? { imagem } : {}) };
}

/** Escreve o anúncio inteiro, ou só uma parte com o pedido da pessoa. */
export async function escreverAnuncio(db: Firestore, id: string, por: string, refazer?: Refazer): Promise<Rascunho | Recusa | FalhaDaTarefa> {
  const r = await buscarRascunho(db, id);
  if (!r) return { recusa: "nao_existe" };
  if (r.situacao === "publicado") return { recusa: "ja_publicado" };
  if (!r.produto.nome) return falhar("sem_nome", "Escreva o nome do produto antes.");
  const ia = await abrirIA(db, "escrever", Date.now());
  if (!ia.ok) return falhar(ia.codigo, ia.texto);
  const resposta = await responderNoFormato({
    chave: ia.chave, pedido: pedidoDoAnuncio(entradaDoAnuncio(r, refazer)), fotos: await fotosReais(db, r, 2),
    esquema: refazer ? esquemaDaParte(refazer.parte) : ESQUEMA_DO_ANUNCIO, nome: "anuncio", esforco: refazer ? "low" : "medium", maxTokens: 20_000,
  });
  if (resposta.ok || resposta.usage) await somar(db, "escrever", custoDoTexto(resposta.usage, "escrever"));
  if (!resposta.ok) return falhar(resposta.erro.codigo, resposta.erro.texto);
  const anuncio = lerAnuncio(resposta.json, r.categoria?.limiteTitulo);
  if (!anuncio) return falhar("resposta_vazia", "A IA respondeu vazio. Tente de novo.");
  const agora = (await buscarRascunho(db, id)) ?? r;
  return gravarMudancas(db, id, lerMudancas(juntarAnuncio(agora, anuncio, refazer), { preco: false }), por, Date.now());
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
 * Gera uma das 7 imagens a partir da foto real, ou ajusta a versão escolhida.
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
