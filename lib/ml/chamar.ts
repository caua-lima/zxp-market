import "server-only";
import { fetchML } from "./fetch-ml";

/**
 * Uma conversa com o Mercado Livre que nunca lança: sem resposta vira status 0,
 * e quem chamou decide o que isso significa.
 *
 * Só repete quando pedirem. Repetir uma criação ou uma troca às cegas poderia
 * fazer duas vezes.
 */
export type Bruto = Record<string, unknown>;
export type Resposta = { status: number; json: Bruto };

const API = "https://api.mercadolibre.com";

export async function chamar(token: string, caminho: string, method: "GET" | "POST" | "PUT", corpo?: unknown, tentativas = 1): Promise<Resposta> {
  const arquivo = corpo instanceof FormData;
  const r = await fetchML(`${API}${caminho}`, {
    method, cache: "no-store", headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(corpo && !arquivo ? { "Content-Type": "application/json" } : {}) },
    ...(corpo ? { body: arquivo ? corpo : JSON.stringify(corpo) } : {}),
  }, { maxTentativas: tentativas, timeoutMs: 30_000 }).catch(() => null);
  return r ? { status: r.status, json: ((await r.json().catch(() => null)) as Bruto | null) ?? {} } : { status: 0, json: {} };
}

export const deuCerto = (r: Resposta) => r.status >= 200 && r.status < 300;
export const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
