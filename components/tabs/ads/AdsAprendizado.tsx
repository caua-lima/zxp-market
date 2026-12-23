"use client";

import { useMemo } from "react";
import type { AdsAlteracao } from "@/lib/domain/types";
import { DIAS_DE_APRENDIZADO, type Aprendizado } from "@/lib/domain/ads-aprendizado";
import { formatarResumoAlteracao } from "@/lib/domain/ads-changelog";
import { rotuloCampanha } from "@/lib/domain/ads-campaigns";

const dataHora = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const data = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

/** "Aprendendo · 5 dias" — o mesmo selo do painel do ML, pra lista de campanhas. */
export function SeloAprendendo({ a }: { a: Aprendizado }) {
  return (
    <span
      title={`Alterada em ${dataHora(a.alteradaEm)}. O Mercado Livre leva ${DIAS_DE_APRENDIZADO} dias pra estabilizar: até ${data(a.estabilizaEm)} os números oscilam e não valem pra decidir.`}
      style={{
        marginLeft: 6, fontSize: ".72rem", fontWeight: 700, whiteSpace: "nowrap", cursor: "help",
        color: "var(--aprendendo, #0f5e5a)", background: "var(--aprendendo-soft, #d3f3f1)", borderRadius: 999, padding: "1px 8px",
      }}
    >
      ◷ Aprendendo · {a.diasRestantes} dia{a.diasRestantes === 1 ? "" : "s"}
    </span>
  );
}

/**
 * Campanhas em APRENDIZADO agora (lib/domain/ads-aprendizado.ts): alteradas
 * há menos de 7 dias no Mercado Livre. Cada uma diz quando mudou, o que mudou
 * (do histórico, que o Dash preenche sozinho) e quando estabiliza.
 */
export default function AdsAprendizado({ campanhas, aprendizado, historico }: {
  campanhas: { id: string; name: string }[];
  aprendizado: ReadonlyMap<string, Aprendizado>;
  historico: AdsAlteracao[];
}) {
  const linhas = useMemo(() => campanhas
    .flatMap((c) => {
      const a = aprendizado.get(String(c.id));
      if (!a) return [];
      // O que mudou nesta alteração: registros da campanha desde a data do ML (o automático grava com ela).
      const oQue = historico
        .filter((e) => e.campaignId === String(c.id) && e.createdAt >= a.alteradaEm - 60_000)
        .sort((x, y) => y.createdAt - x.createdAt)
        .map((e) => formatarResumoAlteracao(e))
        .filter(Boolean);
      return [{ c, a, oQue }];
    })
    .sort((x, y) => x.a.diasRestantes - y.a.diasRestantes || x.c.name.localeCompare(y.c.name)),
  [campanhas, aprendizado, historico]);

  if (campanhas.length === 0) return null;

  return (
    <div className="panel">
      <div className="panel-head" style={{ marginBottom: 8 }}>
        <span className="panel-title">Campanhas aprendendo</span>
        <span className="panel-sub">
          {linhas.length === 0
            ? `nenhuma alterada nos últimos ${DIAS_DE_APRENDIZADO} dias`
            : `${linhas.length} de ${campanhas.length} · o ML leva ${DIAS_DE_APRENDIZADO} dias pra estabilizar depois de cada alteração`}
        </span>
      </div>
      {linhas.length === 0 ? (
        <div style={{ color: "var(--muted)", fontSize: ".84rem" }}>
          Todas as campanhas estão estáveis: dá pra comparar os números sem a oscilação do aprendizado.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {linhas.map(({ c, a, oQue }) => {
            const dia = Math.min(DIAS_DE_APRENDIZADO, a.diasDesde + 1);
            return (
              <div key={c.id} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 14px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                  <span style={{ fontWeight: 700, fontSize: ".88rem" }}>{rotuloCampanha(c.name)}</span>
                  <span style={{ fontSize: ".8rem", fontWeight: 700, color: "var(--aprendendo, #0f5e5a)" }}>
                    estabiliza em {a.diasRestantes} dia{a.diasRestantes === 1 ? "" : "s"} · {data(a.estabilizaEm)}
                  </span>
                </div>
                <div
                  role="progressbar" aria-valuemin={0} aria-valuemax={DIAS_DE_APRENDIZADO} aria-valuenow={dia}
                  aria-label={`Dia ${dia} de ${DIAS_DE_APRENDIZADO} do aprendizado`}
                  style={{ height: 6, borderRadius: 999, background: "var(--border)", margin: "8px 0 6px", overflow: "hidden" }}
                >
                  <div style={{ width: `${(dia / DIAS_DE_APRENDIZADO) * 100}%`, height: "100%", background: "var(--aprendendo, #0f5e5a)" }} />
                </div>
                <div style={{ fontSize: ".78rem", color: "var(--muted)" }}>
                  Alterada em {dataHora(a.alteradaEm)} ({a.diasDesde === 0 ? "hoje" : `há ${a.diasDesde} dia${a.diasDesde === 1 ? "" : "s"}`}) · dia {dia} de {DIAS_DE_APRENDIZADO}
                  {oQue.length > 0 && <> · <span style={{ color: "var(--text)" }}>{oQue.join(" · ")}</span></>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
