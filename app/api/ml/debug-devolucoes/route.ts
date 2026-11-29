import { rotaDeDiagnostico } from "@/lib/diagnostico";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getMlAccessToken } from "../token";
import { sellerIdAtual } from "@/lib/ml/vendedor";

const ML_API = "https://api.mercadolibre.com";

/**
 * Diagnóstico das devoluções (29/11/2026). `?probe=filtros` testa os filtros que
 * a busca de reclamações aceita; `?claim=ID` traz o detalhe de uma, a devolução
 * dela, o envio de volta e quanto custou; `?envio=ID` só o custo de um envio.
 * Passa por rotaDeDiagnostico: só admin, auditado, sem dado pessoal.
 */
export const GET = rotaDeDiagnostico("debug-devolucoes", async (req) => {
  const token = await getMlAccessToken();
  if (!token) return { corpo: { error: "sem token" }, status: 400 };
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json", "x-format-new": "true" };
  const url = new URL(req.url);
  const pegar = async (u: string) => {
    const r = await fetchML(u, { headers, cache: "no-store" }, { maxTentativas: 1 }).catch(() => null);
    return { url: u.replace(ML_API, ""), status: r?.status ?? 0, body: r ? await r.json().catch(() => null) : null };
  };

  const claim = (url.searchParams.get("claim") ?? "").replace(/\D/g, "");
  const envio = (url.searchParams.get("envio") ?? "").replace(/\D/g, "");
  if (envio) {
    return { corpo: { envio: await pegar(`${ML_API}/shipments/${envio}`), custos: await pegar(`${ML_API}/shipments/${envio}/costs`) } };
  }
  if (claim) {
    return {
      corpo: {
        claim: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}`),
        devolucao: await pegar(`${ML_API}/post-purchase/v2/claims/${claim}/returns`),
        custoDaDevolucao: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}/charges/return-cost`),
        quemPaga: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}/detail`),
        resolucoes: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}/expected-resolutions`),
      },
    };
  }
  const seller = await sellerIdAtual();
  const base = `${ML_API}/post-purchase/v1/claims/search`;
  // ?q=<filtros> testa outra combinação (SELLER vira o id da própria conta).
  const q = (url.searchParams.get("q") ?? "").replace(/[^A-Za-z0-9_=&.,:\-]/g, "").replace(/SELLER/g, seller);
  const testes = q ? [`${base}?${q}`] : [
    `${base}?status=opened&limit=50`,
    `${base}?status=closed&limit=50&sort=date_created,desc`,
    `${base}?players.role=respondent&players.user_id=${seller}&limit=50&sort=date_created,desc`,
    `${base}?type=returns&limit=20`,
    `${base}?stage=claim&limit=5`,
    `${base}?resource=order&limit=5`,
  ];
  const resultados = [];
  for (const t of testes) {
    const r = await pegar(t);
    const b = r.body as { data?: Record<string, unknown>[]; paging?: { total?: number }; message?: string } | null;
    resultados.push({
      url: r.url.replace(seller, "SELLER"), status: r.status, total: b?.paging?.total ?? null, erro: r.status >= 400 ? b?.message : undefined,
      amostra: (b?.data ?? []).slice(0, 50).map((c) => ({
        id: c.id, type: c.type, stage: c.stage, status: c.status, reason: c.reason_id, resource: c.resource, resource_id: c.resource_id,
        criada: c.date_created, mudou: c.last_updated, relacionadas: c.related_entities, resolucao: c.resolution, fulfilled: c.fulfilled,
      })),
    });
  }
  return { corpo: { resultados } };
});
