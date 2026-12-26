import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { juntarPesquisa, semDados, type DadosDaDescricao } from "@/lib/domain/anuncio/achar-dados";
import { custoDaPesquisa } from "@/lib/domain/anuncio/custo-ia";
import { ESQUEMA_DA_PESQUISA, faltaPesquisar, lerPesquisa, marcaDaFicha, pedidoDaPesquisa } from "@/lib/domain/anuncio/pesquisa-web";
import { abrirIA } from "@/lib/ia/chave";
import { responderNoFormato } from "@/lib/ia/openai";
import { dadosGuardados, guardarDados, perguntasDoTexto } from "@/lib/ml/dados-que-faltam";
import { falhar, somar, type FalhaDaTarefa } from "./tarefas-ia";

/**
 * Os dados que o Mercado Livre não tem, achados na internet.
 *
 * Três caminhos, a mesma leitura: a IA pesquisa com a chave, o programa do ChatGPT
 * pesquisa no computador da pessoa, ou ela cola a resposta. O resultado fica guardado
 * pelo texto, junto com o que veio do ML, e não se paga duas vezes pela mesma pesquisa.
 */

const oQueTem = async (db: Firestore, texto: string, por: string): Promise<DadosDaDescricao> =>
  (await dadosGuardados(db, texto)) ?? semDados(perguntasDoTexto(texto).length, por, Date.now());

export async function pesquisarDados(db: Firestore, e: { titulo: string; texto: string; por: string }): Promise<DadosDaDescricao | FalhaDaTarefa> {
  const perguntas = perguntasDoTexto(e.texto), tem = await oQueTem(db, e.texto, e.por);
  if (!faltaPesquisar(perguntas, tem.dados).length) return tem;
  const ia = await abrirIA(db, "pesquisar", Date.now());
  if (!ia.ok) return falhar(ia.codigo, ia.texto);
  const r = await responderNoFormato({
    chave: ia.chave, pedido: pedidoDaPesquisa({ titulo: e.titulo, texto: e.texto, perguntas, dados: tem }), esquema: ESQUEMA_DA_PESQUISA, nome: "pesquisa",
    esforco: "medium", maxTokens: 16_000, prazoMs: 270_000, pesquisar: true,
  });
  if (r.ok || r.usage) await somar(db, "pesquisar", custoDaPesquisa(r.usage, r.buscas ?? 0));
  if (!r.ok) return falhar(r.erro.codigo, r.erro.texto);
  // Respondeu de memória, sem buscar nada: não vale.
  if (!r.buscas && !r.paginas.length) return falhar("sem_pesquisa", "A IA respondeu sem pesquisar. Tente de novo.");
  const achados = lerPesquisa(r.json, { perguntas, marca: marcaDaFicha(tem.fontes), paginas: r.paginas });
  return guardarDados(db, e.texto, { ...tem, dados: juntarPesquisa(tem.dados, achados), pesquisado: Date.now() });
}

/**
 * A resposta que veio do ChatGPT da pessoa. Colada, não dá pra saber se ele pesquisou:
 * sem nenhum dado que sirva, é `null` e ela tenta de novo. Pelo programa vêm as
 * `paginas` que ele abriu: aí "não achei" também é resposta, e fica guardada.
 */
export async function colarDados(db: Firestore, e: { texto: string; resposta: unknown; por: string; paginas?: readonly string[] }): Promise<DadosDaDescricao | null> {
  const perguntas = perguntasDoTexto(e.texto), tem = await oQueTem(db, e.texto, e.por);
  const achados = lerPesquisa(e.resposta, { perguntas, marca: marcaDaFicha(tem.fontes), paginas: e.paginas });
  return achados.some(Boolean) || e.paginas?.length ? guardarDados(db, e.texto, { ...tem, dados: juntarPesquisa(tem.dados, achados), pesquisado: Date.now() }) : null;
}
