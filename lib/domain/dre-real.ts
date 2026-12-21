/**
 * As duas DREs: o LUCRO DA OPERAÇÃO e, embaixo dele, a DRE REAL.
 *
 *  · Lucro da operação: a venda paga a si mesma? Taxas, frete, mercadoria,
 *    Ads, imposto pela alíquota real, Full, embalagem e devoluções.
 *  · DRE Real: a operação paga a empresa? Salários, escritório, contador,
 *    sistemas e os juros do empréstimo.
 *
 * ─── DE ONDE VÊM OS CUSTOS FIXOS ────────────────────────────────────────
 *
 * Do Financeiro (contas a pagar e recorrências), pela COMPETÊNCIA. A conta de
 * luz lançada lá aparece aqui sozinha; ninguém digita duas vezes. A aba Custos
 * continua valendo pro que está só nela. A mesma conta nos dois lugares (mesmo
 * grupo, mesmo valor) entra UMA vez, e a tela diz que juntou.
 *
 * O que sai do caixa mas não é despesa (estoque, retirada, principal do
 * empréstimo, equipamento) fica FORA do resultado e é listado à parte: some da
 * conta, nunca da vista.
 *
 * Puro e autossuficiente (sem `@/`).
 */

import type { Obrigacao, Recorrencia } from "../financeiro/modelo";
import { chaveDaRecorrencia } from "../financeiro/modelo";

export type GrupoFixo = "salarios" | "escritorio" | "contador" | "sistemas" | "outras";

export const GRUPOS_FIXOS: readonly { id: GrupoFixo; rotulo: string }[] = [
  { id: "salarios", rotulo: "Salários" },
  { id: "escritorio", rotulo: "Escritório (aluguel, água, luz, internet)" },
  { id: "contador", rotulo: "Contador" },
  { id: "sistemas", rotulo: "Sistemas" },
  { id: "outras", rotulo: "Outras despesas" },
];

export type ItemFixo = { grupo: GrupoFixo; nome: string; valor: number; origem: "financeiro" | "custos" | "por_fora"; juntou?: boolean };
export type ForaDaDre = { nome: string; valor: number };
export type CustoDaDre = { nome: string; valor: number; categoria?: string };
/** Despesa real da empresa paga com dinheiro de fora do caixa dela. */
export type PagoPorFora = { descricao: string; categoria: string; valor: number; desde: string; ate?: string };

type Destino = { tipo: "fixo"; grupo: GrupoFixo } | { tipo: "operacao" } | { tipo: "fora"; motivo: string };

const centavo = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Sem categoria que diga, o nome diz. */
function grupoPeloNome(nome: string): GrupoFixo {
  const n = semAcento(nome);
  if (/contador|contabil/.test(n)) return "contador";
  if (/salario|decimo terceiro|13o|ferias|bonus/.test(n)) return "salarios";
  if (/aluguel|\bagua\b|\bluz\b|energia|internet|condominio|iptu/.test(n)) return "escritorio";
  if (/software|sistema|assinatura|hospedagem|dominio/.test(n)) return "sistemas";
  return "outras";
}

const POR_CATEGORIA: Record<string, GrupoFixo> = {
  equipe: "salarios", estrutura: "escritorio", contador: "contador", softwares: "sistemas",
};

const JA_NA_OPERACAO: Record<string, string> = {
  estoque: "Estoque (vira custo quando vende)",
  ads: "Ads (já descontado na operação)",
  full: "Full (lance em ＋ Custo do Full pra entrar na operação)",
  impostos: "Impostos pagos (a operação já desconta pela alíquota real)",
  retirada: "Retirada dos sócios",
};

/** Pra onde vai uma conta do Financeiro. */
export function destinoDaConta(o: Pick<Obrigacao, "descricao" | "categoria" | "natureza">): Destino {
  const cat = semAcento(o.categoria), nome = semAcento(o.descricao);
  if (o.natureza === "compra_estoque") return { tipo: "fora", motivo: JA_NA_OPERACAO.estoque };
  if (o.natureza === "retirada") return { tipo: "fora", motivo: JA_NA_OPERACAO.retirada };
  // A parcela é trocada pelo juro calculado (lib/domain/emprestimo.ts).
  if (/emprestimo|financiamento/.test(nome)) return { tipo: "fora", motivo: "emprestimo" };
  if (/macbook|notebook|computador|equipamento/.test(nome)) return { tipo: "fora", motivo: "Equipamentos" };
  if (cat === "embalagens" || cat === "fretes") return { tipo: "operacao" };
  if (JA_NA_OPERACAO[cat]) return { tipo: "fora", motivo: JA_NA_OPERACAO[cat] };
  return { tipo: "fixo", grupo: POR_CATEGORIA[cat] ?? grupoPeloNome(o.descricao) };
}

/** Pra onde vai uma despesa da aba Custos marcada "só na DRE". */
export function destinoDoCusto(c: CustoDaDre): Destino | { tipo: "full" } {
  switch (c.categoria) {
    case "full": return { tipo: "full" };
    case "embalagem": case "logistica": return { tipo: "operacao" };
    case "equipe": return { tipo: "fixo", grupo: "salarios" };
    case "contabilidade": return { tipo: "fixo", grupo: "contador" };
    case "software": return { tipo: "fixo", grupo: "sistemas" };
    case "retirada": return { tipo: "fora", motivo: JA_NA_OPERACAO.retirada };
    case "impostos": return { tipo: "fora", motivo: JA_NA_OPERACAO.impostos };
    default: return { tipo: "fixo", grupo: grupoPeloNome(c.nome) };
  }
}

/** As contas que pertencem a esses meses, contando recorrência que ainda não gerou a conta. */
export function contasDosMeses(obrigacoes: readonly Obrigacao[], recorrencias: readonly Recorrencia[], meses: readonly string[]): Pick<Obrigacao, "descricao" | "categoria" | "natureza" | "centavos">[] {
  const ids = new Set(obrigacoes.map((o) => o.id));
  const geradas = obrigacoes.filter((o) => !o.cancelada && meses.includes(o.competencia));
  const previstas = recorrencias.flatMap((r) => meses
    .filter((m) => m >= r.desde && (!r.ate || m <= r.ate) && !ids.has(chaveDaRecorrencia(r.id, m)))
    .map(() => ({ descricao: r.descricao, categoria: r.categoria, natureza: r.natureza, centavos: r.centavos })));
  return [...geradas, ...previstas];
}

export type ParteDoFinanceiro = {
  /** Embalagens e fretes de compra: custo da operação. */
  operacao: number;
  itens: ItemFixo[];
  fora: ForaDaDre[];
  /** Há parcela de empréstimo no período (o juro tem que vir do cadastro do empréstimo). */
  temEmprestimo: boolean;
};

const somarFora = (lista: ForaDaDre[], nome: string, valor: number) => {
  const ja = lista.find((x) => x.nome === nome);
  if (ja) ja.valor = centavo(ja.valor + valor);
  else lista.push({ nome, valor: centavo(valor) });
};

export function lerFinanceiro(contas: ReturnType<typeof contasDosMeses>, porFora: readonly PagoPorFora[], meses: readonly string[]): ParteDoFinanceiro {
  const out: ParteDoFinanceiro = { operacao: 0, itens: [], fora: [], temEmprestimo: false };
  const somarItem = (grupo: GrupoFixo, nome: string, valor: number, origem: ItemFixo["origem"]) => {
    const ja = out.itens.find((i) => i.grupo === grupo && i.nome === nome && i.origem === origem);
    if (ja) ja.valor = centavo(ja.valor + valor);
    else out.itens.push({ grupo, nome, valor: centavo(valor), origem });
  };
  for (const c of contas) {
    const valor = c.centavos / 100;
    const d = destinoDaConta(c);
    if (d.tipo === "operacao") out.operacao = centavo(out.operacao + valor);
    else if (d.tipo === "fixo") somarItem(d.grupo, c.descricao, valor, "financeiro");
    else if (d.motivo === "emprestimo") out.temEmprestimo = true;
    else somarFora(out.fora, d.motivo, valor);
  }
  for (const p of porFora) {
    const n = meses.filter((m) => m >= p.desde && (!p.ate || m <= p.ate)).length;
    const d = destinoDaConta({ descricao: p.descricao, categoria: p.categoria, natureza: "despesa" });
    if (n && d.tipo === "fixo") somarItem(d.grupo, p.descricao, p.valor * n, "por_fora");
  }
  return out;
}

export type EntradaDreReal = {
  resultadoOperacional: number;
  /** Venda do ML que virou venda de verdade: é sobre ela que o Simples cobra. */
  baseDoImposto: number;
  /** O imposto que o resultado operacional já descontou (alíquota do cadastro). */
  impostoDoCadastro: number;
  /** % efetiva do período. null = não deu pra calcular: fica o do cadastro. */
  aliquota: number | null;
  coletaFull: number;
  /** Com sinal: negativo tira do resultado. */
  ajusteDevolucoes: number;
  custos: readonly CustoDaDre[];
  financeiro: ParteDoFinanceiro | null;
  /** Só a parte da operação do Financeiro, pra quem não vê o resto dele. */
  operacaoDoFinanceiro?: number;
  juros: number;
  principal: number;
};

export type DreReal = {
  impostoReal: number;
  ajusteImposto: number;
  custosFull: number;
  embalagens: number;
  coletaFull: number;
  ajusteDevolucoes: number;
  lucroOperacao: number;
  grupos: { id: GrupoFixo; rotulo: string; valor: number; itens: ItemFixo[] }[];
  juros: number;
  despesasFixas: number;
  dreReal: number;
  fora: ForaDaDre[];
};

export function montarDreReal(e: EntradaDreReal): DreReal {
  const impostoReal = e.aliquota == null ? centavo(e.impostoDoCadastro) : centavo((e.baseDoImposto * e.aliquota) / 100);
  const ajusteImposto = centavo(impostoReal - e.impostoDoCadastro);

  let custosFull = 0;
  let embalagens = e.financeiro?.operacao ?? e.operacaoDoFinanceiro ?? 0;
  const itens: ItemFixo[] = (e.financeiro?.itens ?? []).map((i) => ({ ...i }));
  const fora: ForaDaDre[] = (e.financeiro?.fora ?? []).map((f) => ({ ...f }));

  for (const c of e.custos) {
    const d = destinoDoCusto(c);
    if (d.tipo === "full") custosFull += c.valor;
    else if (d.tipo === "operacao") embalagens += c.valor;
    else if (d.tipo === "fora") somarFora(fora, d.motivo, c.valor);
    else {
      // A mesma conta cadastrada nos dois lugares entra uma vez só.
      const gemea = itens.find((i) => i.grupo === d.grupo && i.origem !== "custos" && !i.juntou && Math.abs(i.valor - c.valor) < 0.01);
      if (gemea) gemea.juntou = true;
      else itens.push({ grupo: d.grupo, nome: c.nome, valor: centavo(c.valor), origem: "custos" });
    }
  }
  if (e.principal > 0) somarFora(fora, "Empréstimo: parte da parcela que devolve o principal", e.principal);

  custosFull = centavo(custosFull);
  embalagens = centavo(embalagens);
  const lucroOperacao = centavo(e.resultadoOperacional - ajusteImposto - custosFull - embalagens - e.coletaFull + e.ajusteDevolucoes);

  const grupos = GRUPOS_FIXOS.map((g) => {
    const seus = itens.filter((i) => i.grupo === g.id).sort((a, b) => b.valor - a.valor);
    return { ...g, valor: centavo(seus.reduce((s, i) => s + i.valor, 0)), itens: seus };
  });
  const despesasFixas = centavo(grupos.reduce((s, g) => s + g.valor, 0) + e.juros);
  return {
    impostoReal, ajusteImposto, custosFull, embalagens, coletaFull: centavo(e.coletaFull), ajusteDevolucoes: centavo(e.ajusteDevolucoes),
    lucroOperacao, grupos, juros: centavo(e.juros), despesasFixas, dreReal: centavo(lucroOperacao - despesasFixas),
    fora: fora.filter((f) => f.valor !== 0).sort((a, b) => b.valor - a.valor),
  };
}
