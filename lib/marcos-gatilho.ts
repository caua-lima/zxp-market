import { log } from "@/lib/log";
import "server-only";
import { verificarMarcos, type ResultadoMarcos } from "@/lib/marcos-run";
import { cabecalhoDaEmpresaAtual } from "@/lib/empresas";

/**
 * Busca os números do mês e dispara a checagem de marcos.
 *
 * ─── POR QUE ISTO É COMPARTILHADO ───────────────────────────────────────
 *
 * A checagem rodava só no cron diário, e isso tinha um custo que não estava
 * escrito em lugar nenhum: passar de R$ 10 mil às 14h de terça só era
 * comemorado às 6h de quarta. Uma comemoração que chega no dia seguinte não é
 * comemoração, é relatório.
 *
 * Agora o sync também dispara — e o sync roda a cada 15 minutos enquanto o
 * painel está aberto. O mesmo código nos dois lugares, porque duas cópias
 * divergiriam na primeira correção.
 *
 * ─── POR QUE PASSA PELO ENDPOINT DE MÉTRICAS ────────────────────────────
 *
 * É de lá que sai o faturamento que o Dashboard mostra. Somar por conta
 * própria aqui criaria uma segunda definição, e o marco comemoraria um número
 * que não bate com a tela.
 */

export type Metricas = {
  faturamentoLiquido?: number;
  hoje?: { faturamentoLiquido?: number };
  serieDiaria?: { data: string; faturamento: number }[];
};

/** Hoje no fuso BR, yyyy-mm-dd. */
export function hojeBR(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

/**
 * @param origem  base da URL da própria aplicação.
 * @param auth    header Authorization a repassar — o endpoint de métricas
 *   exige acesso, e sem repassar ele responde 401. Foi essa falta que segurou
 *   os marcos por semanas.
 */
export async function dispararMarcos(
  origem: string,
  auth: string | null,
): Promise<ResultadoMarcos | null> {
  const hoje = hojeBR();
  const mes = hoje.slice(0, 7);

  let m: Metricas | null = null;
  try {
    const r = await fetch(`${origem}/api/ml/metrics?month=${mes}&dia=${hoje}`, {
      headers: { ...(auth ? { Authorization: auth } : {}), ...cabecalhoDaEmpresaAtual() },
      cache: "no-store",
      // O worker tem orçamento de 60 s pra tudo: métricas lentas não podem comê-lo inteiro.
      signal: AbortSignal.timeout(20_000),
    });
    if (r.ok) m = (await r.json()) as Metricas;
    else log.error("marcos", { mensagem: "metricas indisponiveis", detalhe: r.status });
  } catch (err) {
    log.error("marcos", { mensagem: "metricas falharam", erro: err });
  }

  try {
    /**
     * Mesmo sem métricas a checagem segue: a subida de nível no MercadoLíder
     * não depende de faturamento nenhum, e amarrar as duas foi o bug que
     * segurou o aviso do selo.
     */
    const r = await verificarMarcos({
      faturamentoMes: m ? Number(m.faturamentoLiquido ?? 0) : null,
      mes,
      faturamentoHoje: m?.hoje ? Number(m.hoje.faturamentoLiquido ?? 0) : null,
      hoje,
      serieDiaria: m?.serieDiaria ?? [],
    });
    // Sem métricas os degraus nem foram olhados: isso é pendência, não "nada a avisar".
    if (!m) r.pendentes.push("metricas");
    return r;
  } catch (err) {
    log.error("marcos", { mensagem: "falharam", erro: err });
    return null;
  }
}

// ── Gatilho durável (N02) ────────────────────────────────────────────────
//
// O sync só roda com o painel aberto, e o cron é diário: com o painel fechado,
// uma venda que passava de R$ 15 mil esperava até o dia seguinte pra ser vista.
// O webhook não calcula marcos (a soma do mês não cabe antes do ACK): ele só
// DEIXA ANOTADO que algo mudou. O worker (a cada ~5 min) lê a anotação e avalia.
// Anotação em documento, não em memória: sobrevive a processo morto e a deploy.

const GATILHO = { colecao: "marcos_estado", doc: "gatilho" };

/** Intervalo da reconciliação independente: mesmo sem gatilho, avalia de tempos em tempos. Menor que FRESCOR_MARCOS_MS. */
export const RECONCILIACAO_MARCOS_MS = 20 * 60_000;
/** Concessão de uma avaliação em andamento: se o worker morrer, outro assume depois disto. */
const CONCESSAO_MS = 3 * 60_000;

/**
 * Anota que o faturamento pode ter mudado. Barata (um merge) e idempotente:
 * dez pedidos seguidos viram uma avaliação só. Nunca lança — perder a anotação
 * só adia pra reconciliação periódica.
 */
export async function pedirReavaliacaoDeMarcos(agora = Date.now()): Promise<void> {
  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    await getAdminDb().collection(GATILHO.colecao).doc(GATILHO.doc).set({ pendente: true, pedidoEm: agora }, { merge: true });
  } catch (err) {
    log.error("marcos", { mensagem: "gatilho nao anotado", erro: err });
  }
}

/**
 * A anotação do webhook é sobre FATURAMENTO: só baixa quando os degraus foram
 * de fato avaliados e publicados. Pendência de reputação ou recorde não segura
 * a anotação — a reconciliação periódica cobre essas.
 */
export function faturamentoAvaliado(r: ResultadoMarcos | null): boolean {
  if (!r) return false;
  return !r.pendentes.some((p) => p === "degraus" || p === "metricas" || /^(mes|dia):/.test(p));
}

/** O que a anotação diz agora: avaliar ou não, e por quê. Pura — testada à parte. */
export function decidirAvaliacaoDeMarcos(g: {
  pendente?: boolean; pedidoEm?: number; avaliadoEm?: number; concessaoAte?: number;
} | null, agora: number): { avaliar: boolean; motivo: "gatilho" | "reconciliacao" | "em_andamento" | "em_dia" } {
  if (g?.concessaoAte && g.concessaoAte > agora) return { avaliar: false, motivo: "em_andamento" };
  if (g?.pendente) return { avaliar: true, motivo: "gatilho" };
  if (!g?.avaliadoEm || agora - g.avaliadoEm >= RECONCILIACAO_MARCOS_MS) return { avaliar: true, motivo: "reconciliacao" };
  return { avaliar: false, motivo: "em_dia" };
}

/**
 * Chamado pelo worker: se há gatilho pendente (ou a reconciliação venceu),
 * reivindica com concessão e avalia. Uma avaliação por vez; a anotação só é
 * baixada se nenhum pedido novo chegou DEPOIS de a avaliação começar.
 */
export async function avaliarMarcosSeDevido(
  origem: string,
  auth: string | null,
  agora = Date.now(),
): Promise<{ avaliou: boolean; motivo: string; resultado?: ResultadoMarcos | null }> {
  const { getAdminDb } = await import("@/lib/firebase/admin");
  const db = getAdminDb();
  const ref = db.collection(GATILHO.colecao).doc(GATILHO.doc);
  const reivindicado = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const g = snap.exists ? (snap.data() as Parameters<typeof decidirAvaliacaoDeMarcos>[0]) : null;
    const d = decidirAvaliacaoDeMarcos(g, agora);
    if (!d.avaliar) return d;
    tx.set(ref, { concessaoAte: agora + CONCESSAO_MS, iniciadoEm: agora }, { merge: true });
    return d;
  });
  if (!reivindicado.avaliar) return { avaliou: false, motivo: reivindicado.motivo };

  const resultado = await dispararMarcos(origem, auth);
  const concluiu = faturamentoAvaliado(resultado);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const g = snap.data() ?? {};
    const pedidoDepois = Number(g.pedidoEm ?? 0) > agora;
    tx.set(ref, {
      concessaoAte: 0,
      // Pedido que chegou durante a avaliação mantém a anotação: a próxima rodada pega.
      pendente: pedidoDepois || !concluiu,
      ...(concluiu ? { avaliadoEm: agora } : { ultimaFalhaEm: agora }),
    }, { merge: true });
  });
  return { avaliou: true, motivo: reivindicado.motivo, resultado };
}
