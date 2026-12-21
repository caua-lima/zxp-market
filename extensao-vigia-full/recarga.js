/**
 * RECARGA SOZINHA (pedido do dono, 21/12/2026: "não quero ter esse trabalho").
 *
 * A extensão é carregada da pasta do projeto (chrome://extensions › "Carregar
 * sem compactação"). Quando a pasta é atualizada (git pull), o Chrome segue
 * com a versão antiga até alguém clicar no ↻. Aqui a própria extensão percebe:
 * o manifest.json lido agora vem do DISCO, e o que está em uso é o da memória.
 * Versão diferente = a pasta mudou.
 *
 * Puro (sem chrome.*): testado em lib/domain/recarga-extensao.test.ts. Quem lê
 * o disco e recarrega é o background.js.
 */

/** O manifest do disco, ou null se não for um manifest inteiro (git no meio da escrita). */
export function lerManifesto(texto) {
  try {
    const m = JSON.parse(texto);
    return m && typeof m.version === "string" && m.version && m.background && m.background.service_worker ? m : null;
  } catch {
    return null;
  }
}

/** Os arquivos sem os quais a versão nova não sobe — conferidos antes de recarregar. */
export function arquivosDoManifesto(m) {
  const lista = [
    m.background && m.background.service_worker,
    m.action && m.action.default_popup,
    ...(m.content_scripts || []).flatMap((c) => c.js || []),
    ...(m.web_accessible_resources || []).flatMap((r) => r.resources || []),
  ];
  return [...new Set(lista.filter((a) => typeof a === "string" && a && !a.includes("*")))];
}

/**
 * O que fazer nesta volta (a vigia confere a cada 30 s).
 *
 * - "nada": mesma versão, disco ilegível, ou já tentou esta versão (recarregar
 *   de novo não ia adiantar e viraria um vai e volta sem fim);
 * - "esperar": versão nova vista pela primeira vez (só vale se continuar lá na
 *   volta seguinte: o git pode estar no meio), ou a extensão está em uso —
 *   alarme do Full tocando ou janelinha aberta;
 * - "recarregar".
 *
 * @param {{ emUso: string, noDisco: string | null, vistaAntes?: string | null, tentada?: string | null, ocupada?: boolean }} e
 * @returns {"nada" | "esperar" | "recarregar"}
 */
export function decidirRecarga({ emUso, noDisco, vistaAntes = null, tentada = null, ocupada = false }) {
  if (!noDisco || noDisco === emUso || noDisco === tentada) return "nada";
  if (vistaAntes !== noDisco || ocupada) return "esperar";
  return "recarregar";
}
