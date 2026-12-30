import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { detectarAlteracoes, idDaAlteracao, reais, vezes, type CampanhaAgora, type FotoCampanha } from "@/lib/domain/ads-aprendizado";
import type { MotivoDaMudanca } from "@/lib/domain/ads-mudar";
import type { AdsAlteracao } from "@/lib/domain/types";
import type { MudancaFeita } from "./ads-mudar";

/**
 * REGISTRO AUTOMÁTICO das alterações de campanha (ver lib/domain/ads-aprendizado.ts).
 *
 * Roda a cada leitura da aba Ads (/api/ml/ads): compara a lista de campanhas
 * que o ML acabou de mandar com a última foto guardada e grava no histórico
 * (ads_alteracoes, o mesmo do registro manual) o que mudou, marcado como
 * automático. A foto fica em `ads_campanhas_foto/atual` — só o servidor lê
 * e grava.
 *
 * Transação: a aba pede o período atual e o anterior ao mesmo tempo, e as
 * duas leituras não podem gravar a mesma mudança duas vezes nem uma apagar
 * a foto da outra. O id de cada registro também é fixo (idDaAlteracao).
 */
export const COLECAO_FOTO = "ads_campanhas_foto";
const COLECAO_LOG = "ads_alteracoes";

export async function registrarAlteracoesDeCampanha(
  db: Firestore,
  campanhas: readonly CampanhaAgora[],
  produtoDaCampanha: ReadonlyMap<string, { id: string; nome: string }>,
  agora = Date.now(),
): Promise<number> {
  // Lista vazia é falha de leitura do ML, não "todas as campanhas sumiram".
  if (campanhas.length === 0) return 0;
  const ref = db.collection(COLECAO_FOTO).doc("atual");
  return db.runTransaction(async (tx) => {
    const atual = await tx.get(ref);
    const anterior = (atual.data()?.campanhas ?? {}) as Record<string, FotoCampanha>;
    const { alteracoes, foto } = detectarAlteracoes(anterior, campanhas, agora);
    for (const a of alteracoes) {
      const id = idDaAlteracao(a);
      const produto = produtoDaCampanha.get(a.campaignId);
      tx.set(db.collection(COLECAO_LOG).doc(id), {
        id,
        campaignId: a.campaignId,
        campaignName: a.campaignName,
        productId: produto?.id ?? "",
        productName: produto?.nome ?? a.campaignName,
        tipo: a.tipo,
        ...(a.valorAnterior ? { valorAnterior: a.valorAnterior } : {}),
        ...(a.valorNovo ? { valorNovo: a.valorNovo } : {}),
        nota: a.nota,
        origem: "automatico",
        createdBy: "automatico",
        createdByName: "Automático (Mercado Livre)",
        createdAt: a.createdAt,
      });
    }
    // Nada mudou: não regrava a foto (a aba lê a cada abertura; a cota de escrita é diária).
    if (alteracoes.length > 0 || JSON.stringify(foto) !== JSON.stringify(anterior)) tx.set(ref, { campanhas: foto, em: agora });
    return alteracoes.length;
  });
}

const NOTA: Record<MotivoDaMudanca, string> = { robo: "Mudada pelo Dash, na sugestão do robô.", mao: "Mudada pelo Dash, na mão.", desfazer: "Desfeita pelo Dash." };

/**
 * As mudanças que o Dash acabou de fazer, com o nome de quem fez. A foto já sai atualizada
 * junto: a próxima leitura da aba não pode registrar a mesma mudança como "automática".
 */
export async function registrarMudancasDoDash(db: Firestore, feitas: readonly MudancaFeita[], por: { email: string; nome: string }, motivo: MotivoDaMudanca, agora = Date.now()): Promise<void> {
  if (!feitas.length) return;
  // O produto da campanha vem do último registro dela: não vale ler o Estoque inteiro por isso.
  const produtos = new Map(await Promise.all([...new Set(feitas.map((f) => f.mudanca.id))].map(async (id) => {
    const d = (await db.collection(COLECAO_LOG).where("campaignId", "==", id).limit(1).get()).docs[0]?.data() as AdsAlteracao | undefined;
    return [id, d ? { productId: d.productId, productName: d.productName } : null] as const;
  })));
  const ref = db.collection(COLECAO_FOTO).doc("atual");
  await db.runTransaction(async (tx) => {
    const campanhas = { ...((await tx.get(ref)).data()?.campanhas ?? {}) } as Record<string, FotoCampanha>;
    for (const { mudanca: m, antes, depois } of feitas) {
      const createdAt = depois.atualizadaEm > antes.atualizadaEm ? depois.atualizadaEm : agora, fala = m.campo === "roas" ? vezes : reais, id = idDaAlteracao({ campaignId: m.id, createdAt, campo: m.campo === "roas" ? "roas" : "orcamento" });
      const registro: AdsAlteracao = {
        id, campaignId: m.id, campaignName: depois.nome, productId: "", productName: depois.nome, ...(produtos.get(m.id) ?? {}),
        tipo: m.campo === "roas" ? "roas_alvo" : "orcamento", ...(m.de > 0 ? { valorAnterior: fala(m.de) } : {}), valorNovo: fala(m.para), valores: { de: m.de, para: m.para },
        nota: NOTA[motivo], origem: "dash", createdBy: por.email, createdByName: por.nome || por.email, createdAt,
      };
      tx.set(db.collection(COLECAO_LOG).doc(id), registro);
      campanhas[m.id] = { nome: depois.nome, atualizadaEm: Math.max(depois.atualizadaEm, antes.atualizadaEm), orcamento: depois.verba, roas: depois.roas, status: depois.status, estrategia: campanhas[m.id]?.estrategia ?? "", peloDash: agora };
    }
    tx.set(ref, { campanhas, em: agora });
  });
}
