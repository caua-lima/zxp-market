/**
 * N08 — o aparelho como última barreira contra a mesma mensagem exibida duas vezes.
 *
 * A prevenção de verdade é no servidor (outbox idempotente, lápide, TTL do
 * provedor). Mas há uma janela que nenhum servidor fecha: o FCM aceitou, o
 * processo morreu antes de gravar o resultado, e o retry manda de novo. A `tag`
 * só substitui uma notificação ainda presente na barra — se a pessoa já tinha
 * dispensado, a repetida aparece de novo.
 *
 * Cada mensagem leva identidade (`eventId`), revisão de apresentação
 * (`revisao`: o resumo de rajada atualizado é revisão NOVA, não duplicata) e
 * prazo absoluto (`expiraEm`). O Service Worker guarda as identidades exibidas
 * num armazenamento persistente e só as grava DEPOIS de `showNotification`
 * dar certo — uma falha de exibição nunca esconde uma mensagem que não apareceu.
 *
 * Repetida ou vencida não é engolida em silêncio: o WebKit cancela a inscrição
 * de quem recebe push sem notificação visível. O Service Worker mostra o mínimo
 * e fecha (o mesmo `exibirEFechar` do push vazio).
 *
 * As funções vão pro Service Worker pelo TEXTO (`toString`): nada de import,
 * constante de módulo ou função vizinha dentro delas.
 */

export function identidadeDaApresentacao(d: { eventId?: string; revisao?: string }): string {
  const id = String(d.eventId || "");
  if (!id) return "";
  return id + "#" + String(d.revisao || "1");
}

export function decidirExibicao(
  d: { eventId?: string; revisao?: string; expiraEm?: string },
  agora: number,
  exibidos: Record<string, number>,
): "exibir" | "vencida" | "repetida" {
  const id = d.eventId ? String(d.eventId) + "#" + String(d.revisao || "1") : "";
  // Sem identidade (teste do diagnóstico, mensagem antiga): exibe sempre.
  if (!id) return "exibir";
  const prazo = Number(d.expiraEm);
  // 2 min de tolerância pro relógio do aparelho adiantado.
  if (Number.isFinite(prazo) && prazo > 0 && agora > prazo + 2 * 60_000) return "vencida";
  if (exibidos && typeof exibidos[id] === "number") return "repetida";
  return "exibir";
}

/** Acrescenta a identidade exibida e poda: no máximo 200, por no máximo 3 dias (o TTL do FCM é bem menor). */
export function registrarExibido(exibidos: Record<string, number>, id: string, agora: number): Record<string, number> {
  const limite = agora - 3 * 24 * 3600 * 1000;
  const lista = Object.entries(exibidos || {})
    .filter((e) => typeof e[1] === "number" && e[1] >= limite)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 199);
  const novo: Record<string, number> = {};
  for (const [k, v] of lista) novo[k] = v;
  if (id) novo[id] = agora;
  return novo;
}
