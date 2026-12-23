import "server-only";
import { urlDeItens } from "@/lib/ml/itens-em-lote";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";

/**
 * Código da FAMÍLIA de um anúncio com variações no modelo novo do ML (user
 * product). Na página de promoções, a linha que agrupa as cores mostra
 * "#4475849211511058" — a família —, não o MLB de cada cor; sem este mapa a
 * extensão dizia "anúncio sem cadastro" (varal, 29/11/2026).
 *
 * Devolve MLB do anúncio → "MLB<família>". Falha vira mapa vazio: a margem por
 * MLB continua funcionando.
 */
let cache: { em: number; chave: string; mapa: Record<string, string> } | null = null;
const VALIDADE_MS = 60 * 60 * 1000;

export async function codigosDeFamilia(mlbs: readonly string[]): Promise<Record<string, string>> {
  const chave = [...mlbs].sort().join(",");
  if (cache && cache.chave === chave && Date.now() - cache.em < VALIDADE_MS) return cache.mapa;
  const mapa: Record<string, string> = {};
  try {
    const token = await getValidMlAccessToken();
    for (let i = 0; i < mlbs.length; i += 20) {
      const r = await fetchML(urlDeItens(mlbs.slice(i, i + 20), "id,family_id"), {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store",
      }, { maxTentativas: 2 }).catch(() => null);
      if (!r?.ok) continue;
      for (const row of (await r.json()) as { body?: { id?: string; family_id?: number | string | null } }[]) {
        const id = String(row?.body?.id ?? "").toUpperCase();
        const familia = String(row?.body?.family_id ?? "").replace(/\D/g, "");
        if (id && familia.length >= 6) mapa[id] = `MLB${familia}`;
      }
    }
    cache = { em: Date.now(), chave, mapa };
  } catch { /* sem token ou ML fora: segue só com os MLBs */ }
  return mapa;
}
