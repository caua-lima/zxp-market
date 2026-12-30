"use client";

import { criarSequenciador } from "@/lib/domain/resposta-tardia";
import InfoDica from "@/components/InfoDica";
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtBRL, isFullMonth, prevPeriod, todayStr, fmtPct } from "@/lib/domain/calc";
import { linhaCsvSegura } from "@/lib/domain/csv-seguro";
import { authedFetch } from "@/lib/api/authed-fetch";
import DateRangePicker from "@/components/dashboard/DateRangePicker";
import { Delta } from "@/components/dashboard/ExecutiveKpis";
import CustosColetaFull from "@/components/tabs/full/CustosColetaFull";
import { carregarColetaFull } from "@/lib/coleta-full-cliente";
import { descreverColeta, JANELA_MAX_DIAS_FULL, type ColetaFull } from "@/lib/domain/coleta-full";
import ApresentacaoDre from "@/components/tabs/dre/ApresentacaoDre";
import CustoForm from "@/components/custos/CustoForm";
import TelaHeader from "@/components/TelaHeader";
import { useAccess } from "@/components/tabs/AccessGuard";
import AjustesDreReal, { type ConfigDreReal } from "@/components/tabs/dre/AjustesDreReal";
import type { DadosDre } from "@/lib/domain/dre-apresentacao";
import { montarDreReal, type DreReal, type ItemFixo, type ParteDoFinanceiro } from "@/lib/domain/dre-real";
import {
  lerConferencia, pendenciasDaColetaFull, pendenciaDeProjecao, estadoGeral,
  rotuloDoResultado,
  cabecalhoDeExportacao, type Pendencia,
} from "@/lib/domain/apuracao-financeira";

type CustoDre = { nome: string; valor: number; freq: string; categoria?: string };

type Metrics = {
  faturamentoBruto: number;
  faturamentoLiquido: number;
  vendasCanceladas: number;
  vendasDevolvidas: number;
  totalRetorno: number;
  totalCMV: number;
  totalAds: number;
  totalEnvio: number;
  totalImposto: number;
  totalTaxasML: number;
  /** Parte de totalTaxasML que é cupom cobrado do vendedor. */
  totalCupons?: number;
  custosOperacionais: number;
  custosDre: number;
  custosDreDetalhe: CustoDre[];
  lucroComCustos: number;
  adsFalhou?: boolean;
  ordersCount: number;
  /** Conferência contra o líquido do Mercado Pago — repasse estimado × recebido. */
  reconc?: { count: number; nosso: number; real: number };
  /** Vendas presenciais (PDV), já somadas na receita e no CMV pela rota — sem taxa, frete nem imposto. */
  presencial?: { faturamento: number; vendas: number };
};

/** A resposta de /api/financeiro/dre-real. `privado` só vem pro owner. */
type RespReal = {
  aliquota: number;
  /** Meses da conta do Simples que não deu pra ler: a alíquota sai baixa. */
  mesesSemLeitura?: number;
  operacaoDoFinanceiro: number;
  privado?: {
    meses: { mes: string; rbt12: number; aliquota: number; outra: number; semVenda: string[] }[];
    temMesInteiro: boolean;
    financeiro: ParteDoFinanceiro;
    juros: number;
    principal: number;
    impostoDosServicos: number;
    config: ConfigDreReal;
  };
};

async function buscarReal(de: string, ate: string): Promise<RespReal | null> {
  try {
    const r = await authedFetch(`/api/financeiro/dre-real?from=${de}&to=${ate}`, { cache: "no-store" });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** As duas DREs a partir das métricas do ML e do que veio do Financeiro. */
function dreRealDe(m: Metrics, real: RespReal | null, coletaFull: number, ajusteDevolucoes: number): DreReal {
  return montarDreReal({
    resultadoOperacional: m.lucroComCustos,
    // Presencial fica fora: o cadastro também não cobra imposto dele.
    baseDoImposto: m.faturamentoLiquido - (m.presencial?.faturamento ?? 0),
    impostoDoCadastro: m.totalImposto,
    aliquota: real ? real.aliquota : null,
    coletaFull, ajusteDevolucoes,
    custos: m.custosDreDetalhe,
    financeiro: real?.privado?.financeiro ?? null,
    operacaoDoFinanceiro: real?.operacaoDoFinanceiro ?? 0,
    juros: real?.privado?.juros ?? 0,
    principal: real?.privado?.principal ?? 0,
  });
}

type Periodo = { from: string; to: string };
const mesmoPeriodo = (a: Periodo | undefined, b: Periodo) => a?.from === b.from && a?.to === b.to;

const descreverItens = (itens: readonly ItemFixo[]) => itens.map((i) =>
  `${i.nome} ${fmtBRL(i.valor)}${i.origem === "por_fora" ? " (pago por fora)" : ""}${i.juntou ? " (também está em Custos: contei uma vez)" : ""}`).join(" · ");

function monthRange() {
  const d = new Date();
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return { from: `${d.getFullYear()}-${mm}-01`, to: `${d.getFullYear()}-${mm}-${String(last).padStart(2, "0")}` };
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const num = (n: number, d = 2) => n.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

/** "julho de 2026" quando o período é um mês inteiro; senão "01/07 – 22/07". */
function fmtPeriodo(from: string, to: string): string {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const ultimoDia = new Date(fy, fm, 0).getDate();
  if (fy === ty && fm === tm && fd === 1 && td === ultimoDia) {
    return `${MESES[fm - 1]} de ${fy}`;
  }
  const br = (s: string) => s.slice(8, 10) + "/" + s.slice(5, 7);
  return `${br(from)} – ${br(to)}`;
}

type LinhaProps = {
  rotulo: string;
  valor: number;
  nota?: string;
  /** deducao = sai do resultado; subtotal = fechamento; resultado = linha final */
  tipo?: "deducao" | "subtotal" | "resultado";
  base?: number;
  /** Explica o que compõe este subtotal/resultado — mesmo padrão ⓘ + hover usado nos KPIs do Dashboard (ExecutiveKpis/PerformanceGauge). */
  tooltip?: string;
  /** Dado que não temos: mostra "—" em vez de R$ 0,00, que seria um número errado. */
  indisponivel?: boolean;
};

function Linha({ rotulo, valor, nota, tipo, base, tooltip, indisponivel }: LinhaProps) {
  const ehResultado = tipo === "resultado";
  const ehSub = tipo === "subtotal" || ehResultado;
  const ehDed = tipo === "deducao";
  // Dedução negativa é dinheiro que VOLTA: com "−" na frente, lia-se como custo.
  const credito = ehDed && valor < 0;
  const cor = ehResultado
    ? (valor >= 0 ? "var(--green)" : "var(--red)")
    : credito ? "var(--green)" : ehDed ? "var(--red)" : "var(--text)";
  // % sobre a receita: é o que torna a DRE comparável entre meses de tamanhos
  // diferentes — R$ 3 mil de taxa significa coisas distintas em 20k e em 60k.
  const pct = indisponivel ? null : base && base !== 0 ? (valor / base) * 100 : null;
  const larguraBarra = pct === null ? 0 : Math.min(Math.abs(pct), 100);

  return (
    <div
      className={`dre-line${ehSub ? "" : " is-nested"}`}
      style={{
        padding: ehSub ? "11px 12px" : "7px 12px 7px 26px",
        marginTop: ehSub ? 4 : 0,
        background: ehResultado && !indisponivel
          ? (valor >= 0 ? "rgba(var(--success-rgb),.1)" : "rgba(var(--danger-rgb),.1)")
          : tipo === "subtotal" ? "var(--surface2)" : undefined,
        border: ehResultado && !indisponivel
          ? `1px solid ${valor >= 0 ? "rgba(var(--success-rgb),.4)" : "rgba(var(--danger-rgb),.4)"}`
          : undefined,
      }}
    >
      <div className="dre-lbl" style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
        {ehDed && <span style={{ color: "var(--muted)", fontSize: ".8rem", flexShrink: 0 }}>{credito ? "+" : "−"}</span>}
        <div style={{ minWidth: 0 }}>
          <span style={{
            fontSize: ehSub ? ".9rem" : ".84rem",
            fontWeight: ehResultado ? 800 : ehSub ? 700 : 500,
            color: ehSub ? "var(--text)" : "var(--muted)",
            textTransform: ehResultado ? "uppercase" : undefined,
            letterSpacing: ehResultado ? ".04em" : undefined,
          }}>
            {rotulo}
          </span>
          {tooltip && (
            <InfoDica style={{ marginLeft: 5 }}>{tooltip}</InfoDica>
          )}
          {nota && <div style={{ fontSize: ".75rem", color: "var(--muted)", marginTop: 1 }}>{nota}</div>}
        </div>
      </div>

      <span className="dre-val" style={{
        fontSize: ehResultado ? "1.05rem" : ehSub ? ".95rem" : ".86rem",
        fontWeight: ehSub ? 800 : 600,
        whiteSpace: "nowrap", color: indisponivel ? "var(--muted)" : cor, fontVariantNumeric: "tabular-nums",
      }}>
        {indisponivel ? "—" : <>{credito ? "+" : ehDed || (ehSub && valor < 0) ? "−" : ""}{fmtBRL(Math.abs(valor))}</>}
      </span>

      {/* % sobre a receita, com mini-barra para leitura rápida */}
      <div className="dre-pct" style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
        <span style={{
          fontSize: ".75rem", color: ehSub ? "var(--text)" : "var(--muted)",
          whiteSpace: "nowrap", textAlign: "right", fontVariantNumeric: "tabular-nums",
          fontWeight: ehSub ? 700 : 400,
        }}>
          {pct === null ? "" : `${fmtPct(pct, 1)}`}
        </span>
        {pct !== null && !ehResultado && (
          <div style={{ height: 3, borderRadius: 2, background: "var(--border)", overflow: "hidden", minWidth: 54 }}>
            <div style={{
              width: `${larguraBarra}%`, height: "100%", borderRadius: 2,
              background: ehDed && !credito ? "var(--red)" : "var(--green)", opacity: ehDed ? .55 : .7,
            }} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Cabeçalho de grupo dentro do demonstrativo, para separar os blocos. */
function GrupoDre({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      fontSize: ".75rem", fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase",
      color: "var(--muted)", padding: "16px 12px 4px",
    }}>
      {children}
    </div>
  );
}

/**
 * Custo das coletas pro Full no período — a taxa que o ML cobra pra levar seu
 * estoque de casa até o centro de distribuição. NÃO é o mesmo que `totalEnvio`
 * (aquele é o frete de SAÍDA, do centro até o comprador, cobrado por pedido).
 * Até agora esse custo não entrava em conta nenhuma do app, então o resultado
 * saía otimista pelo valor dele.
 *
 * A lista é montada em lib/domain/coleta-full.ts do que está SALVO (custos
 * digitados e baixas de estoque) com o ML como complemento.
 * `parcial` = alguma remessa do período ainda sem custo; o total é PISO, não o
 * valor fechado.
 * `foraDaJanela` = o ML não foi consultado (período mais antigo que a janela
 * dele): a linha vem só do que está salvo, e só vira "indisponível" se nada
 * salvo existir pra aquele período.
 */
type CustoColetaFull = ColetaFull;


export default function DreTab() {
  const [range, setRange] = useState(() => monthRange());
  /**
   * ─── CADA RESPOSTA CARREGA O PERÍODO A QUE ELA PERTENCE ──────────────
   *
   * Eram quatro estados soltos e um `setLoading(true)` no começo de `load`,
   * que roda DEPOIS da pintura. Trocar o período no seletor pintava o
   * cabeçalho novo com os números do período ANTERIOR, e só no quadro
   * seguinte aparecia "Carregando DRE…".
   *
   * Isso é alcançável com um clique: o DateRangePicker muda `range` sem
   * remontar a aba. E o que aparece nesse quadro não é um esqueleto cinza —
   * é uma DRE inteira, com valores, sob o nome do mês errado.
   *
   * Guardando o período junto da resposta, resposta de outro período
   * simplesmente não é a resposta deste. A decisão acontece no render, sem
   * setState e sem quadro intermediário.
   */
  const [resp, setResp] = useState<{ periodo: Periodo; m: Metrics | null } | null>(null);
  const [respPrev, setRespPrev] = useState<{ periodo: Periodo; m: Metrics | null } | null>(null);
  const [respColeta, setRespColeta] = useState<{ periodo: Periodo; c: CustoColetaFull | null } | null>(null);
  /** Devoluções e reembolsos com o dinheiro real (aba Devoluções). null = ainda sem leitura do ML. */
  /** Alíquota real e despesas fixas. `r: null` = a busca falhou. */
  const [respReal, setRespReal] = useState<{ periodo: Periodo; r: RespReal | null; anterior: RespReal | null } | null>(null);
  /** O último pedido: a primeira conta de um mês demora, e resposta velha não pode cobrir a nova. */
  const pedidoReal = useRef<Periodo | null>(null);
  const [ajustando, setAjustando] = useState(false);
  const [respDevol, setRespDevol] = useState<{ periodo: Periodo; d: { ajuste: number; casos: number; pendentes: number } | null } | null>(null);

  const daVez = resp && mesmoPeriodo(resp.periodo, range) ? resp : null;
  const loading = daVez === null;
  const m = daVez?.m ?? null;
  const mPrev = respPrev && mesmoPeriodo(respPrev.periodo, range) ? respPrev.m : null;
  const coletaFull = respColeta && mesmoPeriodo(respColeta.periodo, range) ? respColeta.c : null;
  const realDaVez = respReal && mesmoPeriodo(respReal.periodo, range) ? respReal : null;
  const devolucoesDre = respDevol && mesmoPeriodo(respDevol.periodo, range) ? respDevol.d : null;
  const [apresentando, setApresentando] = useState(false);
  /**
   * Cadastro de custo sem sair da DRE. É onde a falta de uma despesa aparece
   * — o resultado líquido parece bom demais — e mandar a pessoa pra outra aba
   * pra corrigir era o jeito mais certo de ela não corrigir.
   *
   * Mesma permissão da aba de Custos: quem não edita custo lá não edita aqui.
   */
  const [novoCusto, setNovoCusto] = useState<false | "geral" | "full">(false);
  const { canEditTab, podeVer } = useAccess();
  // A DRE Real tem salário e empréstimo: mesma porta da aba Financeiro.
  const veDreReal = podeVer("financeiro");
  const podeCadastrarCusto = canEditTab("custos");

  const seqLoad = useRef(criarSequenciador());
  const load = useCallback(async (forcar = false) => {
    // Sem `setLoading`: `loading` é derivado de a resposta ser deste período.
    // O período de partida é capturado aqui pra carimbar o resultado — se o
    // seletor mudar no meio da busca, a resposta chega carimbada com o período
    // ANTIGO e o render a descarta sozinho.
    const pedido: Periodo = { from: range.from, to: range.to };
    const seq = seqLoad.current, meu = seq.proximo();
    // Só a busca mais nova escreve: a antiga chegando depois apagava a certa e a tela ficava carregando.
    const guardar = (f: () => void) => { if (seq.ehAtual(meu)) f(); };
    try {
      /**
       * `forcar` fura o cache de 60s da rota de metricas. Sem isso, um custo
       * recem-cadastrado nao aparecia na DRE por ate um minuto depois de
       * salvo — e na tela isso e indistinguivel de "nao salvou".
       */
      const r = await authedFetch(`/api/ml/metrics?from=${range.from}&to=${range.to}${forcar ? "&fresh=1" : ""}`, { cache: "no-store" });
      const novo = { periodo: pedido, m: r.ok ? await r.json() : null };
      guardar(() => setResp(novo));
    } catch {
      const novo = { periodo: pedido, m: null };
      guardar(() => setResp(novo));
    } finally {
      // nada a fazer: `loading` sai do render.
    }

    // Um depois do outro: os dois períodos dividem quase os mesmos meses de receita,
    // e em paralelo o servidor somaria os pedidos de cada mês duas vezes.
    void (async () => {
      pedidoReal.current = pedido;
      const prev = prevPeriod(pedido.from, pedido.to);
      const r = await buscarReal(pedido.from, pedido.to);
      if (pedidoReal.current !== pedido) return;
      setRespReal({ periodo: pedido, r, anterior: null });
      const anterior = r ? await buscarReal(prev.from, prev.to) : null;
      if (pedidoReal.current === pedido) setRespReal({ periodo: pedido, r, anterior });
    })();

    // Coleta pro Full: best-effort, nunca trava a DRE. A base é o que está salvo
    // (custos digitados e baixas) e o ML é complemento — ver lib/coleta-full-cliente.ts.
    try {
      const novo = { periodo: pedido, c: await carregarColetaFull(pedido, { hoje: todayStr(), forcar }) };
      guardar(() => setRespColeta(novo));
    } catch {
      const novo = { periodo: pedido, c: null };
      guardar(() => setRespColeta(novo));
    }
    // Devoluções: o que já foi lido na aba Devoluções (não consulta o ML daqui). Nunca trava a DRE.
    try {
      const rd = await authedFetch(`/api/devolucoes?from=${pedido.from}&to=${pedido.to}`, { cache: "no-store" });
      const j = rd.ok ? ((await rd.json()) as { resumo: { ajusteNoDre: number }; casos: unknown[]; sync: { pendentes: number } | null }) : null;
      const novo = { periodo: pedido, d: j && j.sync ? { ajuste: j.resumo.ajusteNoDre, casos: j.casos.length, pendentes: j.sync.pendentes } : null };
      guardar(() => setRespDevol(novo));
    } catch {
      const novo = { periodo: pedido, d: null };
      guardar(() => setRespDevol(novo));
    }
    // Período anterior equivalente — mesma lógica do Dashboard (mês cheio vs
    // mês anterior; mês em andamento vs mesmo dia do mês anterior). Falha
    // silenciosa: comparação é um extra, não pode travar a DRE em si.
    try {
      const prev = prevPeriod(range.from, range.to);
      const rp = await authedFetch(`/api/ml/metrics?from=${prev.from}&to=${prev.to}`, { cache: "no-store" });
      const novo = { periodo: pedido, m: rp.ok ? await rp.json() : null };
      guardar(() => setRespPrev(novo));
    } catch {
      const novo = { periodo: pedido, m: null };
      guardar(() => setRespPrev(novo));
    }
  }, [range]);

  useEffect(() => {
    // Dentro de um callback async: chamar `load()` direto no corpo do efeito
    // faz a regra tratar a funcao inteira como sincrona, mesmo com todo o
    // setState depois de um `await`. Mesmo padrao ja usado em CustosTab.
    void (async () => { await load(); })();
  }, [load]);

  const prevLabel = !isFullMonth(range.from, range.to)
    ? "vs período anterior"
    : range.to > todayStr() ? "vs mesmo dia do mês anterior" : "vs mês anterior";

  if (loading) {
    return <div className="dash"><div className="panel" style={{ padding: 40, textAlign: "center", color: "var(--muted)" }}>Carregando DRE…</div></div>;
  }
  if (!m) {
    return <div className="dash"><div className="panel" style={{ padding: 40, textAlign: "center", color: "var(--muted)" }}>Não consegui carregar os dados do período.</div></div>;
  }

  // Cópia com tipo já estreitado pra "não-nulo" — funções aninhadas abaixo
  // (exportarCsv) não herdam a checagem `if (!m) return` acima, então usam
  // esta constante em vez de `m` direto.
  const metrics = m;
  const receitaBruta = metrics.faturamentoBruto;
  const canceladas = m.vendasCanceladas + m.vendasDevolvidas;
  const receitaLiquida = m.faturamentoLiquido;
  /**
   * ─── AS DEDUÇÕES APARECIAM E NÃO ERAM SUBTRAÍDAS ─────────────────────
   *
   * Era `m.totalRetorno`, com o comentário "já é líquida de taxa e frete".
   * Não é: `totalRetorno` soma `unit_price × quantidade` (ver a rota de
   * métricas) — receita BRUTA do item, antes de qualquer dedução.
   *
   * O efeito na tela era uma DRE que não fecha consigo mesma:
   *
   *     Receita líquida              14.676,52
   *     − Taxas do Mercado Livre      1.682,64   ← mostrado
   *     − Frete                       1.345,30   ← mostrado
   *     = Receita operacional líquida 14.676,52  ← inalterada
   *
   * E essa linha se chama "o que o ML de fato te repassa". Ela dizia que o
   * ML repassa a receita inteira, com as duas deduções logo acima dela.
   *
   * ─── O QUE PROVA QUE A CORREÇÃO É ESTA ───────────────────────────────
   *
   * `resultadoOperacional` vem de `lucroComCustos`, que na rota JÁ desconta
   * taxa e frete — e por isso estava certo. Com o subtotal errado, a cadeia
   * não fechava: lucro bruto − imposto − Ads dava 4.516,51, e a linha de
   * resultado mostrava 1.488,57. A diferença era exatamente 3.027,94, que é
   * taxas + frete.
   *
   * Descontando aqui, a conta fecha ponta a ponta e bate com o número que
   * já estava certo — que é a confirmação de que o erro era só no meio.
   */
  const receitaOperacional = m.totalRetorno - m.totalTaxasML - m.totalEnvio;
  const lucroBruto = receitaOperacional - m.totalCMV;
  const resultadoOperacional = m.lucroComCustos; // o mesmo do Dashboard
  /**
   * Coleta pro Full entra ABAIXO do resultado operacional de propósito: o
   * Dashboard não conhece esse custo, e a linha "Resultado operacional" tem
   * a promessa explícita de bater com ele. Descontar aqui embaixo mantém as
   * duas telas coerentes E deixa o Resultado líquido correto — mesmo
   * tratamento que já é dado a pró-labore/contador (custosDre).
   */
  const custoColetaFull = coletaFull ? coletaFull.total : 0;
  // Devoluções e reembolsos entram aqui embaixo, como a coleta: o Dashboard não os conhece.
  const ajusteDevolucoes = devolucoesDre ? devolucoesDre.ajuste : 0;
  const real = realDaVez?.r ?? null;
  const calculandoReal = realDaVez === null;
  const dre = dreRealDe(m, real, custoColetaFull, ajusteDevolucoes);
  const privado = veDreReal ? real?.privado ?? null : null;
  const dreRealPronta = Boolean(privado?.temMesInteiro);

  /**
   * ─── O ESTADO DA APURAÇÃO (FIN-03) ───────────────────────────────────
   *
   * A linha final se chamava "Resultado líquido" em todos os casos: com a
   * coleta pro Full fora da janela, com remessa sem custo informado, com o
   * mês pela metade, com o gasto de Ads que não veio do ML. O número mudava
   * de significado e o rótulo não, e um rótulo que afirma fechamento é
   * exatamente o que faz alguém mandar o CSV pro contador como fechado.
   *
   * As pendências são coletadas UMA VEZ aqui e usadas em três lugares: o
   * cabeçalho do demonstrativo, o painel de pendências e o CSV. Se cada um
   * montasse a sua, voltaríamos ao problema de sempre — a mesma informação
   * dita de três jeitos divergentes.
   */
  const conferencia = lerConferencia({
    conferidos: metrics.reconc?.count ?? 0,
    total: metrics.ordersCount,
    estimado: metrics.reconc?.nosso ?? 0,
    recebido: metrics.reconc?.real ?? 0,
  });

  const pendencias: Pendencia[] = [
    ...pendenciaDeProjecao(range.to, todayStr()),
    ...(coletaFull ? pendenciasDaColetaFull({ ...coletaFull, semData: coletaFull.semData.length }) : [{
      chave: "coleta-nao-carregou",
      titulo: "Não consegui carregar os custos de coleta pro Full",
      detalhe:
        "A busca das remessas falhou. O custo de levar estoque até o centro não está descontado aqui, e o resultado sai otimista por esse valor.",
      efeito: "otimista" as const,
    }]),
    ...(metrics.adsFalhou ? [{
      chave: "ads-indisponivel",
      titulo: "O gasto com ADS não veio do Mercado Livre",
      detalhe:
        "A verba de anúncios do período não pôde ser lida, e entra como zero no cálculo. O resultado está otimista pelo valor investido.",
      efeito: "otimista" as const,
    }] : []),
    ...(!calculandoReal && !real ? [{
      chave: "imposto-real",
      titulo: "Não consegui calcular o imposto real",
      detalhe: "O resultado usa a alíquota do cadastro dos produtos, que costuma ser menor que a do Simples. As despesas fixas do Financeiro também ficaram de fora.",
      efeito: "otimista" as const,
    }] : []),
    ...(real?.mesesSemLeitura ? [{
      chave: "receita-12-meses",
      titulo: `Faltou ler ${real.mesesSemLeitura} mês(es) de venda pra alíquota do Simples`,
      detalhe: "O Mercado Livre não respondeu pelos meses antigos. A alíquota real está menor do que deveria; abra a DRE de novo mais tarde.",
      efeito: "otimista" as const,
    }] : []),
    ...(privado?.financeiro.temEmprestimo && !privado.config.emprestimo ? [{
      chave: "juros-do-emprestimo",
      titulo: "Faltam os juros do empréstimo",
      detalhe: "Há parcela de empréstimo no Financeiro, mas o contrato não foi informado em Ajustes da DRE Real. Os juros não estão descontados.",
      efeito: "otimista" as const,
    }] : []),
    ...conferencia.pendencias,
  ];

  const estado = estadoGeral(pendencias, conferencia.estado);

  const base = receitaLiquida;
  const margem = (v: number) => (base ? (v / base) * 100 : 0);

  const receitaLiquidaPrev = mPrev?.faturamentoLiquido ?? null;
  // Mesma correção no período anterior — senão a comparação mediria uma
  // base contra outra, e a seta de variação viraria ficção.
  const lucroBrutoPrev = mPrev
    ? mPrev.totalRetorno - mPrev.totalTaxasML - mPrev.totalEnvio - mPrev.totalCMV
    : null;
  const resultadoOperacionalPrev = mPrev?.lucroComCustos ?? null;
  // Sem coleta nem devoluções do período anterior (ver `anteriorApres`).
  const realPrev = realDaVez?.anterior ?? null;
  const drePrev = mPrev && realPrev ? dreRealDe(mPrev, realPrev, 0, 0) : null;

  /** Do resultado operacional pra baixo, igual nos dois períodos da apresentação. */
  const parteFinal = (d: DreReal) => ({
    ajusteImposto: d.ajusteImposto,
    custosFull: d.custosFull,
    embalagens: d.embalagens,
    coletaFull: d.coletaFull,
    devolucoes: -d.ajusteDevolucoes,
    lucroOperacao: d.lucroOperacao,
    despesasEmpresa: dreRealPronta ? d.grupos.filter((g) => g.valor !== 0).map((g) => ({ nome: g.rotulo, valor: g.valor })) : [],
    juros: dreRealPronta ? d.juros : 0,
    // Quem não vê a DRE Real (ou escolheu um pedaço de mês) termina no lucro da operação.
    resultadoLiquido: dreRealPronta ? d.dreReal : d.lucroOperacao,
    rotuloResultado: dreRealPronta ? "DRE Real" : "Lucro da operação",
  });

  /**
   * Os dados da apresentação saem EXATAMENTE dos valores já calculados acima.
   *
   * A tentação era recalcular lá dentro a partir das métricas cruas, e é assim
   * que duas telas passam a mostrar números diferentes do mesmo mês. O PDF é
   * uma VISTA da DRE, não um segundo cálculo dela.
   */
  const dadosApres: DadosDre = {
    pedidos: metrics.ordersCount,
    receitaBruta,
    canceladas,
    receitaLiquida,
    taxasML: metrics.totalTaxasML,
    frete: metrics.totalEnvio,
    receitaOperacional,
    cmv: metrics.totalCMV,
    lucroBruto,
    imposto: metrics.totalImposto,
    ads: metrics.totalAds,
    despesasOperacionais: metrics.custosOperacionais,
    resultadoOperacional,
    ...parteFinal(dre),
  };

  /**
   * O período anterior, pras comparações. `coletaFull` entra como 0 porque a
   * aba só busca a coleta do período ATUAL — a janela do ML pra operações de
   * estoque tem teto de 55 dias e uma segunda busca dobraria o tempo de carga
   * por uma linha que costuma valer pouco. O efeito é a comparação sair
   * levemente otimista pro mês anterior; é dito no rodapé da apresentação.
   */
  /**
   * Comparar só o que tem a mesma régua. A DRE Real de um mês inteiro (com
   * salário e juros) contra um pedaço do mês anterior (sem nada disso) dizia
   * que o mês piorou quando só a conta era outra.
   */
  const anteriorComparavel = !dreRealPronta || Boolean(realPrev?.privado?.temMesInteiro);
  const anteriorApres: DadosDre | null = mPrev && drePrev && anteriorComparavel ? {
    pedidos: mPrev.ordersCount,
    receitaBruta: mPrev.faturamentoBruto,
    canceladas: mPrev.vendasCanceladas + mPrev.vendasDevolvidas,
    receitaLiquida: mPrev.faturamentoLiquido,
    taxasML: mPrev.totalTaxasML,
    frete: mPrev.totalEnvio,
    receitaOperacional: mPrev.totalRetorno - mPrev.totalTaxasML - mPrev.totalEnvio,
    cmv: mPrev.totalCMV,
    lucroBruto: mPrev.totalRetorno - mPrev.totalTaxasML - mPrev.totalEnvio - mPrev.totalCMV,
    imposto: mPrev.totalImposto,
    ads: mPrev.totalAds,
    despesasOperacionais: mPrev.custosOperacionais,
    resultadoOperacional: mPrev.lucroComCustos,
    ...parteFinal(drePrev),
  } : null;

  function exportarCsv() {
    const linhas: { rotulo: string; valor: number; ded?: boolean }[] = [
      { rotulo: "Receita bruta de vendas", valor: receitaBruta },
      { rotulo: "Cancelamentos e devoluções", valor: canceladas, ded: true },
      { rotulo: "Receita líquida", valor: receitaLiquida },
      { rotulo: "Taxas do Mercado Livre", valor: metrics.totalTaxasML - (metrics.totalCupons ?? 0), ded: true },
      { rotulo: "Cupons cobrados de você", valor: metrics.totalCupons ?? 0, ded: true },
      { rotulo: "Frete", valor: metrics.totalEnvio, ded: true },
      { rotulo: "Receita operacional líquida", valor: receitaOperacional },
      { rotulo: "Custo da mercadoria vendida", valor: metrics.totalCMV, ded: true },
      { rotulo: "Lucro bruto", valor: lucroBruto },
      { rotulo: "Impostos sobre vendas", valor: metrics.totalImposto, ded: true },
      { rotulo: "Marketing (ADS)", valor: metrics.totalAds, ded: true },
      { rotulo: "Despesas operacionais", valor: metrics.custosOperacionais, ded: true },
      { rotulo: "Resultado operacional", valor: resultadoOperacional },
      { rotulo: real ? `Imposto: diferença pra alíquota real do Simples (${num(real.aliquota)}%)` : "Imposto: diferença pra alíquota real (NÃO CALCULADA)", valor: dre.ajusteImposto, ded: true },
      { rotulo: "Custos do Full (armazenagem e tarifas)", valor: dre.custosFull, ded: true },
      { rotulo: "Coleta pro Full (taxa de envio ao centro)", valor: custoColetaFull, ded: true },
      { rotulo: "Embalagens e frete de compra", valor: dre.embalagens, ded: true },
      { rotulo: devolucoesDre ? "Devoluções e reembolsos (frete, tarifa e produto perdido)" : "Devoluções e reembolsos (NÃO LIDOS)", valor: -ajusteDevolucoes, ded: true },
      { rotulo: "Lucro da operação", valor: dre.lucroOperacao },
      ...(dreRealPronta ? [
        ...dre.grupos.flatMap((g) => g.itens.map((i) => ({ rotulo: `${g.rotulo}: ${i.nome}`, valor: i.valor, ded: true }))),
        { rotulo: "Juros do empréstimo", valor: dre.juros, ded: true },
        { rotulo: "DRE Real", valor: dre.dreReal },
      ] : []),
    ];
    const header = ["Linha", "Valor (R$)", "% receita líquida"];
    const linhasCsv = linhas.map((l) => [l.rotulo, num(l.ded ? -l.valor : l.valor), num(margem(l.valor), 1)]);

    /**
     * O contexto vai ANTES dos números, não em rodapé.
     *
     * Este arquivo sai do app e vira anexo de e-mail — a partir daí ninguém
     * sabe de que período é, de quando são os números nem o que faltava
     * apurar quando foram tirados. Em rodapé, rola-se por cima; no topo,
     * não tem como abrir a planilha sem ver.
     */
    const contexto = cabecalhoDeExportacao({
      de: range.from,
      ate: range.to,
      apuradoEm: new Date().toLocaleString("pt-BR"),
      // A DRE não tem filtro além do período; declarado explicitamente pra
      // que a ausência seja uma afirmação e não um esquecimento.
      filtros: [],
      estado,
      pendencias,
    });

    /**
     * As duas leituras do repasse, separadas — é o núcleo do FIN-03. Nunca
     * somadas com as linhas do demonstrativo acima: aquelas são REGIME DE
     * COMPETÊNCIA (a venda do período), estas são CAIXA (o que o MP liberou).
     * Somar as duas seria contar a mesma venda duas vezes.
     */
    const repasse: string[][] = metrics.reconc && metrics.reconc.count > 0 ? [
      [""],
      ["Repasse (caixa) — não somar com as linhas acima, é a mesma venda vista pelo dinheiro"],
      ["Pedidos com repasse liberado", `${metrics.reconc.count} de ${metrics.ordersCount}`],
      ["Repasse estimado (nossa conta)", num(metrics.reconc.nosso)],
      ["Valor efetivamente recebido (Mercado Pago)", num(metrics.reconc.real)],
      ["Diferença", num(conferencia.diferenca)],
    ] : [
      [""],
      ["Repasse (caixa)", "nenhum pedido do período teve repasse liberado até agora"],
    ];

    const csv = [...contexto, header, ...linhasCsv, ...repasse]
      .map(linhaCsvSegura)
      .join("\r\n");
    const blob = new Blob([String.fromCharCode(0xfeff) + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dre-${range.from}_a_${range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="dash">
      <TelaHeader
        titulo="DRE"
        subtitulo={`${fmtPeriodo(range.from, range.to)} · ${m.ordersCount} pedido(s)`}
        acao={{
          rotulo: "Apresentação em PDF",
          onClick: () => setApresentando(true),
          titulo: "Monta uma apresentação de 4 páginas do fechamento do período, pronta pra salvar em PDF e mandar pro sócio",
        }}
        extra={<DateRangePicker from={range.from} to={range.to} onApply={(from, to) => setRange({ from, to })} />}
      />

      {m.adsFalhou && (
        <div className="note note-warn">
          O gasto com ADS não veio do Mercado Livre neste período. O resultado abaixo está
          <b> otimista</b> — falta descontar a verba de anúncios.
        </div>
      )}

      {/* O painel "Estado da apuração" saiu da tela (pedido do dono, 27/11/2026). */}

      {/*
        Repasse estimado × recebido: as MESMAS vendas, vistas pelo dinheiro em
        vez de pela competência. Fica fora do demonstrativo de propósito —
        somar as duas visões contaria cada venda duas vezes.
      */}
      {metrics.reconc && metrics.reconc.count > 0 && (
        <div className="panel">
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <span className="panel-title">Repasse do Mercado Pago</span>
            <span className="panel-sub">
              {metrics.reconc.count} de {metrics.ordersCount} pedidos com repasse liberado
              {conferencia.cobertura !== null && ` · ${fmtPct((conferencia.cobertura * 100), 0)} do período`}
            </span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <div>
              <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>Repasse estimado</div>
              <div style={{ fontSize: "1.05rem", fontWeight: 800 }}>{fmtBRL(metrics.reconc.nosso)}</div>
              <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>nossa conta: total − taxa ML − frete</div>
            </div>
            <div>
              <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>Valor efetivamente recebido</div>
              <div style={{ fontSize: "1.05rem", fontWeight: 800 }}>{fmtBRL(metrics.reconc.real)}</div>
              <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>o que o Mercado Pago liberou</div>
            </div>
            <div>
              <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>Diferença</div>
              <div style={{
                fontSize: "1.05rem", fontWeight: 800,
                color: conferencia.dentroDaTolerancia ? "var(--green)" : "var(--red)",
              }}>
                {fmtBRL(Math.abs(conferencia.diferenca))}
              </div>
              <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>
                {conferencia.podeAfirmarQueBate ? "confere no período" : "vale só nos pedidos já liberados"}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi k-acc">
          <div className="k-lbl">Receita líquida</div>
          <div className="k-val">{fmtBRL(receitaLiquida)}</div>
          <div className="k-sub">sem cancelados e devolvidos</div>
          <Delta current={receitaLiquida} previous={receitaLiquidaPrev} mode="pct" label={prevLabel} />
        </div>
        <div className="kpi k-pos">
          <div className="k-lbl">Lucro bruto</div>
          <div className="k-val" style={{ color: "var(--green)" }}>{fmtBRL(lucroBruto)}</div>
          <div className="k-sub">margem de {fmtPct(margem(lucroBruto), 1)}</div>
          <Delta current={lucroBruto} previous={lucroBrutoPrev} mode="pct" label={prevLabel} />
        </div>
        {!veDreReal && (
          <div className="kpi k-warn">
            <div className="k-lbl">Resultado operacional</div>
            <div className="k-val" style={{ color: resultadoOperacional >= 0 ? "var(--green)" : "var(--red)" }}>{fmtBRL(resultadoOperacional)}</div>
            <div className="k-sub">é o lucro do Dashboard</div>
            <Delta current={resultadoOperacional} previous={resultadoOperacionalPrev} mode="pct" label={prevLabel} />
          </div>
        )}
        <div className="kpi k-warn">
          <div className="k-lbl">{rotuloDoResultado(estado, "Lucro da operação")}</div>
          <div className="k-val" style={{ color: calculandoReal ? "var(--muted)" : dre.lucroOperacao >= 0 ? "var(--green)" : "var(--red)" }}>
            {calculandoReal ? "…" : fmtBRL(dre.lucroOperacao)}
          </div>
          <div className="k-sub">{calculandoReal ? "calculando o imposto real" : `margem de ${fmtPct(margem(dre.lucroOperacao), 1)}, com imposto real`}</div>
        </div>
        {veDreReal && (
          <div className="kpi k-neg">
            <div className="k-lbl">{rotuloDoResultado(estado, "DRE Real")}</div>
            <div className="k-val" style={{ color: !dreRealPronta ? "var(--muted)" : dre.dreReal >= 0 ? "var(--green)" : "var(--red)" }}>
              {calculandoReal ? "…" : dreRealPronta ? fmtBRL(dre.dreReal) : "—"}
            </div>
            <div className="k-sub">{calculandoReal ? "somando as despesas fixas" : dreRealPronta ? `margem de ${fmtPct(margem(dre.dreReal), 1)}, depois de tudo` : real ? "escolha um mês inteiro" : "não consegui carregar"}</div>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head" style={{ marginBottom: 2 }}>
          <span className="panel-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            Demonstrativo de resultado
            <button type="button" className="btn btn-xs btn-ghost" onClick={exportarCsv} title="Exporta todas as linhas do demonstrativo em CSV">
              ⬇ Exportar CSV
            </button>
          </span>
          <span className="panel-sub">{fmtPeriodo(range.from, range.to)}</span>
        </div>

        {/* Cabeçalho das colunas de valor (no celular some: cada linha já se explica) */}
        <div className="dre-head">
          <span />
          <span style={{ textAlign: "right" }}>Valor</span>
          <span style={{ textAlign: "right" }}>% receita</span>
        </div>

        <GrupoDre>Receita</GrupoDre>
        <Linha
          rotulo="Receita bruta de vendas" valor={receitaBruta}
          nota={(metrics.presencial?.faturamento ?? 0) > 0
            ? `tudo que entrou, inclusive o que caiu depois · inclui ${fmtBRL(metrics.presencial!.faturamento)} do presencial (PDV, sem taxa nem imposto)`
            : "tudo que entrou, inclusive o que caiu depois"}
        />
        <Linha rotulo="Cancelamentos e devoluções" valor={canceladas} tipo="deducao" base={base} />
        <Linha
          rotulo="Receita líquida"
          valor={receitaLiquida}
          tipo="subtotal"
          tooltip="Receita bruta de vendas menos cancelamentos e devoluções concluídas no período."
        />

        <GrupoDre>Custos de venda no Mercado Livre</GrupoDre>
        <Linha rotulo="Taxas do Mercado Livre" valor={m.totalTaxasML - (m.totalCupons ?? 0)} tipo="deducao" base={base} />
        <Linha rotulo="Cupons cobrados de você" valor={m.totalCupons ?? 0} tipo="deducao" base={base} tooltip="Cupom dado ao comprador que o Mercado Pago desconta do seu repasse." />
        <Linha rotulo="Frete" valor={m.totalEnvio} tipo="deducao" base={base} />
        <Linha
          rotulo="Receita operacional líquida"
          valor={receitaOperacional}
          tipo="subtotal"
          nota="o que o ML de fato te repassa"
          tooltip="Receita líquida menos taxas do Mercado Livre e frete — é o valor que efetivamente cai na conta, antes de descontar o custo da mercadoria."
        />

        <GrupoDre>Mercadoria</GrupoDre>
        <Linha rotulo="Custo da mercadoria vendida" valor={m.totalCMV} tipo="deducao" base={base} nota="custo médio × unidades vendidas" />
        <Linha
          rotulo="Lucro bruto"
          valor={lucroBruto}
          tipo="subtotal"
          tooltip="Receita operacional líquida menos o custo da mercadoria vendida (custo médio × unidades). Ainda não descontou imposto, ADS nem despesas operacionais."
        />

        <GrupoDre>Impostos e despesas operacionais</GrupoDre>
        <Linha rotulo="Impostos sobre vendas" valor={m.totalImposto} tipo="deducao" base={base} nota="pela alíquota cadastrada em cada produto" />
        <Linha rotulo="Marketing (ADS)" valor={m.totalAds} tipo="deducao" base={base} />
        <Linha rotulo="Despesas operacionais" valor={m.custosOperacionais} tipo="deducao" base={base} nota="custos da aba Custos que descontam no Dashboard" />
        <Linha
          rotulo="Resultado operacional"
          valor={resultadoOperacional}
          tipo="subtotal"
          nota="daqui pra cima é exatamente o lucro líquido do Dashboard"
          tooltip="Lucro bruto menos impostos sobre vendas, ADS e despesas operacionais (as da aba Custos com escopo 'Dash'). O imposto aqui é o do cadastro dos produtos; a diferença pro imposto real entra logo abaixo."
        />

        <GrupoDre>O que falta descontar da operação</GrupoDre>
        <Linha
          rotulo="Imposto: diferença pra alíquota real"
          valor={dre.ajusteImposto}
          tipo="deducao"
          base={base}
          indisponivel={!real}
          nota={calculandoReal ? "calculando…" : !real ? "não consegui calcular: o resultado usa o imposto do cadastro" : [
            `Simples a ${fmtPct(real.aliquota, 2)} = ${fmtBRL(dre.impostoReal)}`,
            ...(privado?.meses.length === 1 ? [
              `receita de 12 meses: ${fmtBRL(privado.meses[0].rbt12)}${privado.meses[0].outra ? `, com ${fmtBRL(privado.meses[0].outra)} de serviços` : ""}`,
              ...(privado.meses[0].semVenda.length ? [`${privado.meses[0].semVenda.length} mês(es) sem venda registrada`] : []),
            ] : []),
          ].join(" · ")}
          tooltip="O Simples cobra pela receita dos 12 meses anteriores do CNPJ inteiro, e a alíquota sobe conforme a empresa cresce. Esta linha é o que falta entre o imposto cadastrado nos produtos e o que o DAS cobra de verdade."
        />
        <Linha rotulo="Custos do Full (armazenagem e tarifas)" valor={dre.custosFull} tipo="deducao" base={base} nota="o que o ML cobra pelo Full fora de cada venda — cadastre em ＋ Custo do Full" />
        {coletaFull && (() => {
          // O texto e o "—" são decididos em lib/domain/coleta-full.ts (com teste):
          // zero com remessa sem custo NÃO é "coleta de graça".
          const d = descreverColeta(coletaFull, JANELA_MAX_DIAS_FULL);
          return (
            <Linha
              rotulo="Coleta pro Full (taxa de envio ao centro)"
              valor={coletaFull.total}
              tipo="deducao"
              base={base}
              indisponivel={d.indisponivel}
              nota={d.nota}
            />
          );
        })()}
        <Linha
          rotulo="Devoluções e reembolsos"
          valor={0 - ajusteDevolucoes}
          tipo="deducao"
          base={base}
          indisponivel={!devolucoesDre}
          nota={!devolucoesDre
            ? "ainda não lido: abra a aba Devoluções neste período (o resultado abaixo não considera)"
            : `${devolucoesDre.casos} caso(s): frete e tarifa que não voltaram, produto perdido e dinheiro coberto pelo ML${devolucoesDre.pendentes ? ` · INCOMPLETO, faltam ${devolucoesDre.pendentes}` : ""}`}
        />
        <Linha
          rotulo="Embalagens e frete de compra" valor={dre.embalagens} tipo="deducao" base={base}
          nota={dre.embalagens ? "categorias Embalagem e Logística (Custos) e Embalagens e Fretes (Financeiro)" : "nada lançado no período: o lucro sai otimista se você comprou embalagem"}
        />
        {/* Preencher o custo aqui mesmo. A API publica do ML nao expoe a taxa
            da coleta (a doc de Fulfillment e explicita: so estoque e
            operacoes), e sem esse numero o Resultado liquido fica otimista —
            que e exatamente o oposto do que a DRE existe pra mostrar. Obrigar
            a ir ate a aba Full pra digitar tornava provavel ficar sem. */}
        {coletaFull && (coletaFull.todas.length > 0 || coletaFull.semData.length > 0) && (
          <CustosColetaFull
            remessas={coletaFull.todas}
            semData={coletaFull.semData}
            onSalvo={() => load(true)}
            iniciarAberto={coletaFull.pendentes > 0 || coletaFull.semData.length > 0}
            titulo="Custos de coleta do Full no período"
          />
        )}

        <div style={{ marginTop: 10 }}>
          {/* O rótulo carrega o estado: "parcial" vai junto pro CSV e pro PDF mandados pra fora. */}
          <Linha
            rotulo={rotuloDoResultado(estado, "Lucro da operação")}
            valor={dre.lucroOperacao}
            tipo="resultado"
            base={base}
            indisponivel={calculandoReal}
            nota={pendencias.length ? `Falta: ${pendencias.map((p) => p.titulo).join(" · ")}` : undefined}
            tooltip="Quanto a venda deixou depois de taxas, frete, mercadoria, Ads, imposto real, Full, embalagem e devoluções. Ainda sem salários, aluguel e o resto da empresa."
          />
        </div>

        {veDreReal && (
          <>
            <GrupoDre>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                DRE Real: a operação paga a empresa?
                {privado && <button type="button" className="btn btn-xs btn-ghost" onClick={() => setAjustando(true)}>Ajustes</button>}
              </span>
            </GrupoDre>
            {!dreRealPronta ? (
              <div style={{ fontSize: ".82rem", color: "var(--muted)", padding: "4px 12px 10px" }}>
                {calculandoReal ? "Somando as despesas fixas…"
                  : real ? "Salário e aluguel são por mês. Escolha um mês inteiro pra ver a DRE Real."
                    : "Não consegui carregar as despesas do Financeiro. Atualize a página pra tentar de novo."}
              </div>
            ) : (
              <>
                {dre.grupos.filter((g) => g.valor !== 0 || g.id !== "outras").map((g) => (
                  <Linha key={g.id} rotulo={g.rotulo} valor={g.valor} tipo="deducao" base={base} nota={g.itens.length ? descreverItens(g.itens) : "nada lançado neste mês"} />
                ))}
                <Linha
                  rotulo="Juros do empréstimo" valor={dre.juros} tipo="deducao" base={base}
                  nota={privado!.config.emprestimo ? "só o juro da parcela; a devolução do principal está em “só no caixa”" : privado!.financeiro.temEmprestimo ? "falta informar o contrato em Ajustes" : "nenhum empréstimo informado"}
                />
                <div style={{ marginTop: 10 }}>
                  <Linha
                    rotulo={rotuloDoResultado(estado, "DRE Real")} valor={dre.dreReal} tipo="resultado" base={base}
                    tooltip="Lucro da operação menos salários, escritório, contador, sistemas e juros. É o que a empresa ganhou ou perdeu de verdade no mês."
                  />
                </div>
                {(dre.fora.length > 0 || privado!.impostoDosServicos > 0) && (
                  <>
                    <GrupoDre>Só no caixa: fora do resultado</GrupoDre>
                    {dre.fora.map((f) => <Linha key={f.nome} rotulo={f.nome} valor={f.valor} />)}
                    {privado!.impostoDosServicos > 0 && (
                      <Linha rotulo="Imposto dos serviços (mesmo DAS da loja)" valor={privado!.impostoDosServicos} nota="estimado pela média mensal informada em Ajustes; não é custo da loja" />
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>

      <div className="panel">
        <div className="panel-head" style={{ marginBottom: 8 }}>
          <span className="panel-title" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            Cadastrados na aba Custos
            {podeCadastrarCusto && (
              <button
                type="button" className="btn btn-xs btn-primary" onClick={() => setNovoCusto("geral")}
                title="Cadastra um custo aqui mesmo e a DRE recalcula na hora"
              >
                ＋ Adicionar custo
              </button>
            )}
            {podeCadastrarCusto && (
              <button
                type="button" className="btn btn-xs btn-ghost" onClick={() => setNovoCusto("full")}
                title="Armazenagem do Full, armazenamento prolongado, retirada de estoque e outras tarifas do Full que o ML cobra fora de cada venda"
              >
                ＋ Custo do Full
              </button>
            )}
          </span>
          <span className="panel-sub">
            marcados como <b>Só na DRE</b>{veDreReal && " · aluguel, luz, contador e salário vêm do Financeiro, não precisa repetir aqui"}
          </span>
        </div>
        {m.custosDreDetalhe.length === 0 ? (
          <div style={{ fontSize: ".82rem", color: "var(--muted)", lineHeight: 1.6 }}>
            Nenhuma despesa marcada como <b>Só na DRE</b> neste período. {podeCadastrarCusto
              ? <>Use <b>＋ Adicionar custo</b> aqui em cima e ele entra na DRE sem mexer no lucro que aparece no Dashboard.</>
              : <>Quem administra os custos pode cadastrar a despesa como <b>Despesa da empresa</b>, e ela passa a aparecer aqui.</>}
            <div style={{ marginTop: 6, fontSize: ".82rem" }}>
              Lembre que custo <b>mensal</b> só entra quando o período é um mês inteiro.
            </div>
          </div>
        ) : (
          <div className="table-wrapper" style={{ border: "none" }}>
            <table className="tbl-modern tbl-cards">
              <thead><tr>
                <th style={{ textAlign: "left" }}>Despesa</th>
                <th style={{ textAlign: "left" }}>Frequência</th>
                <th style={{ textAlign: "right" }}>No período</th>
                <th style={{ textAlign: "right" }}>% da receita</th>
              </tr></thead>
              <tbody>
                {m.custosDreDetalhe.map((c, i) => (
                  <tr key={`${c.nome}-${i}`}>
                    <td style={{ textAlign: "left", fontWeight: 600 }}>{c.nome}</td>
                    <td data-label="Frequência" style={{ textAlign: "left", color: "var(--muted)", fontSize: ".8rem" }}>{c.freq}</td>
                    <td data-label="No período" style={{ textAlign: "right", color: "var(--red-text)", whiteSpace: "nowrap" }}>−{fmtBRL(c.valor)}</td>
                    <td data-label="% da receita" style={{ textAlign: "right", color: "var(--muted)" }}>{fmtPct(margem(c.valor), 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {novoCusto && (
        <CustoForm
          inicial={null}
          escopoPadrao="dre"
          modelo={novoCusto === "full" ? { nome: "Full — armazenagem", freq: "avulso", categoria: "full" } : undefined}
          onCancelar={() => setNovoCusto(false)}
          onSalvo={() => {
            setNovoCusto(false);
            // true = fura o cache da rota; sem isso o custo novo demorava
            // até um minuto pra aparecer, e parecia não ter salvo.
            load(true);
          }}
        />
      )}

      {ajustando && privado && (
        <AjustesDreReal
          config={privado.config}
          onFechar={() => setAjustando(false)}
          onSalvo={() => { setAjustando(false); load(); }}
        />
      )}

      {/* A apresentacao se monta num portal direto no body (ver
          ApresentacaoDre.tsx); aqui e so o gatilho. */}
      {apresentando && (
        <ApresentacaoDre
          dados={dadosApres}
          anterior={anteriorApres}
          periodo={fmtPeriodo(range.from, range.to)}
          geradoEm={new Intl.DateTimeFormat("pt-BR", {
            dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo",
          }).format(new Date())}
          onFechar={() => setApresentando(false)}
        />
      )}
    </div>
  );
}

