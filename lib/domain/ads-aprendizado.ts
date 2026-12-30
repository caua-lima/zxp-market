/**
 * APRENDIZADO DA CAMPANHA (pedido do dono, 23/12/2026).
 *
 * Toda vez que uma campanha do Mercado Ads é alterada (orçamento, ROAS alvo,
 * status, anúncios), o ML põe ela em "APRENDENDO" por 7 dias: "Sua campanha
 * vai se estabilizar em N dias". Nesse período os números oscilam e não
 * servem pra decidir. O painel do ML mostra isso; o Dash não mostrava, e
 * lembrar de quando cada campanha foi mexida ficava na cabeça de alguém.
 *
 * A fonte é o `last_updated` que o ML manda em cada campanha da lista
 * (/campaigns/search). Medido em 23/12/2026: "Menta Stronger - Full" veio com
 * last_updated 2026-12-20T20:35:01Z.
 *
 * Dois usos, ambos puros (sem banco):
 *  - `aprendizadoDaCampanha`: está aprendendo? quantos dias faltam?
 *  - `detectarAlteracoes`: compara a última foto guardada de cada campanha
 *    com a de agora e diz o que mudou — vira registro automático no
 *    histórico de alterações (ads_alteracoes), com o antes e o depois.
 */

import type { AdsAlteracao, AdsAlteracaoTipo } from "./types";

export const DIAS_DE_APRENDIZADO = 7;
const DIA_MS = 86_400_000;

export type Aprendizado = {
  /** Quando o ML diz que a campanha foi alterada pela última vez. */
  alteradaEm: number;
  /** alteradaEm + 7 dias. */
  estabilizaEm: number;
  /** Como o painel do ML conta: "vai se estabilizar em N dias". */
  diasRestantes: number;
  /** Dias inteiros desde a alteração (0 = hoje). */
  diasDesde: number;
};

/**
 * null = não está aprendendo (mais de 7 dias, ou o ML não mandou a data).
 * Data no futuro (relógio do servidor adiantado) até 5 min ainda conta como
 * "agora"; além disso é dado estranho e não se afirma nada.
 */
export function aprendizadoDaCampanha(alteradaEm: number | null | undefined, agora: number): Aprendizado | null {
  if (!alteradaEm || !Number.isFinite(alteradaEm) || alteradaEm > agora + 5 * 60_000) return null;
  const estabilizaEm = alteradaEm + DIAS_DE_APRENDIZADO * DIA_MS;
  if (agora >= estabilizaEm) return null;
  return {
    alteradaEm,
    estabilizaEm,
    diasRestantes: Math.max(1, Math.ceil((estabilizaEm - agora) / DIA_MS)),
    diasDesde: Math.max(0, Math.floor((agora - alteradaEm) / DIA_MS)),
  };
}

/**
 * A MADRUGADA DO ML (medido em 23 a 27/12/2026). Perto das 3h o ML regrava algumas
 * campanhas sem mudar nada: o `last_updated` anda e a configuração é a mesma. O painel do
 * ML não reinicia o aprendizado por isso, e o Dash reiniciava, todo dia, na mesma campanha.
 * Mudança de verdade nessa hora aparece como mudança de campo e continua valendo.
 */
export function toqueDaMadrugada(ms: number): boolean {
  const hora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(ms));
  return hora >= 2 && hora < 5;
}

/** Registro que o Dash gravou por causa da madrugada, antes de saber disso: não é alteração. */
export const ehToqueDaMadrugada = (e: Pick<AdsAlteracao, "id" | "origem" | "createdAt">): boolean =>
  e.origem === "automatico" && /_(config|inicio)$/.test(e.id) && toqueDaMadrugada(e.createdAt);

/**
 * Quando a campanha mudou DE VERDADE. A data do ML vale, menos quando ela é o toque da
 * madrugada: aí vale o último registro de mudança desta campanha (0 = nenhum conhecido).
 */
export function mudancaDeVerdade(atualizadaEm: number | null | undefined, campaignId: string, historico: readonly Pick<AdsAlteracao, "id" | "origem" | "createdAt" | "campaignId">[]): number {
  if (!atualizadaEm || !toqueDaMadrugada(atualizadaEm)) return atualizadaEm ?? 0;
  return historico.reduce((m, e) => (String(e.campaignId) === campaignId && !ehToqueDaMadrugada(e) ? Math.max(m, e.createdAt) : m), 0);
}

/** "2026-12-20T20:35:01.000Z" → ms; qualquer coisa que não seja data → 0. */
export function lerDataDoMl(v: unknown): number {
  if (typeof v !== "string" && typeof v !== "number") return 0;
  const ms = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/** O que o Dash guarda de cada campanha pra saber, na próxima leitura, o que mudou. */
export type FotoCampanha = {
  nome: string;
  atualizadaEm: number;
  orcamento: number;
  roas: number;
  status: string;
  estrategia: string;
  /** Quando o Dash mudou a campanha (lib/ml/ads-mudar.ts). O registro já foi feito, com o nome de quem mudou. */
  peloDash?: number;
};
/** O ML pode mostrar a data da mudança um pouco depois de aceitar. */
const ATRASO_DA_DATA = 10 * 60_000;

export type CampanhaAgora = FotoCampanha & { id: string };

export type AlteracaoDetectada = {
  campaignId: string;
  campaignName: string;
  tipo: AdsAlteracaoTipo;
  /** O que mudou — entra no id, pra duas mudanças "Outro" no mesmo instante não virarem uma. */
  campo: "inicio" | "orcamento" | "roas" | "status" | "estrategia" | "nome" | "config";
  valorAnterior?: string;
  valorNovo?: string;
  nota: string;
  createdAt: number;
};

export const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}/dia`;
export const vezes = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}x`;
const STATUS_PT: Record<string, string> = { active: "ativa", paused: "pausada", hold: "em espera", deleted: "excluída", idle: "parada" };
const statusPt = (s: string) => STATUS_PT[s.toLowerCase()] ?? s;
const ESTRATEGIA_PT: Record<string, string> = { PROFITABILITY: "rentabilidade", INCREASE: "crescimento", VISIBILITY: "visibilidade" };
const estrategiaPt = (s: string) => ESTRATEGIA_PT[s.toUpperCase()] ?? s.toLowerCase();

const quando = (ms: number) => new Date(ms).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

/** "R$ 30/dia · ROAS alvo 18,4x · ativa" — a configuração inteira numa linha. */
export function resumoDaConfiguracao(c: FotoCampanha): string {
  return [
    c.orcamento > 0 ? reais(c.orcamento) : "",
    c.roas > 0 ? `ROAS alvo ${vezes(c.roas)}` : "",
    c.status ? statusPt(c.status) : "",
  ].filter(Boolean).join(" · ");
}

/**
 * Compara a foto guardada com a lista de agora.
 *
 * - Campanha nova pro Dash (sem foto): só vira registro se estiver
 *   aprendendo — aí o histórico mostra a configuração atual e avisa que o
 *   valor anterior não é conhecido. Fora disso, só a foto é guardada.
 * - Mudou `last_updated` ou algum campo lido: um registro por campo que mudou.
 *   Mudou a data e nenhum campo que o Dash lê (anúncio entrou/saiu, por
 *   exemplo): um registro "Outro" dizendo isso — a campanha voltou a
 *   aprender do mesmo jeito. Menos de madrugada: ver toqueDaMadrugada.
 * - O momento é o `last_updated` do ML quando ele avançou; senão, agora.
 *
 * Campanha que sumiu da lista mantém a foto (o ML às vezes devolve a lista
 * incompleta; apagar faria a volta dela parecer alteração).
 */
export function detectarAlteracoes(
  anterior: Readonly<Record<string, FotoCampanha>>,
  agoraLista: readonly CampanhaAgora[],
  agora: number,
): { alteracoes: AlteracaoDetectada[]; foto: Record<string, FotoCampanha> } {
  const foto: Record<string, FotoCampanha> = { ...anterior };
  const alteracoes: AlteracaoDetectada[] = [];

  for (const c of agoraLista) {
    if (!c.id) continue;
    const { id, ...atual } = c;
    const antes = anterior[id];
    // Leitura que saiu antes da última mudança e chegou depois: é o passado, não uma volta atrás.
    if (antes && atual.atualizadaEm > 0 && atual.atualizadaEm < antes.atualizadaEm) continue;
    foto[id] = antes?.peloDash && atual.atualizadaEm === antes.atualizadaEm ? { ...atual, peloDash: antes.peloDash } : atual;

    if (!antes) {
      if (aprendizadoDaCampanha(atual.atualizadaEm, agora) && !toqueDaMadrugada(atual.atualizadaEm)) {
        alteracoes.push({
          campaignId: id, campaignName: atual.nome, tipo: "outro", campo: "inicio",
          valorNovo: resumoDaConfiguracao(atual),
          nota: `Alterada no Mercado Livre em ${quando(atual.atualizadaEm)}. O Dash passou a acompanhar agora, então o valor de antes não é conhecido.`,
          createdAt: atual.atualizadaEm,
        });
      }
      continue;
    }

    const dataAvancou = atual.atualizadaEm > antes.atualizadaEm;
    const createdAt = dataAvancou ? atual.atualizadaEm : agora;
    const base = { campaignId: id, campaignName: atual.nome, createdAt };
    const mudancas: AlteracaoDetectada[] = [];

    if (atual.orcamento !== antes.orcamento && (atual.orcamento > 0 || antes.orcamento > 0)) {
      mudancas.push({ ...base, tipo: "orcamento", campo: "orcamento", valorAnterior: antes.orcamento > 0 ? reais(antes.orcamento) : undefined, valorNovo: atual.orcamento > 0 ? reais(atual.orcamento) : "sem orçamento", nota: "Orçamento alterado no Mercado Livre." });
    }
    if (atual.roas !== antes.roas && (atual.roas > 0 || antes.roas > 0)) {
      mudancas.push({ ...base, tipo: "roas_alvo", campo: "roas", valorAnterior: antes.roas > 0 ? vezes(antes.roas) : undefined, valorNovo: atual.roas > 0 ? vezes(atual.roas) : "sem meta", nota: "ROAS alvo alterado no Mercado Livre." });
    }
    if (atual.status && antes.status && atual.status !== antes.status) {
      mudancas.push({ ...base, tipo: "status", campo: "status", valorAnterior: statusPt(antes.status), valorNovo: statusPt(atual.status), nota: "Status alterado no Mercado Livre." });
    }
    if (atual.estrategia && antes.estrategia && atual.estrategia !== antes.estrategia) {
      mudancas.push({ ...base, tipo: "outro", campo: "estrategia", valorAnterior: `estratégia ${estrategiaPt(antes.estrategia)}`, valorNovo: `estratégia ${estrategiaPt(atual.estrategia)}`, nota: "Estratégia alterada no Mercado Livre." });
    }
    if (atual.nome && antes.nome && atual.nome !== antes.nome) {
      mudancas.push({ ...base, tipo: "outro", campo: "nome", valorAnterior: `nome "${antes.nome}"`, valorNovo: `nome "${atual.nome}"`, nota: "Nome da campanha alterado no Mercado Livre." });
    }

    const foiODash = antes.peloDash != null && Math.abs(atual.atualizadaEm - antes.peloDash) < ATRASO_DA_DATA;
    if (mudancas.length === 0 && dataAvancou && !foiODash && !toqueDaMadrugada(atual.atualizadaEm)) {
      mudancas.push({
        ...base, tipo: "outro", campo: "config", valorNovo: resumoDaConfiguracao(atual),
        nota: "Campanha alterada no Mercado Livre sem mudar orçamento, ROAS, status ou estratégia (anúncio que entrou ou saiu, por exemplo). Ela volta a aprender do mesmo jeito.",
      });
    }
    alteracoes.push(...mudancas);
  }

  return { alteracoes, foto };
}

/** Id fixo por alteração: duas leituras ao mesmo tempo gravam o mesmo documento, não dois. */
export function idDaAlteracao(a: Pick<AlteracaoDetectada, "campaignId" | "createdAt" | "campo">): string {
  return `adsauto_${a.campaignId}_${a.createdAt}_${a.campo}`;
}
