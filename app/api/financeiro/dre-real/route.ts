import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { emprestimoValido, parcelasNosMeses, type Emprestimo } from "@/lib/domain/emprestimo";
import { contasDosMeses, lerFinanceiro, type PagoPorFora } from "@/lib/domain/dre-real";
import { diaBRDe } from "@/lib/domain/periodo-br";
import {
  aliquotaEfetiva, ANEXO_I, ANEXO_III, impostoDoPeriodo, janelaDoRbt12, mesesDoPeriodo, mesesInteiros,
  receitaGuardadaVale, somarMeses, ultimoDiaDoMes,
} from "@/lib/domain/simples-nacional";
import { getAdminDb } from "@/lib/firebase/admin";
import { paraCentavos } from "@/lib/financeiro/dinheiro";
import type { Obrigacao, Recorrencia } from "@/lib/financeiro/modelo";

/**
 * O que a DRE precisa e não vem do Mercado Livre: a alíquota real do Simples e
 * as despesas fixas da empresa.
 *
 * Dois níveis na mesma resposta. A ALÍQUOTA e o custo de embalagem do
 * Financeiro vão pra quem vê a DRE (`ver_financeiro`), senão o lucro da
 * operação teria dois valores conforme quem olha. O bloco `privado` (salários,
 * contas, empréstimo, receita de 12 meses) só pro owner.
 *
 * A receita de cada mês é somada UMA vez dos pedidos e guardada em
 * `fin_config/receita_mensal`: 12 meses de pedidos a cada abertura estourariam
 * a cota diária do Firestore.
 */

const SEM_CACHE = { "Cache-Control": "private, no-store" };
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const MES = /^\d{4}-\d{2}$/;
const erro = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status, headers: SEM_CACHE });
const texto = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const reais = (centavos: unknown) => (Number(centavos) || 0) / 100;

type ConfigGravada = {
  outraReceitaMensal?: number;
  porFora?: { descricao: string; categoria: string; centavos: number; desde: string; ate?: string }[];
  emprestimo?: { valor: number; parcela: number; parcelas: number; primeira: string } | null;
};
type ReceitaGuardada = Record<string, { centavos: number; em: number }>;
type Db = ReturnType<typeof getAdminDb>;

async function somarMes(db: Db, mes: string): Promise<number> {
  // Folga na borda: a data vem com fuso variado; quem decide o mês é o dia de Brasília.
  const snap = await db.collection("ml_orders")
    .where("date_created", ">=", `${mes}-01T00:00:00`)
    .where("date_created", "<", `${somarMeses(mes, 1)}-01T06`)
    .select("order_id", "status", "total_amount", "date_created").get();
  const porPedido = new Map<string, number>();
  for (const d of snap.docs) {
    const o = d.data();
    const status = String(o.status ?? "").toLowerCase();
    if (status === "cancelled" || status === "invalid") continue;
    if (diaBRDe(String(o.date_created ?? "")).slice(0, 7) !== mes) continue;
    porPedido.set(String(o.order_id ?? d.id), Number(o.total_amount ?? 0));
  }
  return Math.round([...porPedido.values()].reduce((s, v) => s + v, 0) * 100);
}

async function receitaDosMeses(db: Db, meses: readonly string[], hoje: string): Promise<Record<string, number>> {
  const ref = db.collection("fin_config").doc("receita_mensal");
  const guardada = ((await ref.get()).data()?.meses ?? {}) as ReceitaGuardada;
  const agora = Date.now();
  const out: Record<string, number> = {};
  const novas: ReceitaGuardada = {};
  for (const mes of meses) {
    if (`${mes}-01` > hoje) continue; // mês que ainda não começou não tem venda
    const g = guardada[mes];
    if (g && receitaGuardadaVale(mes, g.em, agora)) { out[mes] = reais(g.centavos); continue; }
    const centavos = await somarMes(db, mes);
    novas[mes] = { centavos, em: agora };
    out[mes] = reais(centavos);
  }
  if (Object.keys(novas).length) await ref.set({ meses: novas }, { merge: true });
  return out;
}

const lerEmprestimo = (c: ConfigGravada): Emprestimo | null => {
  const e = c.emprestimo ? { ...c.emprestimo, valor: reais(c.emprestimo.valor), parcela: reais(c.emprestimo.parcela) } : null;
  return emprestimoValido(e) ? e : null;
};

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_financeiro" });
  if (gate instanceof NextResponse) return gate;
  const url = new URL(req.url);
  const de = url.searchParams.get("from") ?? "", ate = url.searchParams.get("to") ?? "";
  if (!DATA.test(de) || !DATA.test(ate) || de > ate) return erro("período inválido");
  const meses = mesesDoPeriodo(de, ate);
  if (meses.length > 24) return erro("período grande demais: use até 24 meses");
  const inteiros = mesesInteiros(de, ate);
  const db = getAdminDb();
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

  try {
    const config = ((await db.collection("fin_config").doc("dre").get()).data() ?? {}) as ConfigGravada;
    const outra = reais(config.outraReceitaMensal);
    // O próprio mês só pesa na média quando o período tem mais de um.
    const precisos = [...new Set([...meses.flatMap(janelaDoRbt12), ...(meses.length > 1 ? meses : [])])].sort();
    const receita = await receitaDosMeses(db, precisos, hoje);
    const imposto = impostoDoPeriodo(ANEXO_I, meses, receita, outra);

    // A competência costuma ser o mês do vencimento ou o anterior: 62 dias de folga cobrem.
    const folga = (iso: string, dias: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
    const [obrigacoes, recorrencias] = inteiros.length ? await Promise.all([
      db.collection("fin_obrigacoes").where("vencimento", ">=", folga(`${inteiros[0]}-01`, -62))
        .where("vencimento", "<=", folga(ultimoDiaDoMes(inteiros[inteiros.length - 1]), 62)).get(),
      db.collection("fin_recorrencias").get(),
    ]) : [null, null];
    const contas = contasDosMeses(
      (obrigacoes?.docs ?? []).map((d) => d.data() as Obrigacao),
      (recorrencias?.docs ?? []).map((d) => d.data() as Recorrencia),
      inteiros,
    );
    const porFora: PagoPorFora[] = (config.porFora ?? []).map((p) => ({ ...p, valor: reais(p.centavos) }));
    const financeiro = lerFinanceiro(contas, porFora, inteiros);

    const corpo: Record<string, unknown> = { aliquota: imposto.aliquota, operacaoDoFinanceiro: financeiro.operacao };
    if (gate.pode("ver_financeiro_privado")) {
      const emprestimo = lerEmprestimo(config);
      const parcela = parcelasNosMeses(emprestimo, inteiros);
      corpo.privado = {
        meses: imposto.meses.map((m) => ({
          ...m, outra: outra * 12,
          semVenda: janelaDoRbt12(m.mes).filter((x) => !receita[x]),
        })),
        temMesInteiro: inteiros.length > 0,
        financeiro,
        juros: parcela.juros, principal: parcela.principal,
        // Sai no mesmo DAS, mas é imposto do serviço, não da loja.
        impostoDosServicos: imposto.meses.filter((m) => inteiros.includes(m.mes)).reduce((s, m) => s + outra * aliquotaEfetiva(ANEXO_III, m.rbt12), 0),
        config: { outraReceitaMensal: outra, porFora, emprestimo },
      };
    }
    return NextResponse.json(corpo, { headers: SEM_CACHE });
  } catch (e) {
    console.error("[dre-real]", e);
    return erro("não consegui calcular a DRE Real", 500);
  }
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_financeiro_privado" });
  if (gate instanceof NextResponse) return gate;
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!c) return erro("corpo inválido");

  const outra = texto(c.outraReceitaMensal, 20) ? paraCentavos(c.outraReceitaMensal) : 0;
  if (outra == null || outra < 0) return erro("receita de serviços inválida");

  const porFora: NonNullable<ConfigGravada["porFora"]> = [];
  for (const p of (Array.isArray(c.porFora) ? c.porFora : []).slice(0, 20) as Record<string, unknown>[]) {
    const descricao = texto(p.descricao, 80), desde = texto(p.desde, 7), ate = texto(p.ate, 7);
    const centavos = paraCentavos(p.valor);
    if (!descricao || centavos == null || centavos <= 0 || !MES.test(desde)) return erro("cada custo pago por fora precisa de nome, valor e mês de início");
    porFora.push({ descricao, categoria: texto(p.categoria, 40) || "Outros", centavos, desde, ...(MES.test(ate) ? { ate } : {}) });
  }

  let emprestimo: ConfigGravada["emprestimo"] = null;
  const e = c.emprestimo as Record<string, unknown> | null | undefined;
  if (e) {
    const valor = paraCentavos(e.valor), parcela = paraCentavos(e.parcela);
    emprestimo = { valor: valor ?? 0, parcela: parcela ?? 0, parcelas: Math.trunc(Number(e.parcelas)) || 0, primeira: texto(e.primeira, 10) };
    if (!lerEmprestimo({ emprestimo })) return erro("empréstimo: confira valor recebido, parcela, número de parcelas e data da primeira");
  }

  const db = getAdminDb();
  const gravar: ConfigGravada = { outraReceitaMensal: outra, porFora, emprestimo };
  await db.collection("fin_config").doc("dre").set({ id: "dre", ...gravar, por: gate.email, em: Date.now() });
  await db.collection("auditLog").doc(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "editar", entidade: "financeiro", entidadeLabel: "Financeiro", detalhe: "ajustes da DRE Real", por: gate.email, em: Date.now(),
  }).catch(() => {});
  return NextResponse.json({ ok: true }, { headers: SEM_CACHE });
}
