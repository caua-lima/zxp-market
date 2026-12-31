"use client";

import { Fragment, useMemo, useState } from "react";
import Modal from "@/components/Modal";
import { BotaoDeAplicar } from "@/components/ads/BotaoDeAplicar";
import { Ficha } from "@/components/robo/Fichas";
import { abrirNaMao } from "@/components/ads/mudar";
import { fmtBRL } from "@/lib/domain/calc";
import { agregarPorCampanha, rotuloCampanha, type CampanhaAgregada, type ItemParaCampanha, type MetricasReais } from "@/lib/domain/ads-campaigns";
import { contarDoDia, grupoDoDia, pioresPrimeiro } from "@/lib/domain/ads-do-dia";
import type { Consolidacao } from "@/lib/domain/ads-consolidacao";
import { corMargem, corRoas, num, type Modo } from "./ads-types";
import AdsFunnel from "./AdsFunnel";
import { SeloAprendendo } from "./SeloAprendendo";
import type { Aprendizado } from "@/lib/domain/ads-aprendizado";
import type { DecisaoAds } from "@/lib/domain/robo/regras-ads";
import t from "./AdsTable.module.css";

const TOM_DO_GRUPO = { prejuizo: "ruim", baixa: "atencao", boa: "bom", semconta: undefined, semgasto: undefined } as const;
/** Verde só quando paga a conta: um ROAS "bom" abaixo do mínimo da campanha é prejuízo, e verde ali enganava. */
const corDoRoas = (c: CampanhaAgregada) =>
  c.roas == null ? "var(--muted)" : c.roasEquilibrio == null ? corRoas(c.roas) : c.roas >= c.roasEquilibrio ? "var(--green)" : "var(--red-text)";
const plural = (n: number, um: string, varios: string) => `${num(n)} ${n === 1 ? um : varios}`;

/**
 * Performance POR CAMPANHA. O funil do topo soma tudo, o que esconde o caso
 * mais comum: uma campanha saudável carregando outra que sangra. Aqui cada
 * campanha tem seu próprio "Ver performance", que abre o mesmo funil aplicado
 * só a ela — mesmas fórmulas, mesmo componente, só o recorte muda.
 */
export default function AdsCampaignList({ itens, modo, metricasReais, consolidacao, aprendizado, decisoes, motivos, podeMudar = false, umDia = false, meta = 10 }: {
  itens: ItemParaCampanha[];
  modo: Modo;
  /**
   * Métricas que o ML devolve pra própria campanha. Mandam sobre a soma dos
   * anúncios — ver agregarPorCampanha. Sem elas a tela continua funcionando,
   * só volta a derivar (e a divergir do painel quando um anúncio roda em
   * mais de uma campanha).
   */
  metricasReais?: Map<string, MetricasReais>;
  /**
   * O ML ainda não consolidou ONTEM no recurso de campanha. Sem isto a tela
   * comparava uma fonte sem ontem com outra com ontem e acendia "rateado" em
   * quase toda campanha (ver lib/domain/ads-consolidacao.ts).
   */
  consolidacao?: Consolidacao | null;
  /** Campanhas alteradas há menos de 7 dias no ML: ganham o selo "Aprendendo" (ads-aprendizado.ts). */
  aprendizado?: ReadonlyMap<string, Aprendizado>;
  /** O que o robô manda fazer em cada campanha, nos últimos 5 dias. Só vem para Master. */
  decisoes?: ReadonlyMap<string, DecisaoAds> | null;
  /** As mesmas decisões, em qualquer período: a janela da campanha mostra o motivo e diz que é dos últimos 5 dias. */
  motivos?: ReadonlyMap<string, DecisaoAds> | null;
  /** Master muda ROAS e verba daqui, direto no Mercado Livre. */
  podeMudar?: boolean;
  /** O filtro é de um dia só: a lista vem do pior para o melhor, e o robô diz que olhou 5 dias. */
  umDia?: boolean;
  /** Margem líquida que a loja busca (%): abaixo dela é "margem baixa". */
  meta?: number;
}) {
  // "log" (logística) não tem recorte próprio de campanha — cai no geral.
  const modoAgg: "pub" | "geral" = modo === "pub" ? "pub" : "geral";
  const defasadas = !!consolidacao?.pendente;
  const campanhas = useMemo(
    () => {
      const lista = agregarPorCampanha(itens, modoAgg, metricasReais, { campanhasDefasadas: defasadas });
      return umDia ? pioresPrimeiro(lista, meta) : lista;
    },
    [itens, modoAgg, metricasReais, defasadas, umDia, meta],
  );
  const doDia = umDia ? contarDoDia(campanhas, meta) : null;
  const primeiraSemGasto = umDia ? campanhas.findIndex((c) => grupoDoDia(c, meta) === "semgasto") : -1;
  const [aberta, setAberta] = useState<CampanhaAgregada | null>(null);

  if (campanhas.length === 0) return null;

  return (
    <div className="panel">
      <div className="panel-head" style={{ marginBottom: 8 }}>
        <span className="panel-title">Performance por campanha</span>
        <span className="panel-sub">
          {campanhas.length} campanha(s) · {umDia ? "as piores primeiro" : "na ordem do painel do Mercado Ads"}
          {/* A legenda evita que o "≈" vire um simbolo misterioso: aparece so
              quando ha ao menos uma linha rateada, e explica na hora. */}
          {campanhas.some((c) => c.lucroAproximado) && (
            <span title={campanhas.find((c) => c.avisoLucro)?.avisoLucro ?? undefined} style={{ cursor: "help" }}>
              {" · "}<b style={{ color: "var(--warning)" }}>≈</b> = anúncio dividido entre campanhas, receita rateada pelo gasto
            </span>
          )}
        </span>
      </div>

      {doDia && (
        <div className={t.resumo} role="status">
          <span data-tom={doDia.prejuizo ? "ruim" : undefined}><b>{doDia.prejuizo}</b> no prejuízo</span>
          <span data-tom={doDia.baixa ? "atencao" : undefined}><b>{doDia.baixa}</b> com margem abaixo de {num(meta)}%</span>
          <span data-tom={doDia.boa ? "bom" : undefined}><b>{doDia.boa}</b> com margem boa</span>
          {doDia.semconta > 0 && <span><b>{doDia.semconta}</b> sem custo cadastrado</span>}
          <span><b>{doDia.semgasto}</b> sem gasto</span>
        </div>
      )}

      {/* Diz o que falta e quando volta a bater, em vez de deixar a diferença parecer erro de conta. */}
      {defasadas && consolidacao && (
        <div className="panel-sub" role="status" style={{ margin: "0 0 10px", padding: "8px 10px", borderRadius: 8, background: "var(--warning-soft)", color: "var(--text)" }}>
          <b>⏳ O Mercado Livre ainda não liberou as vendas de ontem ({consolidacao.dia.split("-").reverse().join("/")}) na API.</b>{" "}
          Investimento e cliques já batem com o painel ({fmtBRL(consolidacao.custoAnuncios)} gastos ontem);
          a receita atribuída de ontem ainda não chegou, então receita, ROAS e lucro deste período estão menores do que serão.
          Nas campanhas marcadas, o ROAS &quot;consolidado&quot; é o dos dias que o ML já fechou. Para decidir verba,
          use um período que termine anteontem.
        </div>
      )}

      <div className="table-wrapper" style={{ border: "none" }}>
        <table className={`tbl-modern tbl-cards ${t.tabela}`}>
          <thead>
            <tr>
              <th className={t.lCampanha}>Campanha</th>
              {/* Orçamento e meta são o que se ajusta no painel do ML — tê-los aqui permite decidir e agir sem trocar de tela. */}
              <th className={t.lVerba} title="Orçamento diário e ROAS objetivo configurados na campanha.">Verba · meta</th>
              <th className={t.lInvestido}>Investido</th>
              <th className={t.lReceita}>Receita</th>
              <th className={t.lRoas} title="ROAS no modo escolhido. Embaixo, o do painel do Mercado Ads quando difere.">ROAS</th>
              <th className={t.lLucro} title="Lucro após Ads e margem sobre a receita da campanha. Comparar pelo valor absoluto escala a errada: R$ 373 sobre R$ 2.369 é 15,8%; R$ 125 sobre R$ 992 é 12,7%.">Lucro · margem</th>
              <th className={t.cAcao}><span className="sr-only">Performance</span></th>
            </tr>
          </thead>
          <tbody>
            {campanhas.map((c, i) => (
              <Fragment key={c.campaignId}>
              {i === primeiraSemGasto && <tr className={t.divisor}><td colSpan={7} data-cell="full">Não gastaram neste dia</td></tr>}
              <tr className={t.linha} data-tom={umDia ? TOM_DO_GRUPO[grupoDoDia(c, meta)] : c.lucroAposAds != null && c.lucroAposAds < 0 ? "ruim" : undefined} onClick={() => setAberta(c)}>
                <td className={t.campanha}>
                  <span className={`${t.topo} ${t.topoInteiro}`}><span className={`${t.nome} ${t.nomeInteiro}`} title={c.campaignName || c.campaignId}>{rotuloCampanha(c.campaignName)}</span>
                    {aprendizado?.get(c.campaignId) && <SeloAprendendo a={aprendizado.get(c.campaignId)!} />}</span>
                  <span className={t.produto}>
                    {/* Cadastrados = o que o painel do ML mostra HOJE; "gastaram" = quem entrou na conta do período.
                        Diferem quando um anúncio saiu da campanha no meio do período (Pura Folha - Full: 0 hoje, 1 gastou). */}
                    {c.anunciosCadastrados == null || c.anunciosCadastrados === c.anuncios
                      ? plural(c.anuncios, "anúncio", "anúncios")
                      : `${plural(c.anunciosCadastrados, "anúncio", "anúncios")}, ${c.anuncios} com gasto`}
                    {" · "}{plural(c.clicks, "clique", "cliques")}
                    {/* Um anúncio desta campanha roda em outra também: o "≈" do lucro e esta marca dizem o mesmo fato. */}
                    {c.atribuicaoIncerta && <span title={c.avisoLucro ?? undefined} style={{ marginLeft: 6, cursor: "help", color: "var(--warning)" }}>⚠ rateado</span>}
                    {c.receitaParcial && <span title={c.avisoLucro ?? undefined} style={{ marginLeft: 6, cursor: "help", color: "var(--warning)" }}>⏳ receita parcial</span>}
                  </span>
                  {decisoes?.get(c.campaignId) && (
                    <span className={t.robo} data-grupo={decisoes.get(c.campaignId)!.grupo} title="Clique para ver o motivo">{umDia ? "Robô, pelos últimos 5 dias: " : "Robô: "}{decisoes.get(c.campaignId)!.titulo}</span>
                  )}
                  {podeMudar && decisoes?.get(c.campaignId) && <span className={t.aplicar}><BotaoDeAplicar d={decisoes.get(c.campaignId)!} /></span>}
                </td>
                <td data-label="Verba · meta">
                  <div className={t.celula}>
                    <span className={t.valor} style={{ color: c.dailyBudget > 0 ? undefined : "var(--muted)" }}>{c.dailyBudget > 0 ? `${fmtBRL(c.dailyBudget)}/dia` : "—"}</span>
                    <span className={t.sub}>{c.roasTarget > 0 ? `meta ${num(c.roasTarget, 2)}x` : "sem meta"}</span>
                    {podeMudar && <button type="button" className={`btn btn-ghost btn-xs ${t.mudar}`} aria-label={`Mudar ROAS e verba de ${rotuloCampanha(c.campaignName)}`} onClick={(e) => { e.stopPropagation(); abrirNaMao({ id: c.campaignId, nome: rotuloCampanha(c.campaignName), roas: c.roasTarget, verba: c.dailyBudget }); }}>Mudar</button>}
                  </div>
                </td>
                <td data-label="Investido"><div className={t.celula}><span className={t.valor}>{fmtBRL(c.cost)}</span></div></td>
                <td data-label="Receita">
                  <div className={t.celula}>
                    <span className={t.valor}>{fmtBRL(c.receita)}</span>
                    {/* "Vendas atribuídas" do painel: unidades, direta + assistida. */}
                    <span className={t.sub} title={`Receita atribuída total no Mercado Ads: ${fmtBRL(c.receitaAtribuida)} (direta + assistida).`}>
                      {/* No modo direto o valor em cima é só das diretas: a contagem embaixo tem que ser das mesmas. */}
                      {modoAgg === "pub"
                        ? <>{plural(c.unidades, "venda direta", "vendas diretas")}{c.vendasAtribuidas > c.unidades && <span style={{ display: "block" }}>+ {plural(c.vendasAtribuidas - c.unidades, "assistida", "assistidas")}</span>}</>
                        : plural(c.vendasAtribuidas, "venda atribuída", "vendas atribuídas")}
                    </span>
                  </div>
                </td>
                {/* Dois ROAS de propósito: o do modo e o do painel do Mercado Ads (receita atribuída total). Sem o segundo,
                    o daqui parece quebrado ao lado do ML (4,71x aqui × 10,77x lá, mesma campanha). */}
                <td data-label="ROAS">
                  <div className={t.celula}>
                    <span className={t.valor} style={{ color: corDoRoas(c) }}>{c.roas != null ? `${num(c.roas, 2)}x` : "—"}</span>
                    {c.roasMlAds != null && c.roas != null && Math.abs(c.roasMlAds - c.roas) > 0.01 && (
                      <span
                        className={`${t.sub} ${t.ajuda}`}
                        title={`No Mercado Ads esta campanha aparece com ROAS ${num(c.roasMlAds, 2)}x, porque lá a conta usa a receita atribuída TOTAL (${fmtBRL(c.receitaAtribuida)}: clique direto + venda assistida). Aqui a base é ${fmtBRL(c.receita)}. Os dois estão certos e respondem perguntas diferentes.`}
                      >
                        no ML {num(c.roasMlAds, 2)}x
                      </span>
                    )}
                    {c.receitaParcial && c.roasConsolidado != null && (
                      <span className={`${t.sub} ${t.ajuda}`} title="ROAS do Mercado Ads só dos dias que o ML já consolidou — sem o investimento de ontem, que ainda não tem a venda de ontem do lado.">
                        consolidado {num(c.roasConsolidado, 2)}x
                      </span>
                    )}
                    {/* O ROAS que paga a conta: abaixo dele a campanha dá prejuízo com a margem real do produto. */}
                    {c.roasEquilibrio != null && (
                      <span
                        className={`${t.sub} ${t.ajuda}`}
                        style={{ color: c.roas != null && c.roas >= c.roasEquilibrio ? "var(--green)" : "var(--red-text)" }}
                        title={`ROAS mínimo pra não dar prejuízo: 1 ÷ margem antes de ads (${num((c.margemAntesAds ?? 0) * 100, 1)}%, já com custo, imposto, taxa do ML e frete). Na mesma base da coluna ROAS.`}
                      >
                        mín. {num(c.roasEquilibrio, 2)}x
                      </span>
                    )}
                  </div>
                </td>
                {/* Sem número, entra o MOTIVO (traço mudo não diz se falta custo ou venda). Rateado, entra o "≈". */}
                <td data-label="Lucro · margem" title={c.avisoLucro ?? c.motivoSemLucro ?? undefined}>
                  <div className={t.celula}>
                    {c.lucroAposAds != null ? (
                      <span className={`${t.valor} ${c.lucroAposAds >= 0 ? t.positivo : t.negativo}`} style={{ cursor: c.lucroAproximado ? "help" : undefined }}>
                        {c.lucroAproximado && <span style={{ fontWeight: 400 }}>≈ </span>}{fmtBRL(c.lucroAposAds)}
                      </span>
                    ) : <span className={t.motivo}>{c.cost <= 0 && c.receita <= 0 ? "sem gasto e sem venda" : c.motivoSemLucro ?? "—"}</span>}
                    {c.margem != null
                      ? <span className={t.sub} style={{ color: c.margem < 0 ? "var(--red-text)" : corMargem(c.margem) }}>margem {c.lucroAproximado ? "≈ " : ""}{num(c.margem, 1)}%</span>
                      : c.lucroAposAds != null && <span className={t.motivo} title={c.motivoSemMargem ?? undefined}>{c.receita <= 0 ? "gastou e não vendeu" : c.motivoSemMargem ?? "sem margem"}</span>}
                  </div>
                </td>
                <td data-cell="acoes" className={t.acao}>
                  <button
                    type="button" className={t.abrir} title="Ver performance" aria-label={`Ver performance de ${rotuloCampanha(c.campaignName)}`}
                    onClick={(e) => { e.stopPropagation(); setAberta(c); }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 6l6 6-6 6" /></svg>
                  </button>
                </td>
              </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {aberta && (
        <Modal open onClose={() => setAberta(null)} wide>
          <div className="modal-title">{rotuloCampanha(aberta.campaignName)}</div>
          <div className="modal-sub">
            funil desta campanha · {aberta.anuncios} anúncio(s) ·{" "}
            {aberta.acos != null ? `ACOS ${num(aberta.acos, 1)}%` : "ACOS indisponível"}
          </div>
          {motivos?.get(aberta.campaignId) && (
            <div className={t.motivoDoRobo}><Ficha d={{ ...motivos.get(aberta.campaignId)!, nome: "Robô, pelos últimos 5 dias" }} /></div>
          )}
          <AdsFunnel
            impressoes={aberta.prints}
            cliques={aberta.clicks}
            investimento={aberta.cost}
            vendas={aberta.unidades}
            receita={aberta.receita}
            lucroAposAds={aberta.lucroAposAds}
          />
          <div className="modal-btns">
            <button type="button" className="btn btn-ghost" onClick={() => setAberta(null)}>Fechar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
