"use client";

import { useCallback, useEffect, useState } from "react";
import { authedFetch } from "@/lib/api/authed-fetch";
import { aCaminho, type Devolucao } from "@/lib/domain/trava-devolucao";
import { comMaiuscula, conclusaoVisivel, type Conclusao } from "@/lib/domain/devolucao-no-ml";

/**
 * DEVOLUÇÕES A CAMINHO — a trava de devolução na tela (lib/ml/trava-devolucao.ts).
 * O estoque do anúncio só SOBE no "Chegou": o clique do dono ou o ML
 * encerrando a devolução como recebida (lib/domain/devolucao-no-ml.ts), que o
 * app lê sozinho. Fica no topo do Estoque quando há algo a caminho; sem nada, é
 * uma linha dizendo que a trava está ligada (pra dar pra saber que ela está
 * rodando). O que o ML concluiu sozinho fica 7 dias à vista.
 */
type Item = Devolucao & {
  produto: string;
  historico: string[];
  noML?: { situacao: string; em: number };
  conclusao?: Conclusao;
  avariada?: boolean;
};
type Resposta = { devolucoes: Item[]; ultimaRodada: number; anuncios: number; falhas: string[]; erro: string | null; agora?: number };

const hora = (ms: number) => (ms ? new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

const SINAL: Record<Conclusao["tipo"], string> = { chegou: "✓", problema: "⚠", nao_vai_chegar: "✕" };
const COR: Record<Conclusao["tipo"], string> = { chegou: "var(--success)", problema: "var(--warning)", nao_vai_chegar: "var(--muted)" };
function oQueFez(c: Conclusao): string {
  if (c.tipo === "chegou") return `${c.quantidade ?? ""} un de volta no anúncio`.trim();
  if (c.tipo === "problema") return "chegou com problema — não voltou ao anúncio";
  return "não vai voltar";
}

export default function DevolucoesACaminho({ podeEditar, onMudou }: { podeEditar: boolean; onMudou?: () => void }) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [quantidades, setQuantidades] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await authedFetch("/api/estoque/devolucoes", { cache: "no-store" });
      if (!r.ok) { setFalhou(true); return; }
      setDados((await r.json()) as Resposta);
      setFalhou(false);
    } catch { setFalhou(true); }
  }, []);

  // Assíncrono de propósito: o setState acontece depois do await.
  useEffect(() => { void (async () => { await carregar(); })(); }, [carregar]);

  /** `fixa`: a quantidade de uma devolução já concluída ("Chegou mesmo assim"), que não está mais a caminho. */
  async function agir(d: Item, acao: "chegou" | "encerrar", fixa?: number) {
    const falta = fixa ?? aCaminho(d);
    const quantidade = fixa ?? Number(quantidades[d.id] ?? falta);
    if (acao === "chegou" && !confirm(`Chegaram ${quantidade} un de ${d.produto} na sua mão?\n\nElas voltam a ficar à venda no anúncio do Mercado Livre.`)) return;
    if (acao === "encerrar" && !confirm(`${d.produto}: as ${falta} un não vão chegar?\n\nSaem desta lista e NÃO voltam pro anúncio.`)) return;
    setOcupado(d.id);
    setAviso(null);
    try {
      const r = await authedFetch("/api/estoque/devolucoes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id, acao, quantidade }) });
      const j = (await r.json().catch(() => null)) as { ok?: boolean; texto?: string } | null;
      setAviso({ ok: !!j?.ok, texto: j?.texto || "Não consegui concluir. Nada foi mudado." });
      await carregar();
      if (j?.ok) onMudou?.();
    } catch {
      setAviso({ ok: false, texto: "Sem conexão. Nada foi mudado." });
    } finally {
      setOcupado(null);
    }
  }

  if (falhou) return <div className="note note-warn" style={{ marginBottom: 12 }}>Não consegui conferir a trava de devolução agora. <button type="button" className="btn btn-ghost btn-xs" onClick={() => void carregar()}>Tentar de novo</button></div>;
  if (!dados) return null;

  const abertas = dados.devolucoes.filter((d) => aCaminho(d) > 0);
  const agora = dados.agora ?? 0;
  const concluidas = agora ? dados.devolucoes.filter((d) => aCaminho(d) === 0 && conclusaoVisivel(d, agora)) : [];
  const problemas = [...(dados.erro ? [dados.erro] : []), ...(dados.falhas ?? [])];

  const historico = (d: Item) => (
    <details style={{ fontSize: ".74rem", color: "var(--muted)" }}>
      <summary style={{ cursor: "pointer" }}>o que aconteceu</summary>
      {d.historico.map((h) => <div key={h}>{h}</div>)}
    </details>
  );

  const listaDeConcluidas = concluidas.length > 0 && (
    <div style={{ display: "grid", gap: 8, marginTop: abertas.length ? 12 : 8 }}>
      <div style={{ fontSize: ".74rem", fontWeight: 700, color: "var(--muted)" }}>Resolvidas pelo Mercado Livre (últimos 7 dias)</div>
      {concluidas.map((d) => {
        const c = d.conclusao!;
        const naoChegaram = d.unidades - d.chegaram;
        return (
          <div key={d.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ minWidth: 220, flex: 1, fontSize: ".8rem" }}>
              <span aria-hidden style={{ color: COR[c.tipo], fontWeight: 700 }}>{SINAL[c.tipo]} </span>
              <b>{d.produto}</b> · {oQueFez(c)} · {hora(c.em)}
              <div style={{ fontSize: ".74rem", color: "var(--muted)" }}>{comMaiuscula(c.texto)}.</div>
              {historico(d)}
            </div>
            {podeEditar && naoChegaram > 0 && (
              <button type="button" className="btn btn-ghost btn-xs" disabled={!!ocupado} onClick={() => void agir(d, "chegou", naoChegaram)}>
                {ocupado === d.id ? "…" : "Chegou mesmo assim"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div style={{ marginBottom: 12 }}>
      {problemas.map((p) => <div key={p} className="note note-danger" role="alert" style={{ marginBottom: 8 }}><b>Trava de devolução:</b> {p}</div>)}
      {aviso && <div className={`note ${aviso.ok ? "" : "note-danger"}`} role="status" style={{ marginBottom: 8 }}>{aviso.ok ? "✓ " : ""}{aviso.texto}</div>}
      {abertas.length === 0 ? (
        <>
          <div style={{ fontSize: ".78rem", color: "var(--muted)" }}>
            Trava de devolução ligada · {dados.anuncios} anúncio(s) de agência vigiados · última conferida {hora(dados.ultimaRodada)} · nada a caminho
          </div>
          {listaDeConcluidas}
        </>
      ) : (
        <section className="panel" style={{ borderLeft: "3px solid var(--warning)" }}>
          <div className="panel-head">
            <span className="panel-title">Devoluções a caminho</span>
            <span className="panel-sub">{abertas.reduce((s, d) => s + aCaminho(d), 0)} un fora de venda até chegar · última conferida {hora(dados.ultimaRodada)}</span>
          </div>
          <div style={{ display: "grid", gap: 12 }}>
            {abertas.map((d) => {
              const falta = aCaminho(d);
              return (
                <div key={d.id} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ minWidth: 220, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: ".9rem" }}>{d.produto} · {falta} un a caminho</div>
                    <div style={{ fontSize: ".76rem", color: "var(--muted)" }}>
                      Pedido {d.orderId}{d.tirado > 0 ? ` · a trava tirou ${d.tirado} un que o ML repôs` : ""}{d.chegaram > 0 ? ` · já chegaram ${d.chegaram}` : ""}
                    </div>
                    {d.noML?.situacao && (
                      <div style={{ fontSize: ".78rem", color: "var(--text)" }}>No Mercado Livre: {d.noML.situacao}</div>
                    )}
                    {historico(d)}
                  </div>
                  {podeEditar && (
                    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                      <label style={{ fontSize: ".78rem" }}>
                        Quantas chegaram
                        <input type="number" min={1} max={falta} step={1} value={quantidades[d.id] ?? String(falta)}
                          onChange={(e) => setQuantidades((q) => ({ ...q, [d.id]: e.target.value }))}
                          style={{ width: 70, marginLeft: 6, background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 8, padding: "6px 8px", color: "var(--text)" }} />
                      </label>
                      <button type="button" className="btn btn-primary btn-sm" disabled={!!ocupado} onClick={() => void agir(d, "chegou")}>{ocupado === d.id ? "…" : "Chegou"}</button>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={!!ocupado} onClick={() => void agir(d, "encerrar")}>Não vai chegar</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {listaDeConcluidas}
          <div className="note" style={{ marginTop: 10, fontSize: ".78rem" }}>
            Quando o Mercado Livre encerra a devolução como recebida (você conferiu ou o prazo acabou) ou marca o pacote não entregue como devolvido, o app dá o &quot;Chegou&quot; sozinho e te avisa. Se chegar antes, use o &quot;Chegou&quot;. Enquanto houver unidade a caminho de um produto, <b>não aumente o estoque dele direto no Mercado Livre</b>: a trava entende o aumento como devolução e tira.
          </div>
        </section>
      )}
    </div>
  );
}
