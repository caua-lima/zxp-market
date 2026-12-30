"use client";

import { MUDAR_ADS_PELO_DASH, mudancaDaDecisao } from "@/lib/domain/ads-mudar";
import type { DecisaoAds } from "@/lib/domain/robo/regras-ads";
import { useLeituraDoAds } from "@/components/robo/leitura";
import { abrirMudancas, marca, useMudar, type Sugerida } from "./mudar";

/** Nulo = nada para aplicar por aqui, ou os botões estão escondidos. */
export const sugeridaDe = (d: DecisaoAds): Sugerida | null => { const m = MUDAR_ADS_PELO_DASH ? mudancaDaDecisao(d) : null; return m && { ...m, porque: d.porque, avisos: d.avisos }; };

/** Aplica a sugestão do robô. Some quando a sugestão já não vale: resposta velha na conversa não manda mudar. */
export function BotaoDeAplicar({ d }: { d: DecisaoAds }) {
  const { feitas } = useMudar(), { pronta } = useLeituraDoAds(), m = sugeridaDe(d);
  if (!m) return null;
  if (feitas.has(marca(m))) return <span role="status">✓ Aplicada</span>;
  const agora = pronta?.analise.decisoes.find((x) => x.id === d.id);
  if (agora && (agora.acao !== d.acao || agora.para !== d.para)) return null;
  return <button type="button" className="btn btn-primary btn-xs" onClick={(e) => { e.stopPropagation(); abrirMudancas([m]); }}>Aplicar no Mercado Livre</button>;
}

/** Todas as sugestões de ROAS e verba, numa lista para conferir antes. */
export function BotaoDeAplicarVarias({ decisoes, classe = "btn btn-primary btn-sm" }: { decisoes: readonly DecisaoAds[]; classe?: string }) {
  const { feitas } = useMudar(), todas = decisoes.flatMap((d) => { const m = sugeridaDe(d); return m && !feitas.has(marca(m)) ? [m] : []; });
  return todas.length < 2 ? null : <button type="button" className={classe} onClick={() => abrirMudancas(todas)}>Aplicar {todas.length} sugestões</button>;
}
