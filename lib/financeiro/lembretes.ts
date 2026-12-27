/**
 * Aviso de conta a pagar: 3 dias antes e no dia do vencimento (pedido do dono em
 * 27/12/2026, com urgência: "eu esqueço muito").
 *
 * Um aviso por conta em cada momento, e não um resumo: a chave leva a conta, então
 * vários gatilhos podem rodar no mesmo dia sem repetir nada.
 *
 * O momento é uma FAIXA, não um dia exato. Se nada rodou no terceiro dia antes, o
 * aviso sai no segundo ou na véspera; se nada rodou no dia, sai no dia seguinte
 * dizendo que venceu. Perder o horário não pode virar silêncio.
 *
 * Puro (sem Firestore/rede). Quem lê e manda é lib/financeiro/lembretes-run.ts.
 */
import { resumirEntregas, type StatusEntrega } from "@/lib/domain/entrega-destino";
import { formatarBRL } from "./dinheiro";
import { devidoDe, type Obrigacao } from "./modelo";

export const DIAS_ANTES = 3;
/** Vencida há mais que isto não ganha o "aviso do dia" atrasado: já é assunto da tela. */
export const DIAS_DE_ATRASO = 3;

export type MomentoDoAviso = "antes" | "dia";
export type AvisoDeConta = { conta: Obrigacao; momento: MomentoDoAviso; /** Dias até vencer: 0 = hoje, negativo = venceu. */ dias: number };

const DIA_MS = 86_400_000;
const emUTC = (dia: string) => (/^\d{4}-\d{2}-\d{2}$/.test(dia) ? Date.parse(`${dia}T00:00:00Z`) : NaN);
export const somarDias = (dia: string, n: number) => new Date(emUTC(dia) + n * DIA_MS).toISOString().slice(0, 10);
export const diasAte = (dia: string, hoje: string) => Math.round((emUTC(dia) - emUTC(hoje)) / DIA_MS);

/** O que avisar hoje, da mais urgente pra menos. Paga e cancelada ficam de fora. */
export function contasParaAvisar(contas: readonly Obrigacao[], hoje: string): AvisoDeConta[] {
  return contas.flatMap((conta): AvisoDeConta[] => {
    const dias = diasAte(conta.vencimento, hoje);
    if (devidoDe(conta) <= 0 || !Number.isFinite(dias) || dias > DIAS_ANTES || dias < -DIAS_DE_ATRASO) return [];
    return [{ conta, dias, momento: dias > 0 ? "antes" : "dia" }];
  }).sort((a, b) => a.dias - b.dias || devidoDe(b.conta) - devidoDe(a.conta));
}

/** Um aviso por conta, por vencimento e por momento. */
export const chaveDoAviso = (a: AvisoDeConta) => `bill_due:${a.conta.id}:${a.conta.vencimento}:${a.momento}`;

/** Limites da busca das entregas destes avisos: tudo que começa com `bill_due:`. */
export const FAIXA_DAS_CHAVES = { de: "bill_due:", ate: "bill_due;" } as const;

export type EntregaDoAviso = { vencimento: string; momento: string; em: string; aparelhos: number; aceitos: number; falhas: number; pendentes: number };

/**
 * Cada aviso de conta e em quantos aparelhos ele foi aceito, do mais novo ao mais
 * antigo. O aviso é direcionado, então não aparece na lista de eventos do time: sem
 * isto o diagnóstico dizia "3 avisos" e não dizia se algum chegou.
 */
export function entregaDosAvisos(entregas: { pushId?: unknown; status?: unknown; criadoEm?: unknown }[]): EntregaDoAviso[] {
  const porAviso = new Map<string, { em: number; destinos: { status: StatusEntrega }[] }>();
  for (const e of entregas) {
    const chave = String(e.pushId ?? "");
    if (!chave.startsWith(FAIXA_DAS_CHAVES.de)) continue;
    const a = porAviso.get(chave) ?? { em: 0, destinos: [] };
    a.em = Math.max(a.em, Number(e.criadoEm) || 0);
    a.destinos.push({ status: e.status as StatusEntrega });
    porAviso.set(chave, a);
  }
  return [...porAviso].sort((x, y) => y[1].em - x[1].em || x[0].localeCompare(y[0])).map(([chave, a]) => {
    const [vencimento = "", momento = ""] = chave.split(":").slice(-2), r = resumirEntregas(a.destinos);
    return { vencimento, momento, em: new Date(a.em).toISOString(), aparelhos: r.total, aceitos: r.aceitos, falhas: r.falhas + r.expirados + r.suprimidos, pendentes: r.pendentes };
  });
}

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const dataCurta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}, ${SEMANA[new Date(emUTC(dia)).getUTCDay()]}`;

export function textoDoAviso({ conta, dias }: AvisoDeConta): { title: string; body: string } {
  const nome = (conta.descricao || conta.favorecido || "Conta a pagar").trim();
  const title = dias > 1 ? `${nome} vence em ${dias} dias` : dias === 1 ? `${nome} vence amanhã`
    : dias === 0 ? `Vence hoje: ${nome}` : dias === -1 ? `Venceu ontem: ${nome}` : `Venceu há ${-dias} dias: ${nome}`;
  const partes = [formatarBRL(devidoDe(conta)), dataCurta(conta.vencimento)];
  if (conta.parcela) partes.push(`parcela ${conta.parcela.numero} de ${conta.parcela.de}`);
  else if (conta.favorecido && !nome.toLowerCase().includes(conta.favorecido.toLowerCase())) partes.push(conta.favorecido);
  return { title, body: partes.join(" · ") };
}

/** Os dois dias em que o aviso sai — a tela mostra ao lado da conta. */
export const diasDoAviso = (vencimento: string): [string, string] => [somarDias(vencimento, -DIAS_ANTES), vencimento];

// ── Quando rodar ─────────────────────────────────────────────────────────

/** Antes das 7h não toca: o aviso passa por cima do horário silencioso. */
export const HORA_DA_MANHA = 7;
/** Segunda passada do dia: pega a conta cadastrada depois da primeira. */
export const HORA_DA_TARDE = 17;

export const relogioDeSaoPaulo = (agora: number): { dia: string; hora: number } => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(agora));
  const de = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { dia: `${de("year")}-${de("month")}-${de("day")}`, hora: Number(de("hour")) };
};

/** A passada que está valendo agora ("2026-12-28:manha"), ou null se ainda é cedo. */
export function passadaDe(agora: number): string | null {
  const { dia, hora } = relogioDeSaoPaulo(agora);
  return hora < HORA_DA_MANHA ? null : `${dia}:${hora < HORA_DA_TARDE ? "manha" : "tarde"}`;
}

/** O push vale até o fim do dia: aviso de vencimento que chega amanhã está errado. */
export const validadeDoAviso = (agora: number) => Math.max(Date.parse(`${relogioDeSaoPaulo(agora).dia}T23:59:59-03:00`) - agora, 30 * 60_000);
