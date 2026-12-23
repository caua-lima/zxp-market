import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { detectarAlteracoes, idDaAlteracao, type CampanhaAgora, type FotoCampanha } from "@/lib/domain/ads-aprendizado";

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
