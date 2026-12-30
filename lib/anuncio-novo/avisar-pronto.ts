import "server-only";
import { destinoDoAviso } from "@/lib/domain/destino-notificacao";
import type { SalePushPayload } from "@/lib/domain/notifications";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { IMAGENS } from "@/lib/domain/anuncio/imagens";
import { resumir, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { quemPode } from "@/lib/quem-pode";

/**
 * A equipe terminou um anúncio: quem publica recebe o aviso, com o anúncio a um
 * toque. Direcionado (só pra quem pode publicar, e não pra quem marcou) e no
 * máximo um por anúncio por dia: marcar, desmarcar e marcar de novo não repete.
 *
 * O preço não aparece: o texto vai pra tela bloqueada do celular.
 */
export function textoDoPronto(r: Rascunho): { title: string; body: string } {
  const { nome, titulo, variacao, imagensProntas } = resumir(r);
  const produto = [nome || titulo || "Anúncio", variacao].filter(Boolean).join(" · ");
  if (r.refaz) return { title: "Anúncio refeito, pronto pra aplicar", body: `${produto}. ${imagensProntas} de ${IMAGENS.length} imagens. Compare o antes e o depois e aplique.` };
  return { title: "Anúncio pronto pra publicar", body: `${produto}. ${imagensProntas} de ${IMAGENS.length} imagens. ${r.precoDefinido ? "Falta só você publicar." : "Falta você definir o preço e publicar."}` };
}

/** Não lança: o anúncio já está marcado como pronto, e aviso que falha não desfaz isso. */
export async function avisarAnuncioPronto(r: Rascunho, por: string, agora = Date.now()): Promise<boolean> {
  try {
    const audiencia = (await quemPode("publicar_anuncio")).filter((e) => e !== por.trim().toLowerCase());
    if (!audiencia.length) return false;
    const { title, body } = textoDoPronto(r), dedupeKey = `listing_ready:${r.id}:${hojeNaOperacao(agora)}`, deepLink = destinoDoAviso("listing_ready", { anuncioId: r.id });
    const payload: SalePushPayload = { eventId: dedupeKey, type: "listing_ready", title, body, tag: `anuncio-${r.id}`, deepLink, timestamp: new Date(agora).toISOString() };
    await criarEventoEPublicar(
      { type: "listing_ready", severity: "info", entityType: "listing", entityId: r.id, dedupeKey, title, body, deepLink, financialState: "unavailable" },
      especDoPush(dedupeKey, "listing_ready", payload, false, { audiencia, origem: "anuncio:pronto", atualizaEvento: false }),
      { audiencia },
    );
    return true;
  } catch (e) {
    console.error("[anuncio] não consegui avisar que está pronto", e instanceof Error ? e.message : e);
    return false;
  }
}
