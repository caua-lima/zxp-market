"use client";

import { useMemo, useState } from "react";
import type { AdsAlteracao, AdsAlteracaoTipo, Product } from "@/lib/domain/types";
import { ADS_ALTERACAO_TIPO_LABEL } from "@/lib/domain/types";
import { deleteAdsAlteracao } from "@/lib/firebase/data";
import { useAccess } from "@/components/tabs/AccessGuard";
import { ADS_ALTERACAO_TIPOS, formatarResumoAlteracao } from "@/lib/domain/ads-changelog";

type Campanha = { id: string; name: string; status: string };

function fmtQuando(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * O que mudou em cada campanha (orçamento, ROAS alvo, status…). Só leitura: tudo vem
 * do Mercado Livre sozinho, por lib/ml/ads-alteracoes-auto.ts.
 *
 * O formulário "Registrar alteração" saiu em 27/12/2026, a pedido do dono: com o registro
 * automático, ele só dava dois jeitos de anotar a mesma mudança. O que a equipe anotou à
 * mão antes continua na lista.
 */
export default function AdsChangelogPanel({
  campanhas, products, entries, initialCampaignId,
}: {
  campanhas: Campanha[]; products: Product[];
  /** Assinado uma vez em AdsTab.tsx (não aqui) — evita 2 listeners simultâneos na mesma coleção. */
  entries: AdsAlteracao[];
  /** Já filtra pela campanha ao vir do painel de um anúncio ("Ver alterações"). */
  initialCampaignId?: string;
}) {
  const { canEditTab } = useAccess();
  const canEdit = canEditTab("ads");

  const [filtroProduto, setFiltroProduto] = useState("");
  const [filtroCampanha, setFiltroCampanha] = useState(initialCampaignId ?? "");
  const [filtroTipo, setFiltroTipo] = useState<AdsAlteracaoTipo | "">("");
  const [filtroResponsavel, setFiltroResponsavel] = useState("");
  const [filtroDesde, setFiltroDesde] = useState("");
  const [filtroAte, setFiltroAte] = useState("");

  const produtosOrdenados = useMemo(() => [...products].sort((a, b) => a.name.localeCompare(b.name)), [products]);
  const campanhasOrdenadas = useMemo(() => [...campanhas].sort((a, b) => a.name.localeCompare(b.name)), [campanhas]);

  const filtradas = entries.filter((e) => {
    if (filtroProduto && e.productId !== filtroProduto) return false;
    if (filtroCampanha && e.campaignId !== filtroCampanha) return false;
    if (filtroTipo && e.tipo !== filtroTipo) return false;
    if (filtroResponsavel && !(e.createdByName || e.createdBy).toLowerCase().includes(filtroResponsavel.toLowerCase())) return false;
    const dia = new Date(e.createdAt).toISOString().slice(0, 10);
    if (filtroDesde && dia < filtroDesde) return false;
    if (filtroAte && dia > filtroAte) return false;
    return true;
  });

  const filtrosAtivos = !!(filtroProduto || filtroCampanha || filtroTipo || filtroResponsavel || filtroDesde || filtroAte);

  return (
    <div className="dash" style={{ gap: 16 }}>
      <div className="panel">
        <div className="panel-head" style={{ marginBottom: 6 }}>
          <span className="panel-title">Alterações da campanha</span>
          <span className="panel-sub">vêm sozinhas do Mercado Livre · {filtradas.length} {filtradas.length === 1 ? "alteração" : "alterações"}</span>
        </div>

        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
          <div className="config-field">
            <label htmlFor="adschg-6">Produto</label>
            <select id="adschg-6" value={filtroProduto} onChange={(e) => setFiltroProduto(e.target.value)}>
              <option value="">Todos</option>
              {produtosOrdenados.map((p) => (<option key={p.id} value={p.id}>{p.name || "Sem nome"}</option>))}
            </select>
          </div>
          <div className="config-field">
            <label htmlFor="adschg-7">Campanha</label>
            <select id="adschg-7" value={filtroCampanha} onChange={(e) => setFiltroCampanha(e.target.value)}>
              <option value="">Todas</option>
              {campanhasOrdenadas.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </div>
          <div className="config-field">
            <label htmlFor="adschg-8">Tipo</label>
            <select id="adschg-8" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value as AdsAlteracaoTipo | "")}>
              <option value="">Todos</option>
              {ADS_ALTERACAO_TIPOS.map((t) => (<option key={t} value={t}>{ADS_ALTERACAO_TIPO_LABEL[t]}</option>))}
            </select>
          </div>
          <div className="config-field">
            <label htmlFor="adschg-9">Responsável</label>
            <input id="adschg-9" type="text" placeholder="nome ou e-mail" value={filtroResponsavel} onChange={(e) => setFiltroResponsavel(e.target.value)} />
          </div>
          <div className="config-field">
            <label htmlFor="adschg-10">De</label>
            <input id="adschg-10" type="date" value={filtroDesde} onChange={(e) => setFiltroDesde(e.target.value)} />
          </div>
          <div className="config-field">
            <label htmlFor="adschg-11">Até</label>
            <input id="adschg-11" type="date" value={filtroAte} onChange={(e) => setFiltroAte(e.target.value)} />
          </div>
        </div>
        {filtrosAtivos && (
          <button
            type="button" className="btn btn-ghost btn-xs" style={{ marginTop: 6 }}
            onClick={() => { setFiltroProduto(""); setFiltroCampanha(""); setFiltroTipo(""); setFiltroResponsavel(""); setFiltroDesde(""); setFiltroAte(""); }}
          >
            Limpar filtros
          </button>
        )}

        {filtradas.length === 0 ? (
          <div style={{ color: "var(--muted)", fontSize: ".84rem", padding: "16px 0" }}>
            {filtrosAtivos ? "Nenhuma alteração bate com esse filtro." : "Nenhuma alteração ainda. Quando algo mudar na campanha, aparece aqui sozinho."}
          </div>
        ) : (
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
            {filtradas.map((e) => (
              <div key={e.id} style={{
                background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10,
                padding: "10px 14px", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap",
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, fontSize: ".86rem" }}>{e.productName}</span>
                    <span style={{ fontSize: ".75rem", color: "var(--muted)", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 6, padding: "1px 7px" }}>
                      {e.campaignName}
                    </span>
                    {e.tipo && (
                      <span style={{ fontSize: ".75rem", fontWeight: 700, color: "var(--brand)", background: "var(--brand-soft)", borderRadius: 6, padding: "1px 7px" }}>
                        {ADS_ALTERACAO_TIPO_LABEL[e.tipo]}
                      </span>
                    )}
                    {e.origem === "automatico" && (
                      <span title="O Dash viu esta mudança na campanha do Mercado Livre e registrou sozinho." style={{ fontSize: ".72rem", fontWeight: 700, color: "var(--aprendendo)", background: "var(--aprendendo-soft)", borderRadius: 6, padding: "1px 7px", cursor: "help" }}>
                        automático
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: ".84rem", color: "var(--text)" }}>{formatarResumoAlteracao(e)}</div>
                  {e.motivo && <div style={{ fontSize: ".8rem", color: "var(--muted)", marginTop: 2 }}>Motivo: {e.motivo}</div>}
                  {e.tipo && e.nota && e.nota !== formatarResumoAlteracao(e) && <div style={{ fontSize: ".8rem", color: "var(--muted)", marginTop: 2 }}>{e.nota}</div>}
                  <div style={{ fontSize: ".75rem", color: "var(--muted)", marginTop: 4 }}>
                    {fmtQuando(e.createdAt)} · {e.createdByName || e.createdBy}
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button" className="btn btn-ghost btn-xs"
                    onClick={() => { if (confirm("Excluir este registro?")) deleteAdsAlteracao(e.id).catch(() => {}); }}
                  >
                    Excluir
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
