"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { fmtPct, formatMesBR } from "@/lib/domain/calc";
import {
  anosDoHistorico, eixoRedondo, fraseDaSituacao, maiorValor, mesCurto, montarHistorico, reaisCurto, resumirAno,
  type Hoje, type MesDeMeta, type ResultadoDoMes,
} from "@/lib/domain/historico-de-metas";
import { rotuloDoRecorte } from "@/lib/domain/margem-sem-produtos";
import type { GoalEntry } from "@/lib/domain/types";
import css from "./HistoricoDeMetas.module.css";

/** Reais sem centavos: aqui se compara mês com mês, e o centavo só ocupa lugar. */
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const altura = (v: number, topo: number): CSSProperties => ({ height: `${Math.min(100, Math.max(0, (v / topo) * 100))}%` });
const temResultado = (m: MesDeMeta) => m.resultado != null;

/**
 * Meta vs realizado: um ano por vez, em ordem de calendário. O gráfico responde "bateu ou
 * não" de longe; o quadro do mês escolhido diz quanto faltou em cada meta; a tabela tem
 * todos os números. As regras moram em lib/domain/historico-de-metas.ts.
 */
export default function HistoricoDeMetas({ entradas, resultados, hoje, aoTentarDeNovo }: {
  entradas: readonly GoalEntry[]; resultados: Readonly<Record<string, ResultadoDoMes | null | undefined>>; hoje: Hoje; aoTentarDeNovo: () => void;
}) {
  const todos = useMemo(() => montarHistorico(entradas, resultados, hoje), [entradas, resultados, hoje]);
  const anos = anosDoHistorico(todos), anoAtual = hoje.mes.slice(0, 4);
  const [anoEscolhido, setAno] = useState<string | null>(null), [mesEscolhido, setMes] = useState<string | null>(null);
  // Sem escolha: o ano corrente; se ele não tem meta, o último que tem.
  const ano = anoEscolhido && anos.includes(anoEscolhido) ? anoEscolhido : anos.includes(anoAtual) ? anoAtual : anos.at(-1) ?? anoAtual;
  const meses = todos.filter((m) => m.mes.startsWith(ano));
  if (!meses.length) return null;

  const resumo = resumirAno(meses, hoje.mes), { topo, marcas } = eixoRedondo(maiorValor(meses));
  const foco = meses.find((m) => m.mes === mesEscolhido) ?? meses.findLast(temResultado) ?? meses.find((m) => m.situacao !== "futuro") ?? meses[0];
  const falhou = meses.some((m) => m.situacao === "sem_dado"), niveis = Math.max(...meses.map((m) => m.metas.length));

  return (
    <section className={`panel ${css.caixa}`} aria-labelledby="historico-metas">
      <div className="panel-head">
        <h3 id="historico-metas" className="panel-title" style={{ margin: 0 }}>Histórico: meta vs realizado</h3>
        {anos.length > 1 && (
          <div className={css.anos} role="group" aria-label="Ano">
            {anos.map((a) => <button key={a} type="button" aria-pressed={a === ano} onClick={() => { setAno(a); setMes(null); }}>{a}</button>)}
          </div>
        )}
      </div>

      <Resumo meses={meses} ano={ano} r={resumo} />

      <div className={css.grafico} data-cheio={meses.length > 7 || undefined} role="group" aria-label={`Vendido e metas de cada mês de ${ano}. Os mesmos números estão na tabela abaixo.`}>
        <div className={css.eixo} aria-hidden="true">
          {marcas.map((v) => <span key={v} style={{ bottom: `${(v / topo) * 100}%` }}><i>R$ </i>{reaisCurto(v).slice(3)}</span>)}
        </div>
        <div className={css.grade} aria-hidden="true">{marcas.map((v) => <span key={v} style={{ bottom: `${(v / topo) * 100}%` }} />)}</div>
        <div className={css.colunas}>
          {meses.map((m) => (
            <button
              key={m.mes} type="button" className={css.coluna} data-situacao={m.situacao} aria-pressed={m.mes === foco.mes}
              onClick={() => setMes(m.mes)} onPointerEnter={(e) => { if (e.pointerType === "mouse") setMes(m.mes); }} onFocus={() => setMes(m.mes)}
              aria-label={`${formatMesBR(m.mes)}: ${m.resultado ? `${reais(m.resultado.faturamento)}, ${fmtPct(m.pct ?? 0, 0)} da Meta 1. ` : ""}${fraseDaSituacao(m)}`}
            >
              <span className={css.trilho}>
                {!m.resultado && m.metas[0] && <span className={css.plano} style={altura(m.metas[0], topo)} />}
                {m.projecao != null && m.resultado && m.projecao > m.resultado.faturamento && <span className={css.projecao} style={altura(m.projecao, topo)} />}
                {m.resultado && <span className={css.barra} style={altura(m.resultado.faturamento, topo)} />}
                {m.metas.map((v, i) => <span key={i} className={css.marca} data-nivel={i + 1} style={{ bottom: `${(v / topo) * 100}%` }} />)}
              </span>
              <span className={css.mes}>{mesCurto(m.mes)}</span>
              <span className={css.pct}>{m.pct == null ? "" : fmtPct(m.pct, 0)}</span>
            </button>
          ))}
        </div>
      </div>

      <ul className={css.legenda} aria-label="O que cada cor quer dizer">
        {meses.some(temResultado) && <>
          <li><i className={css.amostra} data-situacao="bateu" />Bateu a meta</li>
          <li><i className={css.amostra} data-situacao="abaixo" />Não bateu</li>
          {meses.some((m) => m.situacao === "andamento") && <li><i className={css.amostra} data-situacao="andamento" />Em andamento</li>}
          {meses.some((m) => m.projecao != null) && <li><i className={css.amostra} data-situacao="projecao" />Se mantiver o ritmo</li>}
        </>}
        {meses.some((m) => m.situacao === "futuro") && <li><i className={css.amostra} data-situacao="futuro" />Ainda não começou</li>}
        <li><i className={css.traco} />{niveis > 1 ? `Traços: Meta 1 a Meta ${niveis}` : "Traço: a meta"}</li>
      </ul>

      <Detalhe m={foco} hoje={hoje} />

      {falhou && (
        <p className={css.falha} role="alert">
          Não consegui carregar todos os meses. <button type="button" className="btn btn-ghost btn-xs" onClick={aoTentarDeNovo}>Tentar de novo</button>
        </p>
      )}

      <Tabela meses={meses} foco={foco.mes} />
    </section>
  );
}

function Resumo({ meses, ano, r }: { meses: readonly MesDeMeta[]; ano: string; r: ReturnType<typeof resumirAno> }) {
  const maior = meses.reduce((a, m) => ((m.metas[0] ?? 0) > (a.metas[0] ?? 0) ? m : a));
  const quadros: [string, string, string][] = r.planejado > 0 ? [
    ["Meses que bateram a meta", r.fechados ? `${r.bateram} de ${r.fechados}` : "—", r.fechados ? "meses já fechados" : "nenhum mês fechou ainda"],
    ["Vendido no ano", reais(r.realizado), `${fmtPct((r.realizado / r.planejado) * 100, 0)} da Meta 1 desses meses (${reais(r.planejado)})`],
    ...(r.melhor ? [["Melhor mês", formatMesBR(r.melhor.mes).split(" ")[0], `${fmtPct(r.melhor.pct, 0)} da Meta 1`] as [string, string, string]] : []),
    ...(r.margemMedida ? [["Margem líquida na meta", `${r.margemNaMeta} de ${r.margemMedida}`, "meses já fechados"] as [string, string, string]] : []),
  ] : [
    [`Plano de ${ano}`, reais(r.planoDoAno), "somando a Meta 1 de cada mês"],
    ...(r.planoMaximo > r.planoDoAno ? [["Meta mais alta", reais(r.planoMaximo), "somando a maior meta de cada mês"] as [string, string, string]] : []),
    ["Maior mês do plano", formatMesBR(maior.mes).split(" ")[0], `Meta 1 de ${reais(maior.metas[0] ?? 0)}`],
  ];
  return (
    <dl className={css.resumo}>
      {quadros.map(([rotulo, valor, base]) => <div key={rotulo}><dt>{rotulo}</dt><dd><b>{valor}</b><span>{base}</span></dd></div>)}
    </dl>
  );
}

/** O mês escolhido, meta por meta: bateu com folga de quanto, ou faltou quanto. */
function Detalhe({ m, hoje }: { m: MesDeMeta; hoje: Hoje }) {
  const vendido = m.resultado?.faturamento ?? null, faltam = m.mes === hoje.mes ? hoje.diasNoMes - hoje.dia + 1 : 0;
  return (
    <div className={css.detalhe} aria-live="polite">
      <div className={css.detTitulo}>
        <b>{formatMesBR(m.mes)}</b>
        <Selo m={m} />
        <span>{vendido != null ? <>vendeu <strong>{reais(vendido)}</strong></> : m.situacao === "futuro" ? "o plano deste mês" : ""}{faltam > 0 && ` · ${faltam === 1 ? "último dia" : `${faltam} dias contando hoje`}`}{m.projecao != null && ` · nesse ritmo fecha em ${reais(m.projecao)}`}</span>
      </div>
      <ul className={css.degraus}>
        {m.metas.map((v, i) => {
          const bateu = vendido != null && vendido >= v;
          return (
            <li key={i} data-bateu={bateu || undefined}>
              <span>Meta {i + 1}</span><b>{reais(v)}</b>
              {vendido != null && <em>{bateu ? `✓ passou ${reais(vendido - v)}` : `${faltam > 0 ? "faltam" : "faltaram"} ${reais(v - vendido)}`}</em>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const ICONE = { bateu: "✓", abaixo: "✕", andamento: "●", futuro: "○", carregando: "…", sem_dado: "!" } as const;
const Selo = ({ m }: { m: MesDeMeta }) => <span className={css.selo} data-situacao={m.situacao}><i aria-hidden="true">{ICONE[m.situacao]}</i>{fraseDaSituacao(m)}</span>;

function Tabela({ meses, foco }: { meses: readonly MesDeMeta[]; foco: string }) {
  // Ano que ainda não começou: vendido e diferença seriam doze traços. Mostra o plano, meta por meta.
  if (!meses.some(temResultado)) {
    const niveis = Array.from({ length: Math.max(...meses.map((m) => m.metas.length)) }, (_, i) => i);
    return (
      <table className={css.tabela}>
        <caption className="sr-only">As metas de cada mês do ano</caption>
        <thead><tr><th scope="col">Mês</th>{niveis.map((i) => <th key={i} scope="col">Meta {i + 1}</th>)}<th scope="col">Situação</th></tr></thead>
        <tbody>
          {meses.map((m) => (
            <tr key={m.mes} data-foco={m.mes === foco || undefined}>
              <th scope="row">{formatMesBR(m.mes)}</th>
              {niveis.map((i) => <td key={i} data-rotulo={`Meta ${i + 1}`}>{m.metas[i] ? reais(m.metas[i]) : "—"}</td>)}
              <td><Selo m={m} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const comLucro = meses.some((m) => m.resultado?.lucro != null), recorte = meses.map((m) => rotuloDoRecorte(m.mes)).filter(Boolean);
  return (
    <>
      <table className={css.tabela}>
        <caption className="sr-only">Cada mês do ano, com vendido, meta, diferença, lucro, margem e situação</caption>
        <thead><tr><th scope="col">Mês</th><th scope="col">Vendido</th><th scope="col">Meta 1</th><th scope="col">Diferença</th>{comLucro && <th scope="col">Lucro líquido</th>}{comLucro && <th scope="col">Margem líquida</th>}<th scope="col">Situação</th></tr></thead>
        <tbody>
          {meses.map((m) => (
            <tr key={m.mes} data-foco={m.mes === foco || undefined}>
              <th scope="row">{formatMesBR(m.mes)}</th>
              <td data-rotulo="Vendido" data-vazio={!m.resultado || undefined}>{m.resultado ? reais(m.resultado.faturamento) : "—"}</td>
              <td data-rotulo="Meta 1">{reais(m.metas[0] ?? 0)}</td>
              <td data-rotulo="Diferença" data-vazio={m.diferenca == null || undefined}>{m.diferenca == null ? "—" : `${m.diferenca >= 0 ? "+" : "−"}${reais(Math.abs(m.diferenca))}`}</td>
              {comLucro && <td data-rotulo="Lucro líquido" data-vazio={m.resultado?.lucro == null || undefined}>{m.resultado?.lucro == null ? "—" : reais(m.resultado.lucro)}</td>}
              {comLucro && (
                <td data-rotulo="Margem líquida">
                  {m.resultado?.margem == null ? `meta ${fmtPct(m.metaMargem, 0)}` : (
                    <span className={css.margem} data-ok={m.margemNaMeta || undefined}>
                      <i aria-hidden="true">{m.margemNaMeta ? "▲" : "▼"}</i>{fmtPct(m.resultado.margem, 1)}<small>meta {fmtPct(m.metaMargem, 0)}</small>
                    </span>
                  )}
                </td>
              )}
              <td data-rotulo="Situação"><Selo m={m} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {comLucro && recorte.length > 0 && <p className={css.nota}>A margem não conta os produtos em queima de preço: {[...new Set(meses.filter((m) => rotuloDoRecorte(m.mes)).map((m) => `${rotuloDoRecorte(m.mes)} (${mesCurto(m.mes)})`))].join(", ")}.</p>}
    </>
  );
}
