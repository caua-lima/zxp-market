import "server-only";
import { getMlAccessToken } from "@/app/api/ml/token";
import type { AtendimentoDoRobo } from "@/lib/domain/robo/rotina";
import { log } from "@/lib/log";
import { listarConversasAguardando, listarPerguntasAbertas } from "@/lib/ml/atendimento";
import { fetchML } from "@/lib/ml/fetch-ml";
import { sellerIdAtual } from "@/lib/ml/vendedor";

/**
 * Quantos clientes esperam resposta e quantas reclamações estão abertas. Só contagem: nome e
 * mensagem de comprador não saem daqui. Cada parte pode falhar sozinha, e aí volta `null`.
 */
const TTL = 2 * 60_000;
const cache = new Map<string, { em: number; v: AtendimentoDoRobo }>();

async function reclamacoesAbertas(seller: string): Promise<AtendimentoDoRobo["reclamacoes"]> {
  const token = await getMlAccessToken();
  if (!token) return null;
  const r = await fetchML(`https://api.mercadolibre.com/post-purchase/v1/claims/search?player_role=respondent&player_user_id=${seller}&status=opened&sort=date_created:asc&limit=50`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" });
  if (!r.ok) throw new Error(`reclamações: o ML respondeu ${r.status}`);
  const j = (await r.json()) as { data?: { status?: string; date_created?: string }[]; paging?: { total?: number } }, lidas = j.data ?? [];
  // Confere o filtro: se o ML devolver fechada no meio, o total dele não serve.
  const abertas = lidas.filter((c) => c.status === "opened"), dias = abertas.map((c) => String(c.date_created ?? "").slice(0, 10)).filter(Boolean).sort();
  return { abertas: abertas.length === lidas.length ? Math.max(Number(j.paging?.total ?? 0), abertas.length) : abertas.length, desde: dias[0] ?? null };
}

export async function lerAtendimentoDoRobo(tenantId: string | null | undefined, agora = Date.now()): Promise<AtendimentoDoRobo> {
  const chave = tenantId ?? "raiz", guardado = cache.get(chave);
  if (guardado && agora - guardado.em < TTL) return guardado.v;
  const seller = await sellerIdAtual();
  const ou = <T>(o: string, p: Promise<T>): Promise<T | null> => p.catch((e) => { log.error("robo", { mensagem: `não leu ${o}`, erro: e instanceof Error ? e.message : String(e) }); return null; });
  const [perguntas, conversas, reclamacoes] = await Promise.all([
    ou("as perguntas", listarPerguntasAbertas(seller).then((x) => x.length)),
    ou("as conversas", listarConversasAguardando(seller).then((x) => (x.avisoParcial && !x.conversas.length ? null : x.conversas.length))),
    ou("as reclamações", reclamacoesAbertas(seller)),
  ]);
  const v = { perguntas, conversas, reclamacoes };
  // Leitura pela metade não fica guardada: a próxima tenta de novo.
  if (perguntas != null && conversas != null && reclamacoes) cache.set(chave, { em: agora, v });
  return v;
}
