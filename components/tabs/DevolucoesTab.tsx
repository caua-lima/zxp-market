"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authedFetch } from "@/lib/api/authed-fetch";
import DateRangePicker from "@/components/dashboard/DateRangePicker";
import TelaHeader from "@/components/TelaHeader";
import { fmtBRL, fmtPct } from "@/lib/domain/calc";
import { produtoPerdido, ROTULO_DA_CATEGORIA, type Categoria, type Dinheiro, type Resultado, type Resumo } from "@/lib/domain/devolucoes-custos";

/**
 * DEVOLUÇÕES (pedido do dono, 29/11/2026): cancelamento, devolução e o resto,
 * cada um com o que custou de verdade (Mercado Pago + frete de volta). A mesma
 * conta alimenta a linha de devoluções do DRE. Separação de pacote não entra.
 */
type Caso = Resultado & {
  orderId: string; data: string; canal: "full" | "agencias"; produto: string; unidades: number; categoria: Categoria; motivo: string;
  dinheiro: Dinheiro; freteDeVolta: number; cmv: number; avariado: boolean; claimAberta: boolean;
};
type Relatorio = { casos: Caso[]; resumo: Resumo; base: { pedidos: number; entregues: number; separacoes: number }; sync: { em: number; pendentes: number; avisos: string[] } | null };

const hojeBR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const mesAtual = () => { const h = hojeBR(); const fim = new Date(Date.UTC(Number(h.slice(0, 4)), Number(h.slice(5, 7)), 0)).toISOString().slice(0, 10); return { from: h.slice(0, 8) + "01", to: fim }; };
const dataBR = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const CORES: Partial<Record<Categoria, string>> = { devolucao: "chip chip-yellow", reembolso_sem_devolucao: "chip chip-yellow", reembolso_parcial: "chip chip-yellow", coberta_ml: "chip chip-green", cancelamento: "chip", nao_entregue: "chip chip-accent", em_aberto: "chip chip-accent" };

/** A conta do caso coberto, em frase: o que o ML pagou, o que ficou e o que sobrou depois do produto. */
function explicarCobertura(c: Caso): string {
  const ficou = c.dinheiro.vendido - c.dinheiro.reembolsadoDeVoce - c.dinheiro.encargosRetidos - c.freteDeVolta, sobra = ficou - c.cmv;
  const fim = produtoPerdido(c.categoria, c.avariado)
    ? `O produto não voltou e custou ${fmtBRL(c.cmv)}: ${sobra >= 0 ? `sobraram ${fmtBRL(sobra)}, como numa venda normal.` : `faltaram ${fmtBRL(-sobra)}.`}`
    : "E o produto voltou pra você.";
  return `O ML pagou ${fmtBRL(c.dinheiro.cobertoPeloML)} ao comprador e a venda ficou com você: ${fmtBRL(ficou)} depois das tarifas. ${fim}`;
}

export default function DevolucoesTab() {
  const [range, setRange] = useState(mesAtual);
  const [resp, setResp] = useState<{ chave: string; r: Relatorio } | null>(null);
  const [atualizando, setAtualizando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Categoria | "todos">("todos");
  const [canal, setCanal] = useState<"todos" | "full" | "agencias">("todos");
  const naTela = useRef("");
  const jaSincronizou = useRef(new Set<string>());
  const chave = `${range.from}_${range.to}`;
  const rel = resp && resp.chave === chave ? resp.r : null;

  const carregar = useCallback(async (from: string, to: string) => {
    const r = await authedFetch(`/api/devolucoes?from=${from}&to=${to}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`não consegui ler o relatório (${r.status})`);
    const j = (await r.json()) as Relatorio;
    // A de um período já trocado não cobre a do período na tela (ela ficaria "carregando" para sempre).
    if (naTela.current === `${from}_${to}`) setResp({ chave: `${from}_${to}`, r: j });
    return j;
  }, []);

  /** Busca no ML em lotes, até não sobrar pendente (cada chamada cabe no tempo do servidor). */
  const sincronizar = useCallback(async (from: string, to: string) => {
    setErro(null);
    try {
      let anterior = Infinity;
      for (let volta = 1; volta <= 30; volta++) {
        setAtualizando(volta === 1 ? "Buscando no Mercado Livre…" : `Lendo o dinheiro de cada caso… (lote ${volta})`);
        const r = await authedFetch("/api/devolucoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "sincronizar", from, to }) });
        const j = (await r.json().catch(() => null)) as { pendentes?: number; avisos?: string[]; details?: string } | null;
        if (!r.ok) throw new Error(j?.details || `o servidor respondeu ${r.status}`);
        await carregar(from, to);
        if (j?.avisos?.length) setErro(j.avisos.slice(0, 3).join(" · "));
        const pend = j?.pendentes ?? 0;
        if (!pend || pend >= anterior) break;
        anterior = pend;
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setAtualizando(null);
    }
  }, [carregar]);

  useEffect(() => {
    naTela.current = `${range.from}_${range.to}`;
    void (async () => {
      try {
        const j = await carregar(range.from, range.to);
        // Sem leitura recente (ou com pendência), busca sozinho uma vez por período.
        const velho = !j.sync || Date.now() - j.sync.em > 6 * 3600000 || j.sync.pendentes > 0;
        if (velho && !jaSincronizou.current.has(`${range.from}_${range.to}`)) {
          jaSincronizou.current.add(`${range.from}_${range.to}`);
          await sincronizar(range.from, range.to);
        }
      } catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
    })();
  }, [range, carregar, sincronizar]);

  async function marcarAvariado(c: Caso) {
    const r = await authedFetch("/api/devolucoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "avariado", orderId: c.orderId, avariado: !c.avariado }) });
    if (r.ok) await carregar(range.from, range.to); else setErro("Não consegui salvar.");
  }

  const casos = (rel?.casos ?? []).filter((c) => (filtro === "todos" || c.categoria === filtro) && (canal === "todos" || c.canal === canal));
  const s = rel?.resumo;

  function exportar() {
    if (!rel) return;
    const n = (v: number) => v.toFixed(2).replace(".", ",");
    const linhas = [["Data", "Pedido", "Canal", "Tipo", "Produto", "Un", "Motivo", "Vendido", "Reembolsado de você", "Coberto pelo ML", "Tarifas/fretes retidos", "Frete de volta", "Custo frete/tarifa", "Custo do produto", "Custo do reembolso", "Custo total", "Efeito no DRE"],
      ...casos.map((c) => [c.data, c.orderId, c.canal === "full" ? "Full" : "Agências", ROTULO_DA_CATEGORIA[c.categoria], c.produto.replace(/;/g, ","), String(c.unidades), c.motivo, n(c.dinheiro.vendido), n(c.dinheiro.reembolsadoDeVoce), n(c.dinheiro.cobertoPeloML), n(c.dinheiro.encargosRetidos), n(c.freteDeVolta), n(c.custoDeFreteETarifa), n(c.custoDoProduto), n(c.custoDoReembolso), n(c.custo), n(c.ajusteNoDre)])];
    const url = URL.createObjectURL(new Blob(["﻿" + linhas.map((l) => l.join(";")).join("\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `devolucoes-${chave}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }

  return (
    <div className="dash">
      <TelaHeader
        titulo="Devoluções"
        subtitulo={rel ? `${rel.base.pedidos} pedido(s) no período · ${rel.base.entregues} entregue(s)${rel.base.separacoes ? ` · ${rel.base.separacoes} pedido(s) de separação de pacote, fora da conta` : ""}` : "Cancelamentos, devoluções e reembolsos, com o custo de cada um"}
        extra={<DateRangePicker from={range.from} to={range.to} onApply={(from, to) => setRange({ from, to })} />}
        acao={{ rotulo: atualizando ? "Atualizando…" : "Atualizar do ML", onClick: () => void sincronizar(range.from, range.to), desabilitada: !!atualizando }}
        secundarias={[{ rotulo: "Exportar CSV", onClick: exportar, desabilitada: !rel }]}
      />

      {atualizando && <div className="note" role="status">{atualizando}</div>}
      {erro && <div className="note note-warn" role="alert">{erro}</div>}
      {rel?.sync?.pendentes ? <div className="note note-warn">Ainda faltam {rel.sync.pendentes} caso(s) pra ler. Os totais abaixo estão incompletos — toque em &quot;Atualizar do ML&quot;.</div> : null}
      {!rel && !erro && <div className="note">Carregando…</div>}

      {rel && s && (
        <>
          <div className="kpi-grid">
            <div className="kpi k-warn"><div className="k-lbl">Taxa de devolução</div><div className="k-val">{s.taxaDeDevolucao == null ? "—" : fmtPct(s.taxaDeDevolucao, 1)}</div><div className="k-sub">{s.devolucoes} devolução(ões) em {rel.base.entregues} entregues</div></div>
            <div className="kpi k-acc"><div className="k-lbl">Taxa de cancelamento</div><div className="k-val">{s.taxaDeCancelamento == null ? "—" : fmtPct(s.taxaDeCancelamento, 1)}</div><div className="k-sub">o produto nem saiu</div></div>
            <div className="kpi k-warn"><div className="k-lbl">Custo no período</div><div className="k-val" style={{ color: s.custoTotal > 0 ? "var(--red)" : "var(--green)" }}>{fmtBRL(s.custoTotal)}</div><div className="k-sub">o que saiu do seu bolso</div></div>
            {s.pagoPeloML.casos > 0 && <div className="kpi k-pos"><div className="k-lbl">O ML pagou por você</div><div className="k-val" style={{ color: "var(--green)" }}>{fmtBRL(s.pagoPeloML.valor)}</div><div className="k-sub">{s.pagoPeloML.casos === 1 ? "1 caso coberto" : `${s.pagoPeloML.casos} casos cobertos`}: a venda ficou com você</div></div>}
            <div className="kpi k-acc"><div className="k-lbl">Efeito no DRE</div><div className="k-val" style={{ color: s.ajusteNoDre < 0 ? "var(--red)" : "var(--green)" }}>{fmtBRL(s.ajusteNoDre)}</div><div className="k-sub">já considera o dinheiro que ficou com você</div></div>
          </div>

          <section className="panel">
            <div className="panel-head"><span className="panel-title">Por tipo</span><span className="panel-sub">Full: {s.full.devolucoes} devolução(ões), custo {fmtBRL(s.full.custo)} · Agências: {s.agencias.devolucoes}, custo {fmtBRL(s.agencias.custo)}</span></div>
            <div className="table-wrap" style={{ overflowX: "auto" }}>
              <table>
                <thead><tr><th>Tipo</th><th style={{ textAlign: "right" }}>Casos</th><th style={{ textAlign: "right" }}>Unidades</th><th style={{ textAlign: "right" }}>Custo</th><th style={{ textAlign: "right" }}>Efeito no DRE</th></tr></thead>
                <tbody>
                  {s.porCategoria.map((l) => (
                    <tr key={l.categoria} onClick={() => setFiltro((f) => (f === l.categoria ? "todos" : l.categoria))} style={{ cursor: "pointer", fontWeight: filtro === l.categoria ? 700 : undefined }}>
                      <td>{ROTULO_DA_CATEGORIA[l.categoria]}</td><td style={{ textAlign: "right" }}>{l.casos}</td><td style={{ textAlign: "right" }}>{l.unidades}</td>
                      <td style={{ textAlign: "right" }}>{fmtBRL(l.custo)}</td><td style={{ textAlign: "right", color: l.ajusteNoDre < 0 ? "var(--red-text)" : undefined }}>{fmtBRL(l.ajusteNoDre)}</td>
                    </tr>
                  ))}
                  {!s.porCategoria.length && <tr><td colSpan={5} style={{ color: "var(--muted)" }}>Nenhum caso no período.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <span className="panel-title">Casos {filtro !== "todos" ? `· ${ROTULO_DA_CATEGORIA[filtro]}` : ""}</span>
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(["todos", "full", "agencias"] as const).map((k) => <button key={k} type="button" className={`seg-btn ${canal === k ? "active" : ""}`} onClick={() => setCanal(k)}>{k === "todos" ? "Todos" : k === "full" ? "Full" : "Agências"}</button>)}
                {filtro !== "todos" && <button type="button" className="btn btn-ghost btn-xs" onClick={() => setFiltro("todos")}>Limpar filtro</button>}
              </span>
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {casos.map((c) => (
                <details key={c.orderId} style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
                  <summary style={{ cursor: "pointer", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                    <span style={{ minWidth: 42, color: "var(--muted)", fontSize: ".8rem" }}>{dataBR(c.data)}</span>
                    <span className={CORES[c.categoria] ?? "chip"}>{ROTULO_DA_CATEGORIA[c.categoria]}</span>
                    {c.canal === "full" && <span className="chip chip-accent">Full</span>}
                    <span style={{ flex: 1, minWidth: 180, fontSize: ".86rem" }}>{c.produto || c.orderId} · {c.unidades} un</span>
                    <b style={{ color: c.custo > 0 ? "var(--red-text)" : "var(--green)" }}>{c.custo > 0 ? `custou ${fmtBRL(c.custo)}` : c.dinheiro.cobertoPeloML > 0 ? "sem custo, o ML pagou" : "0 a 0"}</b>
                  </summary>
                  <div style={{ fontSize: ".8rem", color: "var(--muted)", padding: "8px 0 0 52px", lineHeight: 1.7 }}>
                    Pedido {c.orderId}{c.motivo ? ` · ${c.motivo}` : ""}{c.claimAberta ? " · reclamação ainda aberta" : ""}<br />
                    Venda {fmtBRL(c.dinheiro.vendido)} · reembolsado saindo de você {fmtBRL(c.dinheiro.reembolsadoDeVoce)} · pago pelo ML {fmtBRL(c.dinheiro.cobertoPeloML)}<br />
                    Tarifas e fretes que não voltaram {fmtBRL(c.dinheiro.encargosRetidos)} (frete de ida {fmtBRL(c.dinheiro.freteRetido)}) · frete de volta {fmtBRL(c.freteDeVolta)}<br />
                    {c.dinheiro.cobertoPeloML > 0
                      ? <span style={{ color: "var(--text)" }}>{explicarCobertura(c)}</span>
                      : <>Produto perdido {fmtBRL(c.custoDoProduto)}{c.custoDoReembolso > 0 ? ` · devolvido ao comprador, já sem as tarifas que voltaram ${fmtBRL(c.custoDoReembolso)}` : ""} · efeito no DRE <b>{fmtBRL(c.ajusteNoDre)}</b></>}
                    {(c.categoria === "devolucao" || c.categoria === "nao_entregue") && (
                      <div><label style={{ cursor: "pointer" }}><input type="checkbox" checked={c.avariado} onChange={() => void marcarAvariado(c)} /> O produto voltou avariado (não dá pra revender): conta o custo dele ({fmtBRL(c.cmv)})</label></div>
                    )}
                  </div>
                </details>
              ))}
              {!casos.length && <div style={{ color: "var(--muted)", fontSize: ".86rem" }}>Nada neste filtro.</div>}
            </div>
          </section>

          <div className="note" style={{ fontSize: ".78rem" }}>
            <b>Como ler:</b> cancelamento = o produto nem saiu. Não entregue = saiu e voltou sem chegar ao comprador. Devolução = há envio de volta. Coberta pelo ML = o ML devolveu o dinheiro ao comprador do bolso dele, e a sua venda continua valendo: você recebe o valor menos as tarifas, como em qualquer venda. O produto não volta, mas a venda pagou por ele. Só vira custo se o que ficou não cobrir o produto.
            Separação de pacote não é nenhum desses e não entra. A data é a da venda. O custo do produto de um item que voltou bom não conta.
          </div>
        </>
      )}
    </div>
  );
}
