"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import { buscarTopicos, type Topico } from "@/lib/domain/ajuda";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { entender, type Entendimento, type SaberConhecido } from "@/lib/domain/robo/entender";
import { REGRAS_ADS } from "@/lib/domain/robo/regras-ads";
import { regrasEscritas, type MetasDoRobo } from "@/lib/domain/robo/regras-escritas";
import { NAO_SEI, responderCampanha, responderLista, type Resposta } from "@/lib/domain/robo/responder";
import { lerAds, useLeituraDoAds } from "./leitura";

export type RespostaDoRobo = Resposta & { topicos?: Topico[] };
export type Contexto = { aba: string; metas: MetasDoRobo; produtos: readonly string[]; saber: readonly (SaberConhecido & { resposta: string })[] };
export { useLeituraDoAds };

const SEM_LEITURA = "Não consegui ler o Mercado Livre agora. Tente de novo em um minuto.";
/** Palavras que só fazem sentido com as campanhas na mão: aí vale ler o Ads antes de entender. */
const PARECE_ADS = /\b(ads|campanha|campanhas|roas|verba|orçamento|orcamento|publicidade|clique|cliques|pauso|pausar|mexo|mexer)\b/i;

/** A resposta para uma pergunta escrita, lendo só o que ela precisa. */
export async function pensar(pergunta: string, ctx: Contexto): Promise<RespostaDoRobo> {
  const regras = regrasEscritas(REGRAS_ADS, ctx.metas);
  const ler = (campanhas: Parameters<typeof entender>[1]["campanhas"]) => entender(pergunta, { hoje: hojeNaOperacao(), aba: ctx.aba, campanhas, produtos: ctx.produtos, regras, saber: ctx.saber });

  let e: Entendimento = ler([]);
  let leitura = null;
  // Sem as campanhas não dá para saber se o nome citado é uma delas.
  if (e.assunto === "lista" || e.assunto === "campanha" || (e.assunto !== "saber" && e.assunto !== "promocao" && e.assunto !== "estoque" && (ctx.aba === "ads" || PARECE_ADS.test(pergunta) || e.assunto === "outro"))) {
    leitura = ctx.aba === "ads" || PARECE_ADS.test(pergunta) || e.assunto === "lista" ? await lerAds() : null;
    if (leitura) e = ler(leitura.campanhas);
  }

  switch (e.assunto) {
    case "saber": { const s = ctx.saber.find((x) => x.id === e.id)!; return { texto: s.resposta }; }
    case "regra": return { texto: regras.find((r) => r.id === e.id)!.resposta };
    case "campanha": return leitura ? responderCampanha(e, leitura) : { texto: SEM_LEITURA };
    case "lista": return leitura ? responderLista(e, leitura) : { texto: SEM_LEITURA };
    case "estoque": return estoque(pergunta);
    default: {
      const topicos = buscarTopicos(pergunta, ctx.aba);
      return topicos.length ? { texto: topicos.length > 1 ? "Achei estas respostas:" : "", topicos } : { texto: NAO_SEI, perguntarAoDono: true };
    }
  }
}

async function estoque(pergunta: string): Promise<RespostaDoRobo> {
  const r = await authedFetch(`/api/estoque/consulta?q=${encodeURIComponent(pergunta)}`, { cache: "no-store" }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { respostas?: string[] } | null;
  return j?.respostas?.length ? { texto: j.respostas.join("\n\n") } : { texto: "Não consegui conferir o estoque agora. Tente de novo em instantes." };
}
