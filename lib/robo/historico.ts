import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import type { FotoCampanha } from "@/lib/domain/ads-aprendizado";
import { blocosQueFaltam, semTarifa } from "@/lib/domain/robo/diario";
import { resumirHistorico, type Configuracao, type ResumoDoHistorico } from "@/lib/domain/robo/historico";
import { lerColadas, mudancasDe, registrosDasColadas, type MudancaColada } from "@/lib/domain/robo/mudancas";
import type { AdsAlteracao } from "@/lib/domain/types";
import { COLECAO_FOTO } from "@/lib/ml/ads-alteracoes-auto";
import { COLECAO_DIARIO, lerDiario } from "@/lib/ml/ads-diario";

/**
 * O que o robô aprendeu com as mudanças de campanha (lib/domain/robo/historico.ts), pronto.
 *
 *   ads_diario/resumo   → o resultado, refeito uma vez por dia ou quando uma campanha muda
 *   ads_diario/antigas  → as mudanças de antes do Dash, do histórico que o ML mostra na campanha
 *
 * Refazer lê meses de diário. Abrir o robô, não: são dois documentos.
 */
export const COMECO_DO_DIARIO = "2026-09-01";
/** Sobe quando a conta muda: o resumo guardado com a conta velha não serve. */
const VERSAO = 3;

export type HistoricoDoRobo = { hoje: string; /** Dias do diário ainda por ler no Mercado Livre. */ faltam: number; /** Quantas mudanças vieram de antes do Dash. */ antigas: number; h: ResumoDoHistorico | null };
type Guardado = { versao: number; dia: string; em: number; lidos: Record<string, number>; antigas: number; json: string };

const docs = (db: Firestore) => ({ resumo: db.collection(COLECAO_DIARIO).doc("resumo"), antigas: db.collection(COLECAO_DIARIO).doc("antigas"), foto: db.collection(COLECAO_FOTO).doc("atual") });
const faltam = (hoje: string, lidos: Readonly<Record<string, number>>) => blocosQueFaltam(COMECO_DO_DIARIO, hoje, Object.fromEntries(Object.entries(lidos).map(([d, em]) => [d, { em }]))).flat().length;
const lerAntigas = (d: FirebaseFirestore.DocumentData | undefined): MudancaColada[] => (typeof d?.json === "string" ? (JSON.parse(d.json) as MudancaColada[]) : []);

export async function historicoDoRobo(db: Firestore, { hoje, agora = Date.now(), refazer = false }: { hoje: string; agora?: number; refazer?: boolean }): Promise<HistoricoDoRobo> {
  const r = docs(db), [g, foto] = await db.getAll(r.resumo, r.foto), guardado = g.data() as Guardado | undefined;
  if (!refazer && guardado?.versao === VERSAO && guardado.dia === hoje && guardado.em >= Number(foto.data()?.em ?? 0)) {
    return { hoje, faltam: faltam(hoje, guardado.lidos), antigas: guardado.antigas, h: JSON.parse(guardado.json) as ResumoDoHistorico | null };
  }
  const [diario, registros, a] = await Promise.all([lerDiario(db, COMECO_DO_DIARIO, hoje), db.collection("ads_alteracoes").where("createdAt", ">=", Date.parse(`${COMECO_DO_DIARIO}T00:00:00-03:00`)).get(), r.antigas.get()]);
  const doDash = registros.docs.map((d) => ({ ...(d.data() as AdsAlteracao), id: d.id })), antigas = lerAntigas(a.data());
  const campanhas = (foto.data()?.campanhas ?? {}) as Record<string, FotoCampanha>, config: Configuracao = Object.fromEntries(Object.entries(campanhas).map(([id, c]) => [id, { roas: c.roas, verba: c.orcamento, nome: c.nome }]));
  const h = resumirHistorico({ dias: diario.dias, mudancas: mudancasDe([...doDash, ...registrosDasColadas(antigas, doDash)]), agora: config, hoje, nomes: diario.nomes });
  // Dia sem a tarifa conta como nunca lido: é assim que a tela sabe que ainda falta completar.
  const lidos = Object.fromEntries(Object.entries(diario.dias).map(([d, v]) => [d, semTarifa(v) ? 0 : v.em])), novo: Guardado = { versao: VERSAO, dia: hoje, em: agora, lidos, antigas: antigas.length, json: JSON.stringify(h) };
  await r.resumo.set(novo);
  return { hoje, faltam: faltam(hoje, lidos), antigas: antigas.length, h };
}

export type Importacao = { naoEntendi: string[]; guardadas: number };
/** Guarda as mudanças coladas. Uma linha que não dá para entender e nada é guardado: histórico pela metade ensinaria errado. */
export async function guardarAntigas(db: Firestore, texto: string): Promise<Importacao> {
  const r = docs(db), foto = await r.foto.get(), campanhas = (foto.data()?.campanhas ?? {}) as Record<string, FotoCampanha>;
  const { mudancas, naoEntendi } = lerColadas(texto, Object.fromEntries(Object.entries(campanhas).map(([id, c]) => [id, c.nome])));
  if (naoEntendi.length || !mudancas.length) return { naoEntendi, guardadas: 0 };
  await r.antigas.set({ json: JSON.stringify(mudancas) });
  return { naoEntendi, guardadas: mudancas.length };
}
