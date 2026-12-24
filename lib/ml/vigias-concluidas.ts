import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { concluidaVisivel, conclusaoDaVigia, limiteValido } from "@/lib/domain/agenda-full";
import { diaDaColeta, situacaoDoEnvio, type EnvioFullML } from "@/lib/domain/envios-full-ml";
import { COLECAO_VIGIAS, DOC_DA_EXTENSAO } from "@/lib/ml/vigia-agenda-full";

/**
 * VIGIA DE DATA CONCLUÍDA (lib/domain/agenda-full.ts › conclusaoDaVigia): o
 * envio vigiado ganhou coleta até o dia limite — sai da lista da extensão
 * (`ativa: false`) e fica no cartão como "Concluída" por uns dias. A que já
 * passou desse prazo é apagada aqui.
 */
export async function concluirVigiasAgendadas(db: Firestore, envios: readonly EnvioFullML[], agora: number): Promise<string[]> {
  const snap = await db.collection(COLECAO_VIGIAS).get();
  const porId = new Map(envios.map((e) => [e.id, e]));
  const concluidas: string[] = [];
  const escritas: Promise<unknown>[] = [];
  for (const d of snap.docs) {
    if (d.id === DOC_DA_EXTENSAO) continue;
    const v = d.data() as { inboundId?: string; ativa?: boolean; limite?: string; concluida?: { em?: number } };
    if (v.ativa === true) {
      const id = String(v.inboundId ?? d.id);
      const envio = porId.get(id);
      if (!envio) continue;
      const coleta = conclusaoDaVigia(limiteValido(v.limite) || "", situacaoDoEnvio(envio, agora), diaDaColeta(envio));
      if (!coleta) continue;
      escritas.push(d.ref.update({ ativa: false, concluida: { em: agora, coleta, coletaEm: envio.coletaEm ?? null }, "alarme.silenciadoEm": agora }));
      concluidas.push(id);
    } else if (v.concluida && !concluidaVisivel(v.concluida.em, agora)) {
      escritas.push(d.ref.delete());
    }
  }
  await Promise.all(escritas);
  return concluidas;
}
