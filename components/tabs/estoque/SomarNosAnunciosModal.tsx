"use client";

import { useMemo, useState } from "react";
import Modal from "@/components/Modal";
import { authedFetch } from "@/lib/api/authed-fetch";
import { useAccess } from "@/components/tabs/AccessGuard";
import { estoquesDeAgencia } from "@/lib/domain/soma-no-anuncio";
import type { Product } from "@/lib/domain/types";
import { anunciosDe, type EstoqueML } from "@/components/tabs/estoque/estoque-compartilhado";

/**
 * Põe à venda a compra que chegou: soma no estoque dos anúncios de agência,
 * pela API oficial do Mercado Livre.
 *
 * Primeiro CONFERE (nada é gravado): mostra o que cada anúncio tem agora e como
 * fica. A gravação soma em cima da leitura feita na hora, relê e confere — ver
 * /api/ml/estoque-anuncio. Depois de uma entrada em massa abre já preenchido,
 * menos no produto com mais de um estoque de anúncio: a divisão é de quem vende.
 */

type Resposta = { mlb: string; titulo: string; antes: number | null; depois: number | null; acao: "alterar" | "ja-esta" | "recusado"; motivo?: string; resultado?: "ok" | "erro"; erro?: string };

const inteiro = (s: string): number | null => (/^\d{1,5}$/.test(s.trim()) && Number(s) > 0 ? Number(s) : null);

export default function SomarNosAnunciosModal({ produtos, estoqueML, chegou, onClose, onMudou }: {
  produtos: Product[];
  estoqueML: EstoqueML;
  /** Unidades da entrada recém-lançada, por produto. */
  chegou?: Record<string, number>;
  onClose: () => void;
  onMudou: () => void;
}) {
  const { isOwner } = useAccess();
  const linhas = useMemo(() => {
    const vistos = new Set<string>();
    return produtos
      .filter((p) => p.ativo !== false && (!chegou || chegou[p.id]))
      .flatMap((p) => {
        const estoques = estoquesDeAgencia(anunciosDe(p, estoqueML).filter((a) => a.item).map(({ mlb, item }) => ({ mlb, available: item!.available, logistic: item!.logistic, poolProprio: item!.poolProprio })));
        return estoques.map((e) => ({ ...e, produtoId: p.id, nome: p.name || p.id, divide: estoques.length > 1 }));
      })
      .filter((l) => (vistos.has(l.mlb) ? false : (vistos.add(l.mlb), true)));
  }, [produtos, estoqueML, chegou]);

  const [somas, setSomas] = useState<Record<string, string>>(() => Object.fromEntries(
    linhas.filter((l) => !l.divide && chegou?.[l.produtoId]).map((l) => [l.mlb, String(chegou![l.produtoId])]),
  ));
  const [fase, setFase] = useState<"editando" | "conferindo" | "conferido" | "gravando" | "gravado">("editando");
  const [respostas, setRespostas] = useState<Map<string, Resposta>>(new Map());
  const [erro, setErro] = useState<string | null>(null);

  const ocupado = fase === "conferindo" || fase === "gravando";
  const preenchidas = linhas.filter((l) => (somas[l.mlb] ?? "").trim() !== "");
  const invalidas = preenchidas.filter((l) => inteiro(somas[l.mlb]) == null);
  const itens = preenchidas.filter((l) => inteiro(somas[l.mlb]) != null).map((l) => ({ mlb: l.mlb, somar: inteiro(somas[l.mlb])! }));
  const aGravar = itens.filter((i) => respostas.get(i.mlb)?.acao === "alterar");
  const unidades = aGravar.reduce((s, i) => s + i.somar, 0);

  async function chamar(modo: "simular" | "aplicar") {
    const lista = modo === "aplicar" ? aGravar : itens;
    if (modo === "aplicar" && !confirm(`Somar ${unidades} unidade(s) em ${lista.length} anúncio(s) no Mercado Livre?`)) return;
    setErro(null);
    setFase(modo === "aplicar" ? "gravando" : "conferindo");
    try {
      const r = await authedFetch("/api/ml/estoque-anuncio", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modo, itens: lista, motivo: "compra que chegou" }),
      });
      const j = (await r.json().catch(() => null)) as { anuncios?: Resposta[]; details?: string; error?: string } | null;
      if (!r.ok || !j?.anuncios) { setErro(j?.details || j?.error || `O servidor recusou (HTTP ${r.status}).`); setFase("editando"); return; }
      setRespostas(new Map(j.anuncios.map((a) => [a.mlb, a])));
      setFase(modo === "aplicar" ? "gravado" : "conferido");
      if (modo === "aplicar") onMudou();
    } catch {
      // Sem resposta não se sabe o que entrou: repetir somaria de novo.
      setErro(modo === "aplicar" ? "Sem conexão. Parte pode ter entrado: feche, atualize o Estoque e confira os números antes de repetir." : "Sem conexão com o servidor.");
      setRespostas(new Map());
      setFase(modo === "aplicar" ? "gravado" : "editando");
    }
  }

  const falhas = [...respostas.values()].filter((a) => a.resultado === "erro").length;
  const feitos = [...respostas.values()].filter((a) => a.resultado === "ok").length;

  return (
    <Modal open wide onClose={ocupado ? () => {} : onClose} titulo="Somar compra nos anúncios">
      <div className="modal-title">Somar compra nos anúncios</div>
      <div className="modal-sub">põe à venda nas agências o que chegou, em cima do que o anúncio tem agora</div>

      {linhas.length === 0 ? (
        <div style={{ padding: "16px 0", color: "var(--muted)" }}>Nenhum anúncio de agência encontrado{chegou ? " nos produtos desta entrada" : ""}.</div>
      ) : (
        <ul style={{ listStyle: "none", margin: "8px 0", padding: 0, maxHeight: "52vh", overflowY: "auto" }}>
          {linhas.map((l) => {
            const a = respostas.get(l.mlb);
            const valor = somas[l.mlb] ?? "";
            const status = !a ? null
              : a.resultado === "ok" ? { cor: "var(--green)", txt: `✓ ${a.antes} → ${a.depois} un, conferido no ML` }
              : a.resultado === "erro" ? { cor: "var(--red-text)", txt: `✗ ${a.erro ?? "falhou"}` }
              : a.acao === "alterar" ? { cor: "var(--text)", txt: `${a.antes} → ${a.depois} un` }
              : { cor: "var(--warning)", txt: a.motivo ?? "nada a mudar" };
            return (
              <li key={l.mlb} style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", padding: "10px 0", borderTop: "1px solid var(--border)" }}>
                <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  <div style={{ fontWeight: 700 }}>{l.nome}</div>
                  <div style={{ fontSize: ".8rem", color: "var(--muted)" }}>
                    {l.mlb}{l.juntos.length > 0 && ` e ${l.juntos.join(", ")} (mesmo estoque)`} · {l.disponivel} un na última leitura
                  </div>
                  {l.divide && chegou?.[l.produtoId] != null && !a && (
                    <div style={{ fontSize: ".8rem", color: "var(--warning)" }}>Chegaram {chegou[l.produtoId]} un e o produto tem mais de um estoque de anúncio: divida entre eles.</div>
                  )}
                  {status && <div role="status" style={{ fontSize: ".84rem", fontWeight: 700, color: status.cor }}>{status.txt}</div>}
                </div>
                <input
                  inputMode="numeric" value={valor} placeholder="0" aria-label={`Somar em ${l.nome}, ${l.mlb}`}
                  aria-invalid={valor.trim() !== "" && inteiro(valor) == null ? true : undefined}
                  disabled={ocupado || fase === "gravado"}
                  // Mudou o número, a conferência anterior deixa de valer.
                  onChange={(e) => { setSomas((s) => ({ ...s, [l.mlb]: e.target.value })); setRespostas(new Map()); setFase("editando"); }}
                  style={{ width: 84, flex: "none", textAlign: "right" }}
                />
              </li>
            );
          })}
        </ul>
      )}

      {invalidas.length > 0 && <div className="note note-danger" role="alert" style={{ marginBottom: 8 }}>Use só números inteiros: {invalidas.map((l) => l.nome).join(", ")}.</div>}
      {erro && <div className="note note-danger" role="alert" style={{ marginBottom: 8 }}>{erro}</div>}
      {fase === "gravado" && respostas.size > 0 && (
        <div className={falhas ? "note note-danger" : "note note-accent"} role="status" style={{ marginBottom: 8 }}>
          {feitos} anúncio(s) atualizado(s) e conferido(s){falhas ? ` · ${falhas} com problema, veja acima antes de repetir` : ""}.
        </div>
      )}
      {fase === "conferido" && !isOwner && (
        <div className="note note-accent" style={{ marginBottom: 8 }}>Só o dono da conta grava no Mercado Livre. Peça pra ele abrir esta tela.</div>
      )}

      <div className="modal-btns">
        {(fase === "editando" || fase === "conferindo") && (
          <button type="button" className="btn btn-primary" onClick={() => void chamar("simular")} disabled={ocupado || !itens.length || invalidas.length > 0}>
            {fase === "conferindo" ? "Lendo os anúncios…" : "Conferir no Mercado Livre"}
          </button>
        )}
        {(fase === "conferido" || fase === "gravando") && (
          <button type="button" className="btn btn-primary" onClick={() => void chamar("aplicar")} disabled={ocupado || !aGravar.length || !isOwner}>
            {fase === "gravando" ? "Gravando…" : `Somar ${unidades} un em ${aGravar.length} anúncio(s)`}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={ocupado}>{fase === "gravado" ? "Fechar" : "Agora não"}</button>
      </div>
    </Modal>
  );
}
