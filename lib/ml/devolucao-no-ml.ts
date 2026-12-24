import "server-only";
import { fetchML } from "@/lib/ml/fetch-ml";
import { lerDevolucaoDoML, lerEnvio, lerHistorico, lerReclamacao, lerRevisoes, type EstadoNoML } from "@/lib/domain/devolucao-no-ml";

/**
 * Lê no ML o estado de UMA devolução a caminho — regras em
 * lib/domain/devolucao-no-ml.ts. Só leitura (GET); quem age é a trava
 * (lib/ml/trava-devolucao.ts).
 *
 * Com reclamação: a reclamação e a devolução dela; a conferência e o histórico
 * de ações só quando o pacote já chegou (ou o ML diz que há conferência), que
 * é quando eles decidem alguma coisa. Sem devolução na reclamação (ou sem
 * reclamação), o envio do pedido.
 */
const ML_API = "https://api.mercadolibre.com";

async function pegar(url: string, headers: Record<string, string>): Promise<{ http: number; json: unknown }> {
  const r = await fetchML(url, { headers, cache: "no-store" }, { maxTentativas: 1 }).catch(() => null);
  if (!r) return { http: 0, json: null };
  return { http: r.status, json: r.ok ? await r.json().catch(() => null) : null };
}

export type AlvoNoML = { mlb: string; claimId: string | null; envioId: string | null };

export async function lerDevolucaoNoML(alvo: AlvoNoML, headers: Record<string, string>): Promise<EstadoNoML> {
  const e: EstadoNoML = {};
  const claim = String(alvo.claimId ?? "").replace(/\D/g, "");
  if (claim) {
    const [c, d] = await Promise.all([
      pegar(`${ML_API}/post-purchase/v1/claims/${claim}`, headers),
      pegar(`${ML_API}/post-purchase/v2/claims/${claim}/returns`, headers),
    ]);
    e.reclamacao = lerReclamacao(c.http, c.json);
    e.devolucao = lerDevolucaoDoML(d.http, d.json, alvo.mlb);
    const dv = e.devolucao;
    if (dv.ok && dv.existe && (dv.temRevisao || dv.envios.some((s) => s.status === "delivered"))) {
      const devolucaoId = dv.id.replace(/\D/g, "");
      const [rv, h] = await Promise.all([
        devolucaoId ? pegar(`${ML_API}/post-purchase/v1/returns/${devolucaoId}/reviews`, headers) : Promise.resolve({ http: 0, json: null }),
        pegar(`${ML_API}/post-purchase/v1/claims/${claim}/actions-history`, headers),
      ]);
      e.revisoes = lerRevisoes(rv.http, rv.json);
      e.historico = lerHistorico(h.http, h.json);
    }
  }
  const envio = String(alvo.envioId ?? "").replace(/\D/g, "");
  if (envio && !(e.devolucao?.ok && e.devolucao.existe)) {
    const s = await pegar(`${ML_API}/shipments/${envio}`, { ...headers, "x-format-new": "true" });
    e.envioDoPedido = lerEnvio(s.http, s.json);
  }
  return e;
}
