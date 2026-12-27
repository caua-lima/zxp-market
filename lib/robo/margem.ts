import "server-only";
import { somarDias } from "@/lib/domain/periodos";
import { explicarMargem, type LadoDaMargem, type LinhaDaMargem, type MargemDoDia } from "@/lib/domain/robo/margem-do-dia";
import { relogioDeSaoPaulo } from "@/lib/financeiro/lembretes";
import { chamarODash } from "./interna";

/**
 * A margem de um dia contra os 7 antes, com os números do Dashboard (a mesma rota), para o
 * robô explicar em qual produto ela caiu. A semana não muda durante o dia, então fica 3 h
 * na memória; o dia de hoje, 3 minutos.
 */
type Presencial = { faturamento: number; custo: number; lucro: number; vendas: number; unidades?: number };
type Metricas = {
  error?: string; adsFalhou?: boolean; ordersCount?: number;
  anuncios?: { title: string; retorno: number; custoProduto: number; envioFull: number; imposto: number; taxaML: number; ads: number; lucro: number; qty: number }[];
  conciliacao?: { pedidosSemFrete?: number }; presencial?: Presencial;
};

const DIAS_ANTES = 7;
const MIN = 60_000;
const cache = new Map<string, { ate: number; lado: LadoDaMargem }>();

function ladoDe(m: Metricas): LadoDaMargem {
  const linhas: LinhaDaMargem[] = (m.anuncios ?? []).map((a) => ({ nome: a.title.trim(), retorno: a.retorno, custo: a.custoProduto, envio: a.envioFull, imposto: a.imposto, taxa: a.taxaML, ads: a.ads, lucro: a.lucro, qty: a.qty }));
  const p = m.presencial;
  if (p && p.vendas > 0) linhas.push({ nome: "Venda no balcão", retorno: p.faturamento, custo: p.custo, envio: 0, imposto: 0, taxa: 0, ads: 0, lucro: p.lucro, qty: p.unidades ?? p.vendas });
  return { linhas, pedidos: m.ordersCount ?? 0, semFrete: m.conciliacao?.pedidosSemFrete ?? 0 };
}

export async function lerMargemDoRobo(req: Request, tenantId: string | null | undefined, dia: string, agora = Date.now()): Promise<{ ok: true; margem: MargemDoDia } | { ok: false; texto: string }> {
  const { dia: hoje } = relogioDeSaoPaulo(agora), interna = chamarODash(req);
  if (dia > hoje) return { ok: false, texto: "Esse dia ainda não aconteceu." };

  const ler = async (de: string, ate: string, validade: number): Promise<LadoDaMargem | "sem_ads" | null> => {
    const chave = `${tenantId ?? "raiz"}|${de}|${ate}|${hoje}`, tem = cache.get(chave);
    if (tem && tem.ate > agora) return tem.lado;
    const m = await interna<Metricas>(`/api/ml/metrics?from=${de}&to=${ate}&dia=${ate}`);
    if (!m || m.error || !m.anuncios) return null;
    // Sem o gasto do Ads a margem sai maior do que é.
    if (m.adsFalhou) return "sem_ads";
    const lado = ladoDe(m);
    cache.set(chave, { ate: agora + validade, lado });
    for (const [k, v] of cache) if (v.ate <= agora) cache.delete(k);
    return lado;
  };
  const [doDia, antes] = await Promise.all([ler(dia, dia, dia === hoje ? 3 * MIN : 60 * MIN), ler(somarDias(dia, -DIAS_ANTES), somarDias(dia, -1), 180 * MIN)]);
  if (doDia === "sem_ads" || antes === "sem_ads") return { ok: false, texto: "O Mercado Livre não respondeu o gasto do Ads agora, e sem ele a margem sai maior do que é. Tente de novo em um minuto." };
  if (!doDia || !antes) return { ok: false, texto: "Não consegui ler as vendas agora. Tente de novo em um minuto." };
  return { ok: true, margem: explicarMargem(dia, dia === hoje, doDia, antes) };
}
