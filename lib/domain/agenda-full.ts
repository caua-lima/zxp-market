/**
 * Pedaços da vigia da agenda do Full que o app e o servidor dividem: validar o
 * número do envio e escrever as datas por extenso no aviso.
 *
 * A leitura da agenda em si mora na extensão do Chrome
 * (extensao-vigia-full/leitura.js): a API pública do ML não mostra a agenda.
 */

/** Número do envio como o ML mostra (#80517703): só dígitos, 5 a 15. */
export function inboundValido(v: unknown): string | null {
  const s = String(v ?? "").trim().replace(/^#/, "");
  return /^\d{5,15}$/.test(s) ? s : null;
}

/**
 * A extensão fala com o app pelo menos de 10 em 10 min (INTERVALO_DO_APP_MS em
 * extensao-vigia-full/background.js). Passou de 15 sem sinal: o PC está
 * desligado, suspenso ou com o Chrome fechado, e ninguém está olhando a agenda.
 */
export const EXTENSAO_CALADA_MS = 15 * 60_000;
export const extensaoCalada = (conferidoEm: number | undefined, agora: number) => agora - (conferidoEm ?? 0) > EXTENSAO_CALADA_MS;

/** A data em texto curto pro aviso: "30/10" ou "30/10, 31/10 e 03/11". */
export function datasPorExtenso(datas: readonly string[]): string {
  const curtas = datas.slice(0, 4).map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`);
  const extra = datas.length > 4 ? ` (+${datas.length - 4})` : "";
  if (curtas.length <= 1) return (curtas[0] ?? "") + extra;
  return `${curtas.slice(0, -1).join(", ")} e ${curtas[curtas.length - 1]}${extra}`;
}

/**
 * O DIA LIMITE (pedido do dono, 22/12/2026): a agenda tinha data, mas só pra
 * 06/01, e ele precisava de antes. Com limite, a vigia só toca se abrir vaga
 * NAQUELE DIA OU ANTES; vaga só depois vira "datas_depois" (aparece no cartão,
 * não toca). Sem limite, qualquer data toca, como sempre foi.
 *
 * A extensão tem a mesma conta em extensao-vigia-full/leitura.js
 * (`estadoComLimite`), pro alarme do PC; um teste garante que as duas batem.
 */

/** "2026-12-28", ou "" pra qualquer data. Data que não existe: null. */
export function limiteValido(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

/**
 * Os dias com vaga que a extensão escreveu no trecho ("com horário: coleta no
 * endereço escolhido · 2026-12-24, 2027-01-06 · {…}"). Só o pedaço das datas:
 * o que vem depois é o horário como o ML mandou e pode citar outras datas.
 */
export function datasDoTrecho(trecho: unknown): string[] {
  const m = /^com hor[aá]rio: coleta no endere[cç]o escolhido · (\d{4}-\d{2}-\d{2}(?:, \d{4}-\d{2}-\d{2})*)/i.exec(String(trecho ?? ""));
  return m ? m[1].split(", ") : [];
}

/** Os dias que servem: até o limite (inclusive), ou todos quando não há limite. */
export function datasAteOLimite(datas: readonly string[], limite: string): string[] {
  return limite ? datas.filter((d) => d <= limite) : [...datas];
}

/**
 * Tem vaga: toca ou não? Vaga sem dia legível TOCA mesmo com limite: perder a
 * vaga custa mais que um aviso a mais.
 */
export function estadoComLimite(datas: readonly string[], limite: string): "datas" | "datas_depois" {
  return !limite || datas.length === 0 || datasAteOLimite(datas, limite).length > 0 ? "datas" : "datas_depois";
}

/**
 * VIGIA CONCLUÍDA (pedido do dono, 24/12/2026): "quando estiver agendado já,
 * significa que consegui a vaga e boa" — a vigia para sozinha.
 *
 * Quem sabe que o envio foi agendado é a leitura da Gestão de envios Full
 * (lib/ml/envios-full-sync.ts): a pergunta das datas da coleta, que a vigia
 * faz, segue respondendo DEPOIS de agendado (são as datas pra reagendar) —
 * foi assim que o #85551147 ficou sendo vigiado com a coleta já marcada.
 *
 * Sem dia limite, qualquer coleta marcada conclui. Com limite, só a coleta
 * até ele: quem pegou uma data depois só pra garantir segue vigiando uma
 * data até o limite, pra reagendar.
 *
 * `situacao` é a de situacaoDoEnvio (lib/domain/envios-full-ml.ts) e `coleta`
 * o dia da coleta (AAAA-MM-DD). Devolve o dia que concluiu, ou null.
 */
const COM_COLETA_MARCADA = new Set(["agendado", "travado", "recebendo", "finalizado"]);

export function conclusaoDaVigia(limite: string, situacao: string, coleta: string | null): string | null {
  if (!coleta || !COM_COLETA_MARCADA.has(situacao)) return null;
  return !limite || coleta <= limite ? coleta : null;
}

/** Quanto tempo a vigia concluída fica no cartão, como "Concluída", antes de sumir. */
export const DIAS_DA_CONCLUIDA = 7;
export const concluidaVisivel = (concluidaEm: number | undefined, agora: number) =>
  !!concluidaEm && agora - concluidaEm < DIAS_DA_CONCLUIDA * 86_400_000;
