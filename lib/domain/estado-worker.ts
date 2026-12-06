/**
 * Estado semântico de uma chamada do worker (N06).
 *
 * Antes a rota respondia 200 com `ok:false` e o workflow só olhava o HTTP: uma
 * varredura quebrada por dias parecia verde. Agora cada etapa diz como terminou
 * e o conjunto vira um estado só, que o workflow confere.
 */

export type EtapaDoWorker = "ok" | "parcial" | "falha" | "adiada";
export type EstadoDoWorker = "ok" | "parcial" | "falha";

/** Teto da chamada: a Vercel corta em 60 s (maxDuration); 10 s de folga pro carimbo e a resposta. */
export const PRAZO_DO_WORKER_MS = 50_000;

/** As varreduras sem as quais nada sai: inbox do webhook e outbox de push. */
const ESSENCIAIS = ["inbox", "entregas"];

/**
 * - falha: alguma etapa essencial falhou, ou TODAS falharam;
 * - parcial: alguma etapa não essencial falhou, ou alguma terminou pela metade/adiada;
 * - ok: tudo completo.
 */
export function estadoDoWorker(etapas: Record<string, EtapaDoWorker>): EstadoDoWorker {
  const nomes = Object.keys(etapas);
  if (nomes.length === 0) return "falha";
  if (ESSENCIAIS.some((n) => etapas[n] === "falha")) return "falha";
  if (nomes.every((n) => etapas[n] === "falha")) return "falha";
  if (nomes.some((n) => etapas[n] !== "ok")) return "parcial";
  return "ok";
}
