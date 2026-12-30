"use client";

import { criarSequenciador } from "@/lib/domain/resposta-tardia";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePaginacaoProgressiva } from "@/components/usePaginacaoProgressiva";
import { useDeepLinkConsumido } from "@/components/useDeepLinkConsumido";
import Drawer from "@/components/Drawer";
import CampoFaixa from "@/components/CampoFaixa";
import css from "./PedidosTab.module.css";
import { envioJaSaiu, rotuloDaLogistica, rotuloDoStatusDoPedido, statusDeEntrega } from "@/lib/domain/entrega-status";

/** Hoje no fuso de Brasilia — base do "chega hoje/amanha" (ver entrega-status). */
function hojeBR(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}
import { fmtBRL, formatDateBR, getMarginStatus, fmtPct } from "@/lib/domain/calc";
import { authedFetch } from "@/lib/api/authed-fetch";
import DateRangePicker from "@/components/dashboard/DateRangePicker";
import { gravarChaveApp, lerChaveApp } from "@/lib/storage";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { dataParaExibir, diaCivilBR } from "@/lib/domain/tempo";
import { metasDeMargem } from "@/lib/domain/meta-de-margem";
import type { GoalEntry } from "@/lib/domain/types";
import { ehVendaValida, margemPonderada, naFaixaDeMargem, type FaixaDeMargem } from "@/lib/domain/pedidos-margem";

type ItemPedido = {
  produto: string;
  mlb: string;
  qtd: number;
  valor: number;
  retorno: number;
  cmv: number;
  envio: number;
  taxaML: number;
  /** Cupom cobrado de você (Mercado Pago). */
  cupom?: number;
  imposto: number;
  lucro: number;
  vinculado: boolean;
};

type Pedido = {
  order_id: string;
  data: string;
  hora: string;
  status: string;
  produto: string;
  qtd: number;
  valor: number;
  bruto: number;
  retorno: number;      // valor − taxa − frete (o que volta)
  cmv: number;
  envio: number;
  taxaML: number;
  /** Cupom cobrado de você (Mercado Pago). */
  cupom?: number;
  imposto: number;
  lucro: number;
  margem: number;
  vinculado: boolean;
  itens?: ItemPedido[];
  /** >1 quando a venda é um pacote: vários pedidos do ML na mesma compra. */
  pedidosNoPacote?: number;
  cancelado?: boolean;
  devolvido?: boolean;
  shippingStatus?: string;
  logisticType?: string;
  tracking?: string;
  estimatedDelivery?: string;
  /** Substatus do envio — separa "Full processando" de "etiqueta esperando voce". */
  shippingSubstatus?: string;
  /** Fim da faixa de entrega, quando o ML da uma em vez de um dia so. */
  estimatedDeliveryLimit?: string;
  dateDelivered?: string;
  /**
   * Frete que o COMPRADOR pagou. Não entra em nenhuma conta — existe pra
   * tela conseguir explicar a linha "Envios" do painel do ML, que mostra
   * este valor e não o custo do vendedor. Sem isso as duas telas pareciam
   * discordar do frete quando na verdade mediam coisas diferentes.
   */
  freteComprador?: number | null;
  /** Repasse REAL do Mercado Pago quando existe — sem isso, `retorno` acima é a nossa estimativa. */
  netReceived?: number | null;
  /** O ML ainda não informou o frete deste pedido. */
  freteDesconhecido?: boolean;
  moneyReleaseDate?: string | null;
  linkAnuncio?: string | null;
};

type FiltroSalvo = {
  nome: string;
  busca: string;
  filtro: "todos" | "lucro" | "prejuizo" | "semcad" | "canceldevol";
  valorMin: string; valorMax: string;
  margemMin: string; margemMax: string;
  statusFiltro: string; produtoFiltro: string;
  // Opcionais: filtros salvos antes desses existirem continuam válidos.
  adsFiltro?: "" | "com" | "sem";
  logisticaFiltro?: string;
  faixaMargem?: FaixaDeMargem;
};

const FILTROS_SALVOS_KEY = "pedidos:filtros-salvos";

function lerFiltrosSalvos(): FiltroSalvo[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = lerChaveApp(FILTROS_SALVOS_KEY);
    return raw ? (JSON.parse(raw) as FiltroSalvo[]) : [];
  } catch {
    return [];
  }
}

function gravarFiltrosSalvos(lista: FiltroSalvo[]) {
  gravarChaveApp(FILTROS_SALVOS_KEY, JSON.stringify(lista));
}

/** Badge de cancelado/devolvido — mesmo padrão visual usado em "SEM CADASTRO". */
function CancelDevolBadge({ pedido: p }: { pedido: Pedido }) {
  if (!p.cancelado && !p.devolvido) return null;
  const texto = p.devolvido ? "DEVOLVIDO" : "CANCELADO";
  return (
    <span className="ped-badge neg">{texto}</span>
  );
}

/** Algum item do pedido teve investimento em Ads no período (mesma fonte que a aba Ads usa). */
function pedidoTemAds(p: Pedido, adsByItem: Record<string, number>): boolean {
  const mlbs = p.itens?.length ? p.itens.map((i) => i.mlb) : [];
  return mlbs.some((m) => m && (adsByItem[m] ?? 0) > 0);
}

function monthRange() {
  const d = new Date();
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return { from: `${d.getFullYear()}-${mm}-01`, to: `${d.getFullYear()}-${mm}-${String(last).padStart(2, "0")}` };
}

/**
 * Cascata do pedido, na ordem em que o dinheiro sai: o cliente paga, o ML
 * retém taxa e frete (isso é o retorno), e do retorno saem custo, imposto e
 * o que sobra. Fora da tabela porque o celular não comporta 12 colunas.
 */
function DetalhePedido({ pedido: p }: { pedido: Pedido }) {
  const linha = (
    rotulo: string, valor: number,
    opts: { sinal?: "menos"; forte?: boolean; cor?: string; nota?: string } = {},
  ) => (
    <div style={{
      display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline",
      padding: "5px 0", borderTop: opts.forte ? "1px solid var(--border)" : undefined,
      marginTop: opts.forte ? 4 : 0,
    }}>
      <span style={{ fontSize: ".8rem", color: opts.forte ? "var(--text)" : "var(--muted)", fontWeight: opts.forte ? 700 : 400 }}>
        {rotulo}
        {opts.nota && <span style={{ display: "block", fontSize: ".75rem", color: "var(--muted)", fontWeight: 400 }}>{opts.nota}</span>}
      </span>
      <span style={{
        fontSize: ".84rem", whiteSpace: "nowrap", fontWeight: opts.forte ? 800 : 600,
        color: opts.cor ?? (opts.sinal === "menos" ? "var(--red)" : "var(--text)"),
      }}>
        {opts.sinal === "menos" || valor < -0.004 ? "−" : ""}{fmtBRL(Math.abs(valor))}
      </span>
    </div>
  );

  const itens = p.itens ?? [];

  // Linha do tempo — best-effort com o que a API do ML de fato devolve. Sem
  // timestamp de "pago" separado, o marco vem do status atual do pedido, não
  // de uma data específica. Isso é informativo, não uma garantia de SLA.
  const statusPago = ["paid", "confirmed"].includes(p.status.toLowerCase());
  // "Enviado" é o pacote fora da sua mão: ready_to_ship (etiqueta pronta,
  // impressa ou não) ainda NÃO é — ver envioJaSaiu.
  const statusEnviado = envioJaSaiu({ status: p.shippingStatus, entregueEm: p.dateDelivered });
  const marcos: { label: string; feito: boolean; nota?: string }[] = [
    { label: "Criado", feito: true, nota: `${formatDateBR(p.data)} ${p.hora}` },
    // Notas em português; código que não sabemos traduzir não aparece.
    { label: "Pago", feito: statusPago || !!p.dateDelivered, nota: rotuloDoStatusDoPedido(p.status) || undefined },
    { label: "Enviado", feito: statusEnviado, nota: rotuloDaLogistica(p.logisticType) || undefined },
    // Entrega e repasse chegam como data civil OU como instante ISO com fuso
    // — fatiar a string ("…T03:00:00.000-04:00".split("-")) mostrava lixo.
    // diaCivilBR separa os dois casos; inválido some em vez de virar data.
    { label: "Entregue", feito: !!p.dateDelivered, nota: dataParaExibir(p.dateDelivered) || undefined },
    {
      label: "Repasse liberado",
      feito: !!diaCivilBR(p.moneyReleaseDate) && diaCivilBR(p.moneyReleaseDate) <= hojeBR(),
      nota: dataParaExibir(p.moneyReleaseDate) || undefined,
    },
  ];

  return (
    <div style={{ padding: "12px 16px", display: "grid", gap: 18, gridTemplateColumns: "repeat(auto-fit, minmax(min(260px,100%),1fr))" }}>
      <div>
        <div style={{ fontSize: ".75rem", textTransform: "uppercase", letterSpacing: ".04em", color: "var(--muted)", marginBottom: 4 }}>
          Da venda até o seu bolso
        </div>
        {linha("Valor da venda", p.valor)}
        {/**
          * As duas notas abaixo existem pra conferência contra o painel do ML,
          * onde os mesmos dois números aparecem DIFERENTES — e conferido item
          * a item no pedido 2000018191968692, os dois lados estão certos:
          *
          *   tarifa · o ML exibe a BRUTA (R$ 2,58) e o estorno (R$ 0,75) em
          *            linhas separadas; a API devolve só a líquida (R$ 1,83),
          *            que é o que de fato sai do bolso. 2,58 − 0,75 = 1,83.
          *   frete  · o ML exibe em "Envios" o que o COMPRADOR pagou
          *            (R$ 17,99); o custo do vendedor é outro (R$ 2,20).
          *
          * Sem dizer isso na tela, a conferência dá a impressão de erro no
          * app — e foi exatamente essa a dúvida que originou estas linhas.
          */}
        {linha("Taxa do Mercado Livre", p.taxaML, { sinal: "menos", nota: "líquida — no ML aparece a bruta, com o estorno à parte" })}
        {!!p.cupom && linha("Cupom cobrado de você", p.cupom, { sinal: "menos", nota: "desconto dado ao comprador que o Mercado Pago tira do seu repasse" })}
        {linha("Frete", p.envio, {
          sinal: "menos",
          nota: p.freteDesconhecido ? "o Mercado Livre ainda não informou: o lucro abaixo está sem ele" : p.freteComprador
            ? `sua parte · no ML, "Envios" mostra ${fmtBRL(p.freteComprador)}`
            : "custo de envio do pedido — sua parte",
        })}
        {linha("Retorno", p.retorno, { forte: true, nota: "o que o ML te repassa" })}
        {linha("Custo do produto", p.cmv, { sinal: "menos", nota: "custo médio × unidades" })}
        {linha("Imposto", p.imposto, { sinal: "menos" })}
        {linha("Lucro bruto", p.lucro, {
          forte: true, cor: p.lucro >= 0 ? "var(--green)" : "var(--red)",
          nota: `margem de ${fmtPct(p.margem, 1)} sobre a venda`,
        })}
        {!p.vinculado && (
          <div style={{ marginTop: 8, fontSize: ".75rem", color: "var(--warning)", lineHeight: 1.5 }}>
            Produto sem cadastro no Estoque: o custo entra como zero, então esse
            lucro está <b>maior do que o real</b>.
          </div>
        )}
      </div>

      {itens.length > 1 && (
        <div>
          <div style={{ fontSize: ".75rem", textTransform: "uppercase", letterSpacing: ".04em", color: "var(--muted)", marginBottom: 4 }}>
            {itens.length} produtos nesta venda
            {(p.pedidosNoPacote ?? 1) > 1 && ` · pacote de ${p.pedidosNoPacote} pedidos do ML`}
          </div>
          {itens.map((it, i) => {
            // Margem deste PRODUTO, não do pedido inteiro — mesma fórmula
            // (lucro ÷ valor da venda) já usada pro pedido como um todo
            // (p.margem), só que aplicada por item. Sem isso a tela só dava
            // pra ver o lucro em R$ de cada produto, não se ele estava
            // puxando a margem da venda pra baixo ou pra cima.
            const margemItem = it.valor > 0 ? (it.lucro / it.valor) * 100 : 0;
            return (
              <div key={`${it.mlb}-${i}`} style={{ padding: "6px 0", borderTop: i ? "1px solid var(--border)" : undefined }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <span style={{ fontSize: ".8rem", fontWeight: 600 }}>{it.qtd}× {it.produto || it.mlb}</span>
                  <span style={{ textAlign: "right", flexShrink: 0 }}>
                    <span style={{ display: "block", fontSize: ".8rem", fontWeight: 700, whiteSpace: "nowrap", color: it.lucro >= 0 ? "var(--green)" : "var(--red)" }}>
                      {fmtBRL(it.lucro)}
                    </span>
                    <span style={{ display: "block", fontSize: ".75rem", fontWeight: 600, whiteSpace: "nowrap", color: it.lucro >= 0 ? "var(--green)" : "var(--red)" }}>
                      {fmtPct(margemItem, 1)} margem
                    </span>
                  </span>
                </div>
                {!it.vinculado && (
                  <div style={{ fontSize: ".75rem", color: "var(--warning)" }}>sem cadastro no Estoque — custo entra como zero, margem real é menor</div>
                )}
                <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>
                  venda {fmtBRL(it.valor)} · taxa {fmtBRL(it.taxaML)} · frete {fmtBRL(it.envio)} ·{it.cupom ? ` cupom ${fmtBRL(it.cupom)} ·` : ""}
                  custo {fmtBRL(it.cmv)} · imposto {fmtBRL(it.imposto)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div>
        <div style={{ fontSize: ".75rem", textTransform: "uppercase", letterSpacing: ".04em", color: "var(--muted)", marginBottom: 4 }}>
          Logística e repasse
        </div>

        {/* Status de entrega em português, como o painel do ML mostra. A
            linha de cima responde "onde está" e a de baixo, "quando chega" —
            que é o que se quer saber ao abrir o pedido. Regra e traducao em
            lib/domain/entrega-status.ts. */}
        {(() => {
          const e = statusDeEntrega({
            status: p.shippingStatus,
            substatus: p.shippingSubstatus,
            logistica: p.logisticType,
            estimadaEm: p.estimatedDelivery,
            estimadaAte: p.estimatedDeliveryLimit,
            entregueEm: p.dateDelivered,
          }, hojeBR());
          const cor = e.tom === "ok" ? "var(--green)"
            : e.tom === "problema" ? "var(--red)"
            : e.tom === "acao" ? "var(--warning)"
            : e.tom === "andamento" ? "var(--text)"
            : "var(--muted)";
          return (
            <div style={{
              padding: "8px 10px", borderRadius: 8, marginBottom: 10,
              background: "var(--surface2)", borderLeft: `3px solid ${cor}`,
            }}>
              <div style={{ fontSize: ".84rem", fontWeight: 700, color: cor }}>
                {e.titulo}
                {e.pedeAcao && (
                  <span className="chip chip-yellow" style={{ marginLeft: 8 }}>precisa de você</span>
                )}
              </div>
              {e.prazo && (
                <div style={{ fontSize: ".8rem", color: "var(--muted)", marginTop: 2 }}>{e.prazo}</div>
              )}
            </div>
          );
        })()}

        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 10 }}>
          {marcos.map((m) => (
            <div key={m.label} style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: ".82rem" }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, background: m.feito ? "var(--success,var(--green))" : "var(--border)" }} />
              <span style={{ color: m.feito ? "var(--text-primary,var(--text))" : "var(--text-muted,var(--muted))", fontWeight: m.feito ? 600 : 400 }}>{m.label}</span>
              {m.nota && <span style={{ color: "var(--text-muted,var(--muted))", fontSize: ".75rem" }}>· {m.nota}</span>}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: "5px 0", borderTop: "1px solid var(--border)" }}>
          <span style={{ fontSize: ".8rem", color: "var(--muted)" }}>
            {p.netReceived ? "Líquido no pagamento do produto" : "Repasse do Mercado Pago"}
            {!!p.netReceived && Math.abs(p.netReceived - p.retorno) > 0.05 && (
              <span style={{ display: "block", fontSize: ".75rem" }}>difere do retorno quando o frete (a parte do comprador) é acertado em outra cobrança</span>
            )}
            <span
              style={{
                display: "block", marginTop: 2, fontSize: ".75rem", fontWeight: 700,
                color: p.netReceived ? "var(--success,var(--green))" : "var(--warning)",
              }}
            >
              {p.netReceived ? "CONFIRMADO PELO MP" : "ESTIMADO (retorno calculado)"}
            </span>
          </span>
          <span style={{ fontSize: ".84rem", fontWeight: 700, color: "var(--text)" }}>
            {fmtBRL(p.netReceived || p.retorno)}
          </span>
        </div>

        {p.linkAnuncio && (
          <a href={p.linkAnuncio} target="_blank" rel="noopener noreferrer" className="ac-cta" style={{ display: "inline-block", marginTop: 10 }}>
            Abrir anúncio no Mercado Livre ↗
          </a>
        )}
      </div>
    </div>
  );
}

const SEM_METAS: GoalEntry[] = [];

export default function PedidosTab({ metas = SEM_METAS, onVerMetas, openOrderId, chaveDeNavegacao = 0 }: { metas?: GoalEntry[]; /** Leva pra Metas, onde a meta de margem bruta é definida. */ onVerMetas?: () => void; openOrderId?: string; chaveDeNavegacao?: number }) {
  const [range, setRange] = useState(() => monthRange());
  // A margem daqui é a BRUTA (antes do Ads e dos custos do mês), com meta própria — não é a líquida de Metas e Dashboard.
  const metaBruta = metasDeMargem(metas, range.to.slice(0, 7)).bruta;
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"todos" | "lucro" | "prejuizo" | "semcad" | "canceldevol">("todos");
  const [modo, setModo] = useState<"pedido" | "produto">("pedido");
  const [detalhe, setDetalhe] = useState<string | null>(null);
  // Deep link de uma notificação de venda (?tab=pedidos&order=...) — abre o
  // drawer assim que o pedido aparecer na lista carregada. Limitação
  // conhecida: só funciona pra pedido dentro do período/range já carregado
  // (por padrão, o mês atual); pedido mais antigo não abre sozinho.
  // setState síncrono no efeito é o mesmo falso positivo já documentado em
  // outros pontos do app (ex.: hidratação de estado a partir de dado
  // assíncrono/externo) — aqui é sincronizar o drawer com um prop que só
  // fica pronto depois da lista de pedidos carregar, não dá pra fazer isso
  // durante o render.
  /**
   * ─── POR QUE ESTA FICA COMO ESTÁ ─────────────────────────────────────
   *
   * As outras ocorrências desta regra no app eram espelhamento de prop em
   * estado, e viraram derivação — cada uma escondia um quadro de dado
   * errado. Esta não é isso.
   *
   * Aqui o que acontece é um EVENTO: chegou um deep link de notificação, e
   * o pedido apareceu na lista. Abrir o drawer é a reação a esse evento.
   * Não dá pra derivar porque `detalhe` também é do usuário — ele fecha o
   * drawer, e uma derivação o reabriria no render seguinte.
   *
   * Dá pra reescrever com dois estados extras (qual deep link já foi
   * consumido, qual foi fechado à mão), e o resultado é mais estado e mais
   * linhas pra descrever a mesma coisa. Efeito é a ferramenta certa pra
   * "aconteceu isto, reaja" — que é o que a própria documentação da regra
   * diz.
   */
  // O efeito antigo dependia de [openOrderId, pedidos] e reabria o drawer a cada
  // atualização da lista, mesmo depois de a pessoa fechá-lo. Agora o link é
  // consumido uma vez por navegação (ver lib/domain/deep-link-consumo).
  const abrirPedidoDoLink = useCallback((id: string) => setDetalhe(id), []);
  useDeepLinkConsumido(openOrderId, chaveDeNavegacao, !!openOrderId && pedidos.some((p) => p.order_id === openOrderId), abrirPedidoDoLink);
  const [adsByItem, setAdsByItem] = useState<Record<string, number>>({});
  // Filtros avançados — texto vazio = sem limite (não força 0).
  const [valorMin, setValorMin] = useState("");
  const [valorMax, setValorMax] = useState("");
  const [margemMin, setMargemMin] = useState("");
  const [margemMax, setMargemMax] = useState("");
  const [statusFiltro, setStatusFiltro] = useState("");
  const [produtoFiltro, setProdutoFiltro] = useState("");
  const [adsFiltro, setAdsFiltro] = useState<"" | "com" | "sem">("");
  const [logisticaFiltro, setLogisticaFiltro] = useState("");
  // Atalho "margem ≥ meta / < meta" — separado da faixa digitada (margemMin/Max)
  // porque a regra dele é outra: deixa de fora cancelado e sem cadastro, que é
  // o que faz a contagem na tela bater com a conta do dia (ver pedidos-margem).
  const [faixaMargem, setFaixaMargem] = useState<FaixaDeMargem>("");
  // Só apresentação (não vão pra lugar nenhum): painel de filtros, resumo
  // completo no celular e a legenda das contas.
  const [maisAberto, setMaisAberto] = useState(false);
  const [resumoAberto, setResumoAberto] = useState(false);
  const [legendaAberta, setLegendaAberta] = useState(false);
  // Filtros frequentes salvos no navegador (localStorage) — não é modelo
  // global, não precisa de Firestore nem de rule nova.
  // Mesma leitura preguiçosa dos planejados em EstoqueTab: o efeito que
  // substituía a lista logo depois custava um quadro com a barra de
  // filtros salvos vazia. `lerChaveApp` é segura sem `window`, e o
  // servidor nunca renderiza esta aba (portão de autenticação antes).
  const [filtrosSalvos, setFiltrosSalvos] = useState<FiltroSalvo[]>(() => lerFiltrosSalvos());

  function salvarFiltroAtual() {
    const nome = window.prompt("Nome para este filtro:")?.trim();
    if (!nome) return;
    const novo: FiltroSalvo = { nome, busca, filtro, valorMin, valorMax, margemMin, margemMax, statusFiltro, produtoFiltro, adsFiltro, logisticaFiltro, faixaMargem };
    const lista = [...filtrosSalvos.filter((f) => f.nome !== nome), novo];
    setFiltrosSalvos(lista);
    gravarFiltrosSalvos(lista);
  }

  function aplicarFiltroSalvo(f: FiltroSalvo) {
    setBusca(f.busca); setFiltro(f.filtro);
    setValorMin(f.valorMin); setValorMax(f.valorMax);
    setMargemMin(f.margemMin); setMargemMax(f.margemMax);
    setStatusFiltro(f.statusFiltro); setProdutoFiltro(f.produtoFiltro);
    setAdsFiltro(f.adsFiltro ?? ""); setLogisticaFiltro(f.logisticaFiltro ?? "");
    setFaixaMargem(f.faixaMargem ?? "");
  }

  function excluirFiltroSalvo(nome: string) {
    const lista = filtrosSalvos.filter((f) => f.nome !== nome);
    setFiltrosSalvos(lista);
    gravarFiltrosSalvos(lista);
  }

  // Trocar o filtro no meio da busca: a resposta do período anterior chega depois e não pode cobrir a nova.
  const seqLoad = useRef(criarSequenciador());
  const load = useCallback(async () => {
    const seq = seqLoad.current, meu = seq.proximo();
    setLoading(true);
    try {
      const [resPedidos, resAds] = await Promise.all([
        authedFetch(`/api/ml/pedidos?from=${range.from}&to=${range.to}`, { cache: "no-store" }),
        // Mesma rota que a aba Ads usa — gasto por MLB no período. Best-effort:
        // se falhar, o filtro "com/sem Ads" só some, o resto da tela funciona normal.
        authedFetch(`/api/ml/ads-spend?from=${range.from}&to=${range.to}`, { cache: "no-store" }).catch(() => null),
      ]);
      const lista = resPedidos.ok ? (await resPedidos.json()).pedidos ?? [] : [], ads = resAds?.ok ? (await resAds.json()).adsByItem ?? {} : {};
      if (!seq.ehAtual(meu)) return;
      setPedidos(lista);
      setAdsByItem(ads);
    } catch {
      if (!seq.ehAtual(meu)) return;
      setPedidos([]);
      setAdsByItem({});
    } finally {
      if (seq.ehAtual(meu)) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    // Dentro de um callback async: chamar direto no corpo do efeito faz a
    // regra tratar a função inteira como síncrona, mesmo com todo o setState
    // depois de um `await`.
    void (async () => { await load(); })();
  }, [load]);

  async function atualizar() {
    setLoading(true);
    // Re-sincroniza o PERÍODO que está sendo visto, não o mês corrente (sync-all
    // sem from/to cai no mês atual — se o pedido é de um mês anterior, o status
    // do envio nunca era re-buscado e ficava travado em "a caminho"/"ready_to_ship"
    // pra sempre, mesmo já tendo sido entregue de verdade no Mercado Livre).
    try { await authedFetch(`/api/ml/sync-all?from=${range.from}&to=${range.to}`, { method: "POST" }); } catch { /* ignora */ }
    await load();
  }

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const min = valorMin.trim() ? Number(valorMin.replace(",", ".")) : null;
    const max = valorMax.trim() ? Number(valorMax.replace(",", ".")) : null;
    const mMin = margemMin.trim() ? Number(margemMin.replace(",", ".")) : null;
    const mMax = margemMax.trim() ? Number(margemMax.replace(",", ".")) : null;
    return pedidos.filter((p) => {
      if (q && !(p.produto.toLowerCase().includes(q) || p.order_id.includes(q))) return false;
      if (filtro === "lucro" && p.lucro <= 0) return false;
      if (filtro === "prejuizo" && p.lucro >= 0) return false;
      if (filtro === "semcad" && p.vinculado) return false;
      if (filtro === "canceldevol" && !p.cancelado && !p.devolvido) return false;
      if (min != null && !Number.isNaN(min) && p.valor < min) return false;
      if (max != null && !Number.isNaN(max) && p.valor > max) return false;
      if (mMin != null && !Number.isNaN(mMin) && p.margem < mMin) return false;
      if (mMax != null && !Number.isNaN(mMax) && p.margem > mMax) return false;
      if (statusFiltro && p.status !== statusFiltro) return false;
      if (produtoFiltro) {
        const nomes = p.itens?.length ? p.itens.map((i) => i.produto) : [p.produto];
        if (!nomes.includes(produtoFiltro)) return false;
      }
      if (adsFiltro) {
        const temAds = pedidoTemAds(p, adsByItem);
        if (adsFiltro === "com" && !temAds) return false;
        if (adsFiltro === "sem" && temAds) return false;
      }
      if (logisticaFiltro && p.logisticType !== logisticaFiltro) return false;
      if (!naFaixaDeMargem(p, faixaMargem, metaBruta)) return false;
      return true;
    });
  }, [pedidos, busca, filtro, valorMin, valorMax, margemMin, margemMax, statusFiltro, produtoFiltro, adsFiltro, adsByItem, logisticaFiltro, faixaMargem, metaBruta]);

  /**
   * Só os ÚLTIMOS 15 na tela, e "Ver mais" (pedido do dono, 27/11/2026). A
   * lista vem do mais novo pro mais antigo; KPIs e totais continuam sobre
   * TODOS os filtrados — só o desenho das linhas é que pagina. Trocar período
   * ou filtro volta pros 15.
   */
  const paginaPedidos = usePaginacaoProgressiva(
    JSON.stringify([range.from, range.to, busca, filtro, valorMin, valorMax, margemMin, margemMax, statusFiltro, produtoFiltro, adsFiltro, logisticaFiltro, faixaMargem]),
    15,
  );
  const pedidosNaTela = filtrados.slice(0, paginaPedidos.limite);

  const statusOptions = useMemo(
    () => Array.from(new Set(pedidos.map((p) => p.status).filter(Boolean))).sort(),
    [pedidos],
  );

  const produtoOptions = useMemo(() => {
    const nomes = pedidos.flatMap((p) => (p.itens?.length ? p.itens.map((i) => i.produto) : [p.produto]));
    return Array.from(new Set(nomes.filter(Boolean))).sort();
  }, [pedidos]);

  const logisticaOptions = useMemo(
    () => Array.from(new Set(pedidos.map((p) => p.logisticType).filter(Boolean))).sort(),
    [pedidos],
  );

  /**
   * Consolida por produto os pedidos que estão no filtro atual.
   * Usa os ITENS (não o pedido inteiro): um pedido com 2 produtos precisa
   * somar cada um na sua linha. 'vendas' conta o pedido uma vez por produto —
   * 3 unidades num pedido só = 1 venda, 3 unidades.
   */
  const porProduto = useMemo(() => {
    const map = new Map<string, {
      produto: string; mlb: string; vendas: Set<string>; qtd: number;
      valor: number; retorno: number; custos: number; lucro: number; semCadastro: boolean;
    }>();
    for (const p of filtrados) {
      // Pedido antigo (sem detalhe por item): entra como uma linha só.
      const itens: ItemPedido[] = p.itens?.length
        ? p.itens
        : [{ produto: p.produto || "—", mlb: "", qtd: p.qtd, valor: p.valor, retorno: p.retorno,
             cmv: p.cmv, envio: p.envio, taxaML: p.taxaML, cupom: p.cupom, imposto: p.imposto, lucro: p.lucro,
             vinculado: p.vinculado }];
      for (const it of itens) {
        const chave = it.mlb || it.produto || "—";
        const cur = map.get(chave) ?? {
          produto: it.produto || "—", mlb: it.mlb, vendas: new Set<string>(), qtd: 0,
          valor: 0, retorno: 0, custos: 0, lucro: 0, semCadastro: false,
        };
        cur.vendas.add(p.order_id);
        cur.qtd += it.qtd;
        cur.valor += it.valor;
        cur.retorno += it.retorno;
        cur.custos += it.cmv + it.envio + it.taxaML + (it.cupom ?? 0) + it.imposto;
        cur.lucro += it.lucro;
        if (!it.vinculado) cur.semCadastro = true;
        map.set(chave, cur);
      }
    }
    return Array.from(map.values())
      .map((r) => ({ ...r, nVendas: r.vendas.size, margem: r.valor > 0 ? (r.lucro / r.valor) * 100 : 0 }))
      .sort((a, b) => b.qtd - a.qtd);
  }, [filtrados]);

  const prejuizoN = pedidos.filter((p) => p.lucro < 0).length;
  const semCadN = pedidos.filter((p) => !p.vinculado).length;
  const cancelDevolN = pedidos.filter((p) => p.cancelado || p.devolvido).length;

  // Faturamento é BRUTO de propósito (tudo que passou, como no Dashboard).
  // Retorno e lucro, não: somavam o lucro "como se tivesse vendido" de
  // pedido cancelado e devolvido.
  const validosFiltrados = filtrados.filter(ehVendaValida);
  const totalLucro = validosFiltrados.reduce((s, p) => s + p.lucro, 0);
  const totalValor = filtrados.reduce((s, p) => s + p.valor, 0);
  const totalRetorno = validosFiltrados.reduce((s, p) => s + p.retorno, 0);
  /**
   * PONDERADA por valor, só vendas válidas com custo conhecido. Era a média
   * SIMPLES de todas as linhas (cancelado e sem cadastro inclusos): um pedido
   * de R$ 20 a 20% pesava igual a um de R$ 600 a 8%, e o número ficava longe
   * da conta do dia sem motivo aparente. Ver lib/domain/pedidos-margem.ts.
   */
  const margemDoFiltro = margemPonderada(filtrados).margem;

  const hoje = hojeNaOperacao();
  const ehHoje = range.from === hoje && range.to === hoje;
  // saudável (bateu a meta de margem) / atenção (positiva mas abaixo) / prejuízo (<0)
  const margemTag = (m: number) => {
    const s = getMarginStatus(m, metaBruta);
    return s === "saudavel" ? "tag-g" : s === "atencao" ? "tag-y" : "tag-r";
  };

  // ── Filtros ativos: o que está valendo, cada um removível ──
  const rotuloStatus = (st: string) => rotuloDoStatusDoPedido(st) || "Outro status";
  const rotuloLogistica = (l: string) => rotuloDaLogistica(l) || "Outra logística";
  const faixaTexto = (min: string, max: string, un: "R$" | "%") => {
    const f = (v: string) => (un === "R$" ? `R$ ${v}` : `${v}%`);
    return min && max ? `${f(min)} a ${f(max)}` : min ? `a partir de ${f(min)}` : `até ${f(max)}`;
  };
  const ROTULO_RAPIDO = { todos: "Todos", lucro: "Lucrativos", prejuizo: "Prejuízo", semcad: "Sem cadastro", canceldevol: "Cancelado/Devolvido" } as const;
  const avancados: { chave: string; rotulo: string; remover: () => void }[] = [
    ...(valorMin || valorMax ? [{ chave: "valor", rotulo: `Valor ${faixaTexto(valorMin, valorMax, "R$")}`, remover: () => { setValorMin(""); setValorMax(""); } }] : []),
    ...(margemMin || margemMax ? [{ chave: "margem", rotulo: `Margem bruta ${faixaTexto(margemMin, margemMax, "%")}`, remover: () => { setMargemMin(""); setMargemMax(""); } }] : []),
    ...(faixaMargem ? [{ chave: "faixa", rotulo: faixaMargem === "acima" ? `Margem bruta ≥ meta (${fmtPct(metaBruta, 0)})` : `Margem bruta < meta (${fmtPct(metaBruta, 0)})`, remover: () => setFaixaMargem("") }] : []),
    ...(statusFiltro ? [{ chave: "status", rotulo: `Status: ${rotuloStatus(statusFiltro)}`, remover: () => setStatusFiltro("") }] : []),
    ...(produtoFiltro ? [{ chave: "produto", rotulo: `Produto: ${produtoFiltro}`, remover: () => setProdutoFiltro("") }] : []),
    ...(adsFiltro ? [{ chave: "ads", rotulo: adsFiltro === "com" ? "Com Ads" : "Sem Ads", remover: () => setAdsFiltro("") }] : []),
    ...(logisticaFiltro ? [{ chave: "logistica", rotulo: `Logística: ${rotuloLogistica(logisticaFiltro)}`, remover: () => setLogisticaFiltro("") }] : []),
  ];
  const ativos = [
    ...(busca.trim() ? [{ chave: "busca", rotulo: `Busca: “${busca.trim()}”`, remover: () => setBusca("") }] : []),
    ...(filtro !== "todos" ? [{ chave: "rapido", rotulo: ROTULO_RAPIDO[filtro], remover: () => setFiltro("todos") }] : []),
    ...avancados,
  ];
  function limparFiltros() {
    setBusca(""); setFiltro("todos");
    setValorMin(""); setValorMax(""); setMargemMin(""); setMargemMax("");
    setStatusFiltro(""); setProdutoFiltro(""); setAdsFiltro(""); setLogisticaFiltro(""); setFaixaMargem("");
  }
  const statusDaMargem = margemDoFiltro == null ? null : getMarginStatus(margemDoFiltro, metaBruta);

  return (
    <div className={`dash ${css.raiz}`}>
      {/* Cabeçalho: título e atualizar à esquerda, período à direita. */}
      <div className={css.cab}>
        <div className={css.cabTitulo}>
          <h2 className={css.titulo}>Pedidos</h2>
          <button type="button" className="btn btn-sm btn-ghost" onClick={atualizar} disabled={loading} aria-busy={loading}>
            {loading ? "Atualizando…" : "⟳ Atualizar"}
          </button>
        </div>
        <div className={css.cabPeriodo}>
          <button
            type="button" className={`chip-filtro ${css.chip}`} aria-pressed={ehHoje}
            onClick={() => setRange(ehHoje ? monthRange() : { from: hoje, to: hoje })}
            title={ehHoje ? "Voltar pro mês" : "Só os pedidos de hoje"}
          >Hoje</button>
          <DateRangePicker from={range.from} to={range.to} onApply={(from, to) => setRange({ from, to })} />
        </div>
      </div>

      {/* Resumo compacto: uma faixa só, pra lista aparecer sem rolar. No
          celular ficam Pedidos, Faturamento e Lucro; o resto abre no botão. */}
      <section className={css.resumo} aria-label="Resumo do período" data-aberto={resumoAberto || undefined}>
        <div className={css.res}>
          <span className={css.resLbl}>Pedidos</span>
          <b className={css.resVal}>{filtrados.length}</b>
          <span className={css.resSub}>no filtro</span>
        </div>
        <div className={css.res}>
          <span className={css.resLbl}>Faturamento</span>
          <b className={css.resVal}>{fmtBRL(totalValor)}</b>
          <span className={css.resSub}>bruto</span>
        </div>
        <div className={css.res} data-sec title="Valor menos taxa e frete, sem pedidos cancelados ou devolvidos">
          <span className={css.resLbl}>Retorno</span>
          <b className={css.resVal}>{fmtBRL(totalRetorno)}</b>
          <span className={css.resSub}>sem taxa e frete</span>
        </div>
        <div className={css.res} title="Retorno menos custos, antes do Ads">
          <span className={css.resLbl}>Lucro bruto</span>
          <b className={css.resVal} data-tom={totalLucro >= 0 ? "pos" : "neg"}>{fmtBRL(totalLucro)}</b>
          <span className={css.resSub}>antes do Ads</span>
        </div>
        {/* Margem em cor de TEXTO: o tom só no ponto ao lado, contra a meta —
            o número amarelo fixo parecia um alerta permanente. */}
        <div className={css.res} data-sec title={`Margem bruta: lucro dos pedidos ÷ valor vendido, antes do Ads e dos custos do mês. Meta: ${fmtPct(metaBruta, 0)}`}>
          <span className={css.resLbl}>Margem bruta</span>
          <b className={css.resVal}>{margemDoFiltro == null ? "—" : fmtPct(margemDoFiltro, 1)}</b>
          <span className={css.resSub}>
            {statusDaMargem && <span className={css.ponto} data-tom={statusDaMargem} aria-hidden="true" />}
            {onVerMetas ? <button type="button" className={css.linkMeta} onClick={onVerMetas} title="Mudar a meta de margem bruta em Metas">meta {fmtPct(metaBruta, 0)}</button> : <>meta {fmtPct(metaBruta, 0)}</>}
            {statusDaMargem && <span className="sr-only">{statusDaMargem === "saudavel" ? " — na meta" : statusDaMargem === "atencao" ? " — abaixo da meta" : " — prejuízo"}</span>}
          </span>
        </div>
        <div className={css.res} data-sec>
          <span className={css.resLbl}>Ticket médio</span>
          <b className={css.resVal}>{fmtBRL(filtrados.length ? totalValor / filtrados.length : 0)}</b>
          <span className={css.resSub}>por pedido</span>
        </div>
        <button type="button" className={css.resumoMais} aria-expanded={resumoAberto} onClick={() => setResumoAberto((v) => !v)}>
          {resumoAberto ? "Ver resumo curto" : "Ver resumo completo"}
        </button>
      </section>

      {/* Busca, filtros rápidos e o acesso aos demais filtros. */}
      <div className={css.ferramentasCaixa}>
      <div className={css.ferramentas}>
        <input
          type="search" className={`campo-busca ${css.busca}`} placeholder="Produto ou pedido" value={busca}
          aria-label="Buscar pedido por produto ou número" autoComplete="off"
          onChange={(e) => setBusca(e.target.value)}
        />
        <div className={css.rapidos} role="group" aria-label="Filtros rápidos">
          {([
            ["todos", `Todos (${pedidos.length})`, "neutro"],
            ["lucro", "Lucrativos", "pos"],
            ["prejuizo", `Prejuízo (${prejuizoN})`, "neg"],
            ["semcad", `Sem cadastro (${semCadN})`, "aten"],
            ["canceldevol", `Cancelado/Devolvido (${cancelDevolN})`, "info"],
          ] as const).map(([id, label, tom]) => (
            <button
              key={id} type="button" onClick={() => setFiltro(id)} aria-pressed={filtro === id}
              className={`chip-filtro ${css.chip}`} data-tom={tom}
            >{label}</button>
          ))}
        </div>
        <button
          type="button" className={`btn btn-sm btn-ghost ${css.mais}`} aria-expanded={maisAberto} aria-controls="ped-mais-filtros"
          aria-label={avancados.length ? `Mais filtros, ${avancados.length} ${avancados.length === 1 ? "ativo" : "ativos"}` : "Mais filtros"}
          onClick={() => setMaisAberto((v) => !v)}
        >
          <span className={css.rotuloLongo}>Mais filtros</span><span className={css.rotuloCurto}>Filtros</span>
          {avancados.length > 0 && <span className={css.cont} aria-hidden="true">{avancados.length}</span>}
          <span aria-hidden="true" className={css.maisSeta}>{maisAberto ? "▴" : "▾"}</span>
        </button>
      </div>
      </div>

      {maisAberto && (
        <div id="ped-mais-filtros" className={css.maisPainel}>
          <div className={css.maisGrade}>
            <CampoFaixa id="ped-valor" nome="Valor" unidade="R$" min={valorMin} max={valorMax} onMin={setValorMin} onMax={setValorMax} larg={96} />
            <CampoFaixa id="ped-margem" nome="Margem bruta" unidade="%" min={margemMin} max={margemMax} onMin={setMargemMin} onMax={setMargemMax} larg={80} />
            <label className={css.campo}>
              <span>Margem bruta × meta</span>
              <select value={faixaMargem} onChange={(e) => setFaixaMargem(e.target.value as FaixaDeMargem)}>
                <option value="">Todas</option>
                <option value="acima">Na meta (≥ {fmtPct(metaBruta, 0)})</option>
                <option value="abaixo">Abaixo da meta</option>
              </select>
            </label>
            {statusOptions.length > 1 && (
              <label className={css.campo}>
                <span>Status</span>
                <select value={statusFiltro} onChange={(e) => setStatusFiltro(e.target.value)}>
                  <option value="">Todos</option>
                  {statusOptions.map((st) => <option key={st} value={st}>{rotuloStatus(st)}</option>)}
                </select>
              </label>
            )}
            {produtoOptions.length > 1 && (
              <label className={`${css.campo} ${css.campoLargo}`}>
                <span>Produto</span>
                <select value={produtoFiltro} onChange={(e) => setProdutoFiltro(e.target.value)}>
                  <option value="">Todos</option>
                  {produtoOptions.map((pr) => <option key={pr} value={pr}>{pr}</option>)}
                </select>
              </label>
            )}
            <label className={css.campo}>
              <span>Ads</span>
              <select value={adsFiltro} onChange={(e) => setAdsFiltro(e.target.value as "" | "com" | "sem")}>
                <option value="">Todos</option>
                <option value="com">Com Ads</option>
                <option value="sem">Sem Ads</option>
              </select>
            </label>
            {logisticaOptions.length > 1 && (
              <label className={css.campo}>
                <span>Logística</span>
                <select value={logisticaFiltro} onChange={(e) => setLogisticaFiltro(e.target.value)}>
                  <option value="">Todas</option>
                  {logisticaOptions.map((l) => <option key={l} value={l}>{rotuloLogistica(l ?? "")}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className={css.maisRodape}>
            {filtrosSalvos.length > 0 && (
              <div className={css.salvos}>
                <span>Salvos:</span>
                {filtrosSalvos.map((f) => (
                  <span key={f.nome} className={css.salvo}>
                    <button type="button" onClick={() => aplicarFiltroSalvo(f)}>{f.nome}</button>
                    <button type="button" onClick={() => excluirFiltroSalvo(f.nome)} aria-label={`Excluir filtro ${f.nome}`}>✕</button>
                  </span>
                ))}
              </div>
            )}
            <button type="button" className="btn btn-xs btn-ghost" style={{ marginLeft: "auto" }} onClick={salvarFiltroAtual}>
              Salvar filtro atual
            </button>
          </div>
        </div>
      )}

      {/* O que está valendo agora — cada filtro sai no ✕, todos no "Limpar". */}
      {ativos.length > 0 && (
        <div className={css.ativos} role="group" aria-label="Filtros ativos">
          {ativos.map((a) => (
            <button key={a.chave} type="button" className={css.ativo} onClick={a.remover} aria-label={`Remover filtro ${a.rotulo}`}>
              <span>{a.rotulo}</span><span aria-hidden="true">✕</span>
            </button>
          ))}
          <button type="button" className="btn btn-xs btn-ghost" onClick={limparFiltros}>Limpar filtros</button>
        </div>
      )}

      {!maisAberto && filtrosSalvos.length > 0 && ativos.length === 0 && (
        <div className={css.salvos}>
          <span>Filtros salvos:</span>
          {filtrosSalvos.map((f) => (
            <span key={f.nome} className={css.salvo}>
              <button type="button" onClick={() => aplicarFiltroSalvo(f)}>{f.nome}</button>
              <button type="button" onClick={() => excluirFiltroSalvo(f.nome)} aria-label={`Excluir filtro ${f.nome}`}>✕</button>
            </span>
          ))}
        </div>
      )}

      {/* Lista */}
      <div className={`panel ${css.lista}`}>
        <div className={css.listaTopo}>
          {/* Alterna entre a lista de pedidos e o consolidado por produto */}
          <div className="seg" role="group" aria-label="Ver por">
            <button type="button" className={`seg-btn ${modo === "pedido" ? "active" : ""}`} aria-pressed={modo === "pedido"} onClick={() => setModo("pedido")}>
              Por pedido ({filtrados.length})
            </button>
            <button type="button" className={`seg-btn ${modo === "produto" ? "active" : ""}`} aria-pressed={modo === "produto"} onClick={() => setModo("produto")}>
              Por produto ({porProduto.length})
            </button>
          </div>
          {/* Sem este aviso, a soma das margens daqui nunca fecha com a do
              Dashboard, e parece erro de cálculo quando é diferença de
              escopo: publicidade é do dia, não do pedido. */}
          <span className={css.nota}>Não inclui Ads — é gasto do dia, não do pedido</span>
          <button type="button" className={css.legendaBtn} aria-expanded={legendaAberta} aria-controls="ped-legenda" onClick={() => setLegendaAberta((v) => !v)}>
            Como calculamos
          </button>
        </div>
        {legendaAberta && (
          <div id="ped-legenda" className={css.legenda}>
            {modo === "produto"
              ? <><b>Vendas</b> = nº de pedidos · <b>Un</b> = unidades vendidas · um pedido com 3 unidades conta como 1 venda e 3 unidades</>
              : <>
                  <b>Retorno</b> = Valor − Taxa ML − Frete − Cupom · <b>Custos</b> = CMV + Frete + Taxa + Cupom + Imposto ·{" "}
                  <b>Lucro bruto</b> = Valor − Custos · <b>Margem bruta</b> = Lucro bruto ÷ Valor, antes do Ads e dos custos do mês (a líquida fica em Metas) · retorno, lucro e margem do resumo deixam de fora cancelado e devolvido ·{" "}
                  <b>clique num pedido</b> para ver a conta completa
                </>}
          </div>
        )}
        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--muted)" }}>Carregando pedidos…</div>
        ) : filtrados.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--muted)" }}>Nenhum pedido no período.</div>
        ) : modo === "produto" ? (
          <>
          {/* Celular: cartões */}
          <div className="ped-cards">
            {porProduto.map((r) => (
              <div key={r.mlb || r.produto} className={`ped-card ${r.lucro >= 0 ? "pos" : "neg"}`} style={{ cursor: "default" }}>
                <div className="ped-card-top">
                  <span className="ped-card-nome">
                    {r.produto}
                    {r.semCadastro && <span className="ped-badge semcad" style={{ marginLeft: 6 }}>SEM CADASTRO</span>}
                  </span>
                  <span className="ped-card-lucro" style={{ color: r.lucro >= 0 ? "var(--green)" : "var(--red)" }}>{fmtBRL(r.lucro)}</span>
                </div>
                <div className="ped-card-meta">
                  <span><b style={{ color: "var(--accent)" }}>{r.qtd}</b> un · {r.nVendas} venda(s)</span>
                  {r.mlb && <span>{r.mlb}</span>}
                  <span className={`tag ${margemTag(r.margem)}`} style={{ marginLeft: "auto" }}>{fmtPct(r.margem, 1)}</span>
                </div>
                <div className="ped-card-grid">
                  <div className="ped-card-cell"><span>Faturamento</span><b>{fmtBRL(r.valor)}</b></div>
                  <div className="ped-card-cell"><span>Retorno</span><b>{fmtBRL(r.retorno)}</b></div>
                  <div className="ped-card-cell"><span>Custos</span><b style={{ color: "var(--red-text)" }}>−{fmtBRL(r.custos)}</b></div>
                </div>
              </div>
            ))}
          </div>
          {/* Desktop: tabela */}
          <div className={`table-wrapper only-desktop ${css.tabela}`}>
            <table className="tbl-modern">
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Produto</th>
                  <th style={{ textAlign: "right" }}>Vendas</th>
                  <th style={{ textAlign: "right" }}>Un</th>
                  <th style={{ textAlign: "right" }}>Faturamento</th>
                  <th style={{ textAlign: "right" }}>Retorno</th>
                  <th style={{ textAlign: "right" }}>Custos</th>
                  <th style={{ textAlign: "right" }} title="Antes do Ads e dos custos do mês">Lucro bruto</th>
                  <th title="Lucro bruto ÷ valor, antes do Ads e dos custos do mês">Margem bruta</th>
                </tr>
              </thead>
              <tbody>
                {porProduto.map((r) => (
                  <tr key={r.mlb || r.produto} data-tom={r.lucro >= 0 ? "pos" : "neg"}>
                    <td className={css.produto}>
                      <span className={css.produtoNome} title={r.produto}>{r.produto}</span>
                      {(r.mlb || r.semCadastro) && (
                        <span className={css.produtoLinha}>
                          {r.mlb && <span>{r.mlb}</span>}
                          {r.semCadastro && <span className="ped-badge semcad">SEM CADASTRO</span>}
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{r.nVendas}</td>
                    <td style={{ textAlign: "right", fontWeight: 700, color: "var(--accent)", whiteSpace: "nowrap" }}>{r.qtd}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{fmtBRL(r.valor)}</td>
                    <td style={{ textAlign: "right", fontWeight: 600, whiteSpace: "nowrap" }}>{fmtBRL(r.retorno)}</td>
                    <td style={{ textAlign: "right", color: "var(--red-text)", whiteSpace: "nowrap" }}>−{fmtBRL(r.custos)}</td>
                    <td style={{ textAlign: "right", fontWeight: 800, whiteSpace: "nowrap", color: r.lucro >= 0 ? "var(--green)" : "var(--red)" }}>{fmtBRL(r.lucro)}</td>
                    <td><span className={`tag ${margemTag(r.margem)}`}>{fmtPct(r.margem, 1)}</span></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td style={{ textAlign: "left", fontWeight: 800 }}>Total · {porProduto.length} produto(s)</td>
                  <td style={{ textAlign: "right", fontWeight: 800 }}>{porProduto.reduce((s, r) => s + r.nVendas, 0)}</td>
                  <td style={{ textAlign: "right", fontWeight: 800, color: "var(--accent)" }}>{porProduto.reduce((s, r) => s + r.qtd, 0)}</td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{fmtBRL(porProduto.reduce((s, r) => s + r.valor, 0))}</td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{fmtBRL(porProduto.reduce((s, r) => s + r.retorno, 0))}</td>
                  <td style={{ textAlign: "right", fontWeight: 700, color: "var(--red-text)" }}>−{fmtBRL(porProduto.reduce((s, r) => s + r.custos, 0))}</td>
                  <td style={{ textAlign: "right", fontWeight: 800, color: totalLucro >= 0 ? "var(--green)" : "var(--red)" }}>{fmtBRL(porProduto.reduce((s, r) => s + r.lucro, 0))}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          </>
        ) : (
          <>
          {/* Celular: cartões (clicáveis pra abrir o detalhe) */}
          <div className="ped-cards">
            {pedidosNaTela.map((p) => {
              const custos = p.cmv + p.envio + p.taxaML + (p.cupom ?? 0) + p.imposto;
              return (
                <div key={p.order_id} className={`ped-card ${p.lucro >= 0 ? "pos" : "neg"}`} onClick={() => setDetalhe(p.order_id)}>
                  <div className="ped-card-top">
                    <span className="ped-card-nome">
                      {p.produto || "—"}
                      {!p.vinculado && <span className="ped-badge semcad" style={{ marginLeft: 6 }}>SEM CADASTRO</span>}
                      {(p.itens?.length ?? 0) > 1 && <span className="ped-badge multi" style={{ marginLeft: 6 }}>{p.itens?.length} PRODUTOS</span>}
                      <CancelDevolBadge pedido={p} />
                    </span>
                    <span className="ped-card-lucro" style={{ color: p.lucro >= 0 ? "var(--green)" : "var(--red)" }}>{fmtBRL(p.lucro)}</span>
                  </div>
                  <div className="ped-card-meta">
                    <span>{formatDateBR(p.data)} {p.hora}</span>
                    <span>#{p.order_id}</span>
                    <span>{p.qtd} un</span>
                    <span className={`tag ${margemTag(p.margem)}`} style={{ marginLeft: "auto" }}>{fmtPct(p.margem, 1)}</span>
                  </div>
                  <div className="ped-card-grid">
                    <div className="ped-card-cell"><span>Valor</span><b>{fmtBRL(p.valor)}</b></div>
                    <div className="ped-card-cell"><span>Retorno</span><b>{fmtBRL(p.retorno)}</b></div>
                    <div className="ped-card-cell"><span>Custos</span><b style={{ color: "var(--red-text)" }}>−{fmtBRL(custos)}</b></div>
                    <div className="ped-card-cell"><span style={{ color: "var(--accent)" }}>▾ detalhes</span></div>
                  </div>
                </div>
              );
            })}
          </div>
          {/* Desktop: tabela */}
          <div className={`table-wrapper only-desktop ${css.tabela}`}>
            <table className="tbl-modern">
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Data</th>
                  <th style={{ textAlign: "left" }}>Produto</th>
                  <th>Qtd</th>
                  <th style={{ textAlign: "right" }}>Valor</th>
                  <th style={{ textAlign: "right" }}>Retorno</th>
                  <th style={{ textAlign: "right" }}>Custos</th>
                  <th style={{ textAlign: "right" }} title="Antes do Ads e dos custos do mês">Lucro bruto</th>
                  <th title="Lucro bruto ÷ valor, antes do Ads e dos custos do mês">Margem bruta</th>
                </tr>
              </thead>
              <tbody>
                {pedidosNaTela.map((p) => {
                  const custos = p.cmv + p.envio + p.taxaML + (p.cupom ?? 0) + p.imposto;
                  const prej = p.lucro < 0;
                  return (
                    <tr
                      key={p.order_id}
                      onClick={() => setDetalhe(p.order_id)}
                      data-tom={prej ? "neg" : "pos"}
                      style={{ cursor: "pointer" }}
                    >
                      <td style={{ textAlign: "left", color: "var(--muted)", whiteSpace: "nowrap", fontSize: ".82rem" }}>
                        {formatDateBR(p.data)}<span style={{ fontSize: ".75rem", display: "block", opacity: .7 }}>{p.hora}</span>
                      </td>
                      <td className={css.produto}>
                        {/* Só o nome corta; os selos vão pra linha do número e nunca somem. */}
                        <span className={css.produtoNome} title={p.produto}>{p.produto || "—"}</span>
                        <span className={css.produtoLinha}>
                          <span>#{p.order_id}</span>
                          {!p.vinculado && <span className="ped-badge semcad">SEM CADASTRO</span>}
                          {(p.itens?.length ?? 0) > 1 && <span className="ped-badge multi">{p.itens?.length} PRODUTOS</span>}
                          {p.freteDesconhecido && <span className="ped-badge aten">FRETE A CONFIRMAR</span>}
                          <CancelDevolBadge pedido={p} />
                        </span>
                      </td>
                      <td style={{ color: "var(--muted)" }}>{p.qtd}</td>
                      <td style={{ textAlign: "right", color: "var(--text)", whiteSpace: "nowrap" }}>{fmtBRL(p.valor)}</td>
                      <td style={{ textAlign: "right", color: "var(--text)", fontWeight: 600, whiteSpace: "nowrap" }}>{fmtBRL(p.retorno)}</td>
                      <td style={{ textAlign: "right", color: "var(--red-text)", whiteSpace: "nowrap" }}>
                        −{fmtBRL(custos)}
                        <span style={{ marginLeft: 5, color: "var(--muted)", fontSize: ".75rem" }}>▾</span>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 800, whiteSpace: "nowrap", color: p.lucro >= 0 ? "var(--green)" : "var(--red)" }}>{fmtBRL(p.lucro)}</td>
                      <td><span className={`tag ${margemTag(p.margem)}`}>{fmtPct(p.margem, 1)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtrados.length > pedidosNaTela.length && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "center", padding: "14px 0 4px" }}>
              <span style={{ fontSize: ".82rem", color: "var(--muted)" }}>Mostrando {pedidosNaTela.length} de {filtrados.length} pedidos</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={paginaPedidos.mostrarMais}>Ver mais {Math.min(15, filtrados.length - pedidosNaTela.length)}</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={paginaPedidos.mostrarTudo}>Ver todos</button>
            </div>
          )}
          </>
        )}
      </div>

      {detalhe && (() => {
        const p = pedidos.find((x) => x.order_id === detalhe);
        if (!p) return null;
        return (
          <Drawer open onClose={() => setDetalhe(null)} titulo={`Detalhe do pedido ${p.order_id}`}>
              <div className="drawer-head">
                <div>
                  <div className="drawer-title">{p.produto || "—"}</div>
                  <div className="drawer-sub">#{p.order_id} · {formatDateBR(p.data)} {p.hora}</div>
                </div>
                <button type="button" className="drawer-close" onClick={() => setDetalhe(null)} aria-label="Fechar detalhe do pedido">✕</button>
              </div>
              <div className="drawer-body">
                <DetalhePedido pedido={p} />
              </div>
          </Drawer>
        );
      })()}
    </div>
  );
}
