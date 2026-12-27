"use client";

import HistoricoDeMetas from "@/components/metas/HistoricoDeMetas";
import { mesesParaBuscar } from "@/lib/domain/historico-de-metas";
import { margemSemProdutos, termosPadraoDoMes } from "@/lib/domain/margem-sem-produtos";
import { META_MARGEM_BRUTA_PADRAO, META_MARGEM_LIQUIDA_PADRAO } from "@/lib/domain/meta-de-margem";
import { useFormularioSujo } from "@/components/useFormularioSujo";
import { mensagemDeErroDeSalvamento } from "@/lib/domain/salvar-formulario";
import { useEffect, useMemo, useRef, useState } from "react";
import { tom } from "@/lib/ui-cor";
import Modal from "@/components/Modal";
import { fmtBRL, formatMesBR, mesAtual, diasNoMes, diaAtualNoMes, projetarMes, scenariosDeProjecao, fmtPct } from "@/lib/domain/calc";
import type { GoalEntry } from "@/lib/domain/types";
import {
  deleteGoalEntry,
  logAudit,
  saveGoalEntry,
  updateGoalEntry,
} from "@/lib/firebase/data";
import type { UserData } from "@/components/useUserData";
import { useAccess } from "@/components/tabs/AccessGuard";
import { authedFetch } from "@/lib/api/authed-fetch";
import { getRevenuePaceLabel, getRevenuePaceStatus, selectActiveGoal } from "@/lib/domain/gauge";
import { calcularMetaDiaria, idealAteHoje } from "@/lib/domain/meta-diaria";
import TelaHeader from "@/components/TelaHeader";
import { resumirEstadoDaTela } from "@/lib/domain/estado-da-tela";

/**
 * A margem que conta pra meta: sem os produtos em queima de preço do mês
 * (lib/domain/margem-sem-produtos) — a mesma régua do Dashboard.
 */
function margemDaMeta(j: { margemComCustos?: number; lucroComCustos?: number; totalRetorno?: number; anuncios?: { title: string; retorno: number; lucro: number }[] }, mes: string): number {
  const sem = Array.isArray(j.anuncios)
    ? margemSemProdutos({ lucroComCustos: j.lucroComCustos ?? 0, totalRetorno: j.totalRetorno ?? 0, anuncios: j.anuncios }, termosPadraoDoMes(mes))
    : null;
  return sem?.margemSem ?? j.margemComCustos ?? 0;
}

/** `null` em lucro e margem: quem está logado não vê o financeiro. Não é zero. */
type MetricsAtivo = { faturamentoLiquido: number; lucroComCustos: number | null; margemComCustos: number | null; faturamentoHoje: number };

function lerMetricas(j: (Partial<Record<keyof MetricsAtivo, number>> & Parameters<typeof margemDaMeta>[0]) | null, mes: string): MetricsAtivo | null {
  if (!j) return null;
  const veFinanceiro = typeof j.lucroComCustos === "number";
  return {
    faturamentoLiquido: j.faturamentoLiquido ?? 0, faturamentoHoje: j.faturamentoHoje ?? 0,
    lucroComCustos: veFinanceiro ? j.lucroComCustos! : null, margemComCustos: veFinanceiro ? margemDaMeta(j, mes) : null,
  };
}

const TONE_COLOR: Record<string, string> = {
  success: "var(--success,var(--green))", warning: "var(--warning)",
  danger: "var(--danger,var(--red))", neutral: "var(--brand,var(--accent))",
};

export default function MetasTab({
  uid,
  data,
}: {
  uid: string;
  data: UserData;
}) {
  const { canEditTab } = useAccess();
  const canEdit = canEditTab("metas");
  /**
   * A meta do mes corrente, se houver.
   *
   * O cabecalho precisa dizer que NAO ha meta: sem ela, todo indicador de
   * progresso do app fica sem denominador, e a tela de Metas e o unico lugar
   * onde essa ausencia e acionavel.
   */
  const mesCorrente = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit",
  }).format(new Date()).slice(0, 7);
  const metaAtiva = data.goalEntries.find((e) => e.mes === mesCorrente) ?? null;

  const [openNew, setOpenNew] = useState(false);
  const [editEntry, setEditEntry] = useState<GoalEntry | null>(null);

  /**
   * O resultado de cada mês com meta, uma consulta por mês e só dos que já começaram
   * (os doze de 2027 eram consultados a cada abertura, pra voltar zero). Serve o
   * progresso da meta ativa e o histórico: era o mês atual lido duas vezes.
   *
   * O número vem amarrado ao mês dele, então trocar de meta nunca mostra o realizado
   * de um mês contra o alvo de outro.
   */
  const [porMes, setPorMes] = useState<Record<string, MetricsAtivo | null>>({});
  const pedidos = useRef(new Set<string>());
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    for (const m of mesesParaBuscar(data.goalEntries, mesAtual())) {
      if (pedidos.current.has(m)) continue;
      pedidos.current.add(m);
      authedFetch(`/api/ml/metrics?month=${m}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => lerMetricas(j, m), () => null)
        .then((lido) => setPorMes((antes) => ({ ...antes, [m]: lido })));
    }
  }, [data.goalEntries, tentativa]);
  function tentarDeNovo() {
    const falhas = Object.keys(porMes).filter((m) => porMes[m] === null);
    falhas.forEach((m) => pedidos.current.delete(m));
    setPorMes((antes) => Object.fromEntries(Object.entries(antes).filter(([, v]) => v !== null)));
    setTentativa((n) => n + 1);
  }

  // Current month's active entry (first one matching current month, or latest)
  const activeEntry = useMemo<GoalEntry | null>(() => {
    const mes = mesAtual();
    return (
      data.goalEntries.find((e) => e.mes === mes) ??
      data.goalEntries[0] ??
      null
    );
  }, [data.goalEntries]);

  const metricsAtivo = activeEntry ? porMes[activeEntry.mes] ?? null : null;

  // Ritmo/projeção só fazem sentido pro mês que está EM ANDAMENTO — meta de
  // mês passado já fechou, não tem "dia atual" nem "dias restantes" reais.
  const isMesAtualAtivo = activeEntry?.mes === mesAtual();
  const diaAtual = diaAtualNoMes();
  const totalDiasAtivo = activeEntry ? diasNoMes(activeEntry.mes) : 30;
  const diasRestantesAtivo = Math.max(totalDiasAtivo - diaAtual + 1, 1);

  /**
   * Meta diária adaptativa — MESMA função do Dashboard
   * (lib/domain/meta-diaria.ts). Era código duplicado aqui, e a cópia
   * carregava o mesmo bug: perseguia `meta1` fixo, então zerava assim que a
   * primeira meta era batida, mesmo com a meta vigente ainda longe.
   */
  const { diaria: metaDiariaAtiva, plana: metaDiariaPlana } = useMemo(() => {
    if (!activeEntry) return { diaria: null, plana: null };
    const fat = metricsAtivo?.faturamentoLiquido ?? 0;
    const { activeMeta } = selectActiveGoal(fat, activeEntry.meta1, activeEntry.meta2, activeEntry.meta3);
    return calcularMetaDiaria({
      metaAtiva: activeMeta,
      faturamentoMes: fat,
      faturamentoHoje: metricsAtivo?.faturamentoHoje ?? 0,
      diasRestantes: isMesAtualAtivo && metricsAtivo ? diasRestantesAtivo : null,
      diasNoMes: totalDiasAtivo,
    });
  }, [activeEntry, metricsAtivo, isMesAtualAtivo, diasRestantesAtivo, totalDiasAtivo]);

  const metasProgresso = useMemo(() => {
    if (!activeEntry || !metricsAtivo) return [];
    const fat = metricsAtivo.faturamentoLiquido;
    return ([
      { idx: 1, valor: activeEntry.meta1 },
      { idx: 2, valor: activeEntry.meta2 },
      { idx: 3, valor: activeEntry.meta3 },
    ] as { idx: number; valor: number | null }[])
      .filter((m): m is { idx: number; valor: number } => !!m.valor && m.valor > 0)
      .map((m) => {
        const idealDia = isMesAtualAtivo ? idealAteHoje(m.valor, diaAtual, totalDiasAtivo) : m.valor;
        const tone = getRevenuePaceStatus(fat, m.valor, idealDia);
        const falta = Math.max(m.valor - fat, 0);
        return {
          idx: m.idx, valor: m.valor, tone,
          label: getRevenuePaceLabel(fat, m.valor, tone),
          falta,
          ritmoDia: isMesAtualAtivo && falta > 0 ? falta / diasRestantesAtivo : null,
          projecao: isMesAtualAtivo ? projetarMes(fat, diaAtual, totalDiasAtivo) : fat,
          pctReal: (fat / m.valor) * 100,
        };
      });
  }, [activeEntry, metricsAtivo, isMesAtualAtivo, diaAtual, totalDiasAtivo, diasRestantesAtivo]);

  const lucroProgresso = useMemo(() => {
    if (!activeEntry?.metaLucro || metricsAtivo?.lucroComCustos == null) return null;
    const meta = activeEntry.metaLucro;
    const lucro = metricsAtivo.lucroComCustos;
    const idealDia = isMesAtualAtivo ? idealAteHoje(meta, diaAtual, totalDiasAtivo) : meta;
    const tone = getRevenuePaceStatus(lucro, meta, idealDia);
    return {
      meta, lucro, tone,
      label: getRevenuePaceLabel(lucro, meta, tone),
      falta: Math.max(meta - lucro, 0),
      pctReal: (lucro / meta) * 100,
    };
  }, [activeEntry, metricsAtivo, isMesAtualAtivo, diaAtual, totalDiasAtivo]);

  // Cenários só fazem sentido no mês em andamento — mês fechado já tem o
  // resultado real, não uma projeção.
  const cenarios = useMemo(() => {
    if (!activeEntry || !metricsAtivo || !isMesAtualAtivo) return null;
    const { activeMeta } = selectActiveGoal(metricsAtivo.faturamentoLiquido, activeEntry.meta1, activeEntry.meta2, activeEntry.meta3);
    return { ...scenariosDeProjecao(metricsAtivo.faturamentoLiquido, diaAtual, totalDiasAtivo), activeMeta };
  }, [activeEntry, metricsAtivo, isMesAtualAtivo, diaAtual, totalDiasAtivo]);

  const resultados = useMemo(() => Object.fromEntries(Object.entries(porMes).map(([m, v]) => [m, v && { faturamento: v.faturamentoLiquido, lucro: v.lucroComCustos, margem: v.margemComCustos }])), [porMes]);
  const mesHoje = mesAtual(), hoje = useMemo(() => ({ mes: mesHoje, dia: diaAtual, diasNoMes: diasNoMes(mesHoje) }), [mesHoje, diaAtual]);

  return (
    <div className="dash">
      <TelaHeader
        titulo="Metas"
        subtitulo={metaAtiva ? `meta ativa: ${metaAtiva.mes}` : "nenhuma meta ativa"}
        estado={resumirEstadoDaTela({
          fontes: { metas: data.fontes.metas },
          essenciais: ["metas"],
          pendencias: metaAtiva ? [] : [{
            chave: "sem-meta",
            titulo: "Nenhuma meta definida pro mês corrente",
            detalhe: "Todo indicador de progresso fica sem denominador até uma meta ser cadastrada.",
            efeito: "indefinido" as const,
          }],
        })}
        acao={canEdit ? { rotulo: "＋ Nova Meta", onClick: () => setOpenNew(true) } : null}
      />

      {/* Resumo da meta ativa */}
      {activeEntry && (
        <>
          <div className="panel-head" style={{ marginBottom: -4 }}>
            <span className="panel-title">Meta ativa — {formatMesBR(activeEntry.mes)}</span>
            <span className="panel-sub">acompanhamento (velocímetros) no Dashboard</span>
          </div>
          <div className="kpi-grid">
            <div className="kpi k-acc"><div className="k-lbl">Meta 1</div><div className="k-val">{fmtBRL(activeEntry.meta1)}</div><div className="k-sub">objetivo principal</div></div>
            <div className="kpi k-dest"><div className="k-lbl">Meta 2</div><div className="k-val" style={{ color: "var(--destaque)" }}>{activeEntry.meta2 ? fmtBRL(activeEntry.meta2) : "—"}</div></div>
            <div className="kpi k-violeta"><div className="k-lbl">Meta 3</div><div className="k-val" style={{ color: "var(--purple)" }}>{activeEntry.meta3 ? fmtBRL(activeEntry.meta3) : "—"}</div></div>
            <div className="kpi k-acc">
              <div className="k-lbl">Meta diária</div>
              <div className="k-val">{fmtBRL(metaDiariaAtiva ?? metaDiariaPlana ?? 0)}</div>
              <div className="k-sub">
                {isMesAtualAtivo && metaDiariaAtiva != null && metaDiariaPlana != null && Math.abs(metaDiariaAtiva - metaDiariaPlana) > 0.5
                  ? `ajustada pelo ritmo · plana seria ${fmtBRL(metaDiariaPlana)}`
                  : `Meta 1 ÷ ${diasNoMes(activeEntry.mes)} dias`}
              </div>
            </div>
            <div className="kpi k-pos"><div className="k-lbl">Margem líquida alvo</div><div className="k-val" style={{ color: "var(--green)" }}>{activeEntry.metaMargem ?? META_MARGEM_LIQUIDA_PADRAO}%</div><div className="k-sub">depois do Ads e dos custos</div></div>
            <div className="kpi k-pos"><div className="k-lbl">Margem bruta alvo</div><div className="k-val" style={{ color: "var(--green)" }}>{activeEntry.metaMargemBruta ?? META_MARGEM_BRUTA_PADRAO}%</div><div className="k-sub">dos pedidos, antes do Ads</div></div>
          </div>

          {metasProgresso.length > 0 && (
            <div className="panel">
              <div className="panel-title" style={{ marginBottom: 12 }}>Progresso — {formatMesBR(activeEntry.mes)}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {metasProgresso.map((m) => (
                  <div key={m.idx}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 5, flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 700, fontSize: ".85rem" }}>Meta {m.idx}</span>
                      <span className="severity-chip" style={{ color: TONE_COLOR[m.tone], background: "transparent", border: `1px solid ${TONE_COLOR[m.tone]}` }}>{m.label}</span>
                    </div>
                    <div style={{ height: 8, borderRadius: 4, background: "var(--surface-raised,var(--surface2))", overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${Math.min(100, Math.max(0, m.pctReal))}%`, background: TONE_COLOR[m.tone], transition: "width .3s ease" }} />
                    </div>
                    <div style={{ fontSize: ".8rem", color: "var(--text-secondary,var(--muted))", marginTop: 5 }}>
                      {fmtPct(m.pctReal, 0)} de {fmtBRL(m.valor)}
                      {m.falta > 0 ? (
                        <> · faltam <b style={{ color: "var(--text-primary,var(--text))" }}>{fmtBRL(m.falta)}</b>
                          {m.ritmoDia != null && <> · precisa de {fmtBRL(m.ritmoDia)}/dia</>}
                          {isMesAtualAtivo && <> · projeção {fmtBRL(m.projecao)}</>}
                        </>
                      ) : " · meta batida"}
                    </div>
                  </div>
                ))}
                {lucroProgresso && (
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 5, flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 700, fontSize: ".85rem" }}>Meta de lucro</span>
                      <span className="severity-chip" style={{ color: TONE_COLOR[lucroProgresso.tone], background: "transparent", border: `1px solid ${TONE_COLOR[lucroProgresso.tone]}` }}>{lucroProgresso.label}</span>
                    </div>
                    <div style={{ height: 8, borderRadius: 4, background: "var(--surface-raised,var(--surface2))", overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${Math.min(100, Math.max(0, lucroProgresso.pctReal))}%`, background: TONE_COLOR[lucroProgresso.tone], transition: "width .3s ease" }} />
                    </div>
                    <div style={{ fontSize: ".8rem", color: "var(--text-secondary,var(--muted))", marginTop: 5 }}>
                      {fmtBRL(lucroProgresso.lucro)} de {fmtBRL(lucroProgresso.meta)}
                      {lucroProgresso.falta > 0 && <> · faltam <b style={{ color: "var(--text-primary,var(--text))" }}>{fmtBRL(lucroProgresso.falta)}</b></>}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {cenarios && (
            <div className="panel">
              <div className="panel-title" style={{ marginBottom: 2 }}>Cenários de fechamento — {formatMesBR(activeEntry.mes)}</div>
              <div className="panel-sub" style={{ marginBottom: 12 }}>
                Mesmo ritmo atual ±15% pelo resto do mês — não é previsão estatística, só uma noção de sensibilidade.
              </div>
              <div className="kpi-grid">
                {([
                  { label: "Conservador", valor: cenarios.conservador, sub: "ritmo 15% mais fraco", cor: "var(--red)" },
                  { label: "Esperado", valor: cenarios.esperado, sub: "no ritmo atual", cor: "var(--accent)" },
                  { label: "Agressivo", valor: cenarios.agressivo, sub: "ritmo 15% mais forte", cor: "var(--green)" },
                ] as const).map((c) => (
                  <div key={c.label} className="kpi">
                    <div className="k-lbl">{c.label}</div>
                    <div className="k-val" style={{ color: c.cor }}>{fmtBRL(c.valor)}</div>
                    <div className="k-sub">
                      {c.sub}
                      {cenarios.activeMeta > 0 && (c.valor >= cenarios.activeMeta ? " · bate a meta" : ` · faltariam ${fmtBRL(cenarios.activeMeta - c.valor)}`)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div className="note note-purple">
        Defina as metas de faturamento e a margem de lucro líquido alvo. A <strong>meta diária</strong> sai automática (Meta 1 ÷ dias do mês) e o acompanhamento com velocímetros aparece no Dashboard.
      </div>

      <HistoricoDeMetas entradas={data.goalEntries} resultados={resultados} hoje={hoje} aoTentarDeNovo={tentarDeNovo} />

      <div className="panel">
        <div className="panel-title" style={{ marginBottom: 14 }}>Metas cadastradas</div>
        {data.goalEntries.length === 0 ? (
          <div className="empty-state">
            <span className="empty-ico">🎯</span>
            Nenhuma meta definida.<br />Clique em <strong>＋ Nova Meta</strong>.
          </div>
        ) : (
          <div className="list-stack">
            {data.goalEntries.map((entry) => (
              <GoalEntryRow
                key={entry.id}
                entry={entry}
                isActive={entry.id === activeEntry?.id}
                canEdit={canEdit}
                onEdit={() => setEditEntry(entry)}
                onDelete={() => {
                  if (!confirm("Remover esta meta?")) return;
                  deleteGoalEntry(uid, entry.id).catch(() => {});
                  logAudit({ acao: "excluir", entidade: "meta", entidadeId: entry.id, entidadeLabel: formatMesBR(entry.mes) }).catch(() => {});
                }}
              />
            ))}
          </div>
        )}
      </div>

      {openNew && <GoalEntryModal uid={uid} entry={null} open onClose={() => setOpenNew(false)} />}
      {editEntry && <GoalEntryModal uid={uid} entry={editEntry} open onClose={() => setEditEntry(null)} />}
    </div>
  );
}

function GoalEntryRow({
  entry,
  isActive,
  canEdit,
  onEdit,
  onDelete,
}: {
  entry: GoalEntry;
  isActive: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const chip = (label: string, valor: number | null, cor: string) =>
    valor ? (
      <span className="chip" style={{ background: tom(cor, 12), borderColor: cor, color: cor }}>
        <span style={{ opacity: .7, fontWeight: 600 }}>{label}</span> {fmtBRL(valor)}
      </span>
    ) : null;

  return (
    <div className={`list-row list-row-split${isActive ? " is-active" : ""}`}>
      <div className="list-row-main">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontWeight: 800, fontSize: ".95rem", textTransform: "capitalize" }}>{formatMesBR(entry.mes)}</span>
          {isActive && <span className="chip" style={{ background: "var(--accent)", borderColor: "var(--accent)", color: "var(--on-brand)", fontSize: ".75rem" }}>ATIVA</span>}
          {entry.label && <span style={{ fontSize: ".82rem", color: "var(--muted)" }}>· {entry.label}</span>}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          {chip("Meta 1", entry.meta1, "var(--link)")}
          {chip("Meta 2", entry.meta2, "var(--destaque)")}
          {chip("Meta 3", entry.meta3, "var(--purple)")}
          <span className="chip chip-green">líquida {entry.metaMargem ?? META_MARGEM_LIQUIDA_PADRAO}%</span>
          <span className="chip chip-green">bruta {entry.metaMargemBruta ?? META_MARGEM_BRUTA_PADRAO}%</span>
        </div>
      </div>
      {canEdit && (
        <div className="row-actions">
          <button type="button" className="btn btn-warning btn-xs" onClick={onEdit}>Editar</button>
          <button type="button" className="btn btn-danger btn-xs" onClick={onDelete}>Excluir</button>
        </div>
      )}
    </div>
  );
}

function GoalEntryModal({
  uid,
  entry,
  open,
  onClose,
}: {
  uid: string;
  entry: GoalEntry | null;
  open: boolean;
  onClose: () => void;
}) {
  const [mes, setMes] = useState(entry ? entry.mes : mesAtual());
  const [m1, setM1] = useState(entry?.meta1 ? String(entry.meta1) : "");
  const [m2, setM2] = useState(entry?.meta2 ? String(entry.meta2) : "");
  const [m3, setM3] = useState(entry?.meta3 ? String(entry.meta3) : "");
  const [margem, setMargem] = useState(entry?.metaMargem != null ? String(entry.metaMargem) : "10");
  const [bruta, setBruta] = useState(String(entry?.metaMargemBruta ?? META_MARGEM_BRUTA_PADRAO));
  const [metaLucro, setMetaLucro] = useState(entry?.metaLucro != null ? String(entry.metaLucro) : "");
  const [label, setLabel] = useState(entry?.label ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sujo = useFormularioSujo({ mes, m1, m2, m3, margem, bruta, metaLucro, label });

  async function onSave() {
    if (saving) return;
    setErro(null);
    const v1 = parseFloat(m1) || 0;
    if (!v1) { setErro("Informe pelo menos a Meta 1."); return; }
    const newEntry: GoalEntry = {
      id: entry?.id || `goal_${Date.now()}`,
      mes: mes || mesAtual(),
      meta1: v1,
      meta2: parseFloat(m2) || null,
      meta3: parseFloat(m3) || null,
      metaMargem: parseFloat(margem) || META_MARGEM_LIQUIDA_PADRAO,
      metaMargemBruta: parseFloat(bruta) || META_MARGEM_BRUTA_PADRAO,
      metaLucro: parseFloat(metaLucro) || null,
      // meta diária é derivada automaticamente da meta mensal (meta1 / dias)
      metaDiaria: null,
      meta2Diaria: null,
      meta3Diaria: null,
      // Firebase setDoc não aceita undefined em campos — usar null para ausência
      label: label || undefined,
    };
    setSaving(true);
    try {
      if (entry) {
        await updateGoalEntry(uid, entry.id, newEntry);
        logAudit({ acao: "editar", entidade: "meta", entidadeId: entry.id, entidadeLabel: formatMesBR(newEntry.mes) }).catch(() => {});
      } else {
        await saveGoalEntry(uid, newEntry);
        logAudit({ acao: "criar", entidade: "meta", entidadeId: newEntry.id, entidadeLabel: formatMesBR(newEntry.mes) }).catch(() => {});
      }
      onClose();
    } catch (err) {
      // Antes a rejeição escapava sem tratamento e o modal ficava parado, sem dizer nada.
      setErro(mensagemDeErroDeSalvamento(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} titulo={entry ? "Editar meta" : "Nova meta"} confirmarDescarte={sujo && !saving}>
      <div className="modal-title">
        {entry ? "Editar Meta" : "Nova Meta"}
      </div>

      <div className="config-field">
        <label htmlFor="metas-1">Mês / Ano</label>
        <input id="metas-1" type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
      </div>

      <div className="config-field">
        <label htmlFor="metas-2">Nome da meta principal (opcional)</label>
        <input id="metas-2"
          type="text"
          placeholder="Ex: Objetivo Principal, Meta agressiva…"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <div className="hint">Aparece no card principal e no histórico desta meta</div>
      </div>

      <hr className="config-sep" />
      <div className="config-section-title">Metas Mensais de Faturamento</div>

      <div className="config-field">
        <label htmlFor="metas-3">Meta 1 — Objetivo Principal (R$)</label>
        <input id="metas-3" type="number" min="0" step="100" placeholder="Ex: 15000" value={m1} onChange={(e) => setM1(e.target.value)} />
      </div>
      <div className="config-field">
        <label htmlFor="metas-4">Meta 2 (opcional, R$)</label>
        <input id="metas-4" type="number" min="0" step="100" placeholder="Ex: 20000" value={m2} onChange={(e) => setM2(e.target.value)} />
      </div>
      <div className="config-field">
        <label htmlFor="metas-5">Meta 3 (opcional, R$)</label>
        <input id="metas-5" type="number" min="0" step="100" placeholder="Ex: 25000" value={m3} onChange={(e) => setM3(e.target.value)} />
      </div>

      <hr className="config-sep" />
      <div className="config-section-title">Metas de Margem e Lucro</div>

      <div className="config-field">
        <label htmlFor="metas-8">Margem bruta dos pedidos (%)</label>
        <input id="metas-8" type="number" min="0" step="0.5" placeholder={String(META_MARGEM_BRUTA_PADRAO)} value={bruta} onChange={(e) => setBruta(e.target.value)} />
        <div className="hint">
          Lucro do pedido ÷ valor vendido, antes do Ads e dos custos do mês. É a régua da aba Pedidos. Padrão {META_MARGEM_BRUTA_PADRAO}%.
        </div>
      </div>

      <div className="config-field">
        <label htmlFor="metas-6">Margem líquida (%)</label>
        <input id="metas-6" type="number" min="0" step="0.5" placeholder="10" value={margem} onChange={(e) => setMargem(e.target.value)} />
        <div className="hint">
          O que sobra depois do Ads e dos custos do mês. É a régua do Dashboard, de Ads e do histórico de metas. Padrão {META_MARGEM_LIQUIDA_PADRAO}%.
        </div>
      </div>

      <div className="config-field">
        <label htmlFor="metas-7">Meta de lucro líquido (opcional, R$)</label>
        <input id="metas-7" type="number" min="0" step="100" placeholder="Ex: 1500" value={metaLucro} onChange={(e) => setMetaLucro(e.target.value)} />
        <div className="hint">
          Independente da margem % — bater a meta de faturamento com margem OK não garante bater esta meta em reais. Deixe em branco pra não acompanhar.
        </div>
      </div>

      {erro && <div className="note note-danger" role="alert" style={{ marginBottom: 10 }}>{erro}</div>}

      <div className="modal-btns">
        <button type="button" className="btn btn-primary" onClick={onSave} disabled={saving}>
          {saving ? "Salvando…" : erro ? "Tentar salvar de novo" : "Salvar Meta"}
        </button>
        <button
          type="button" className="btn btn-ghost" disabled={saving}
          onClick={() => { if (sujo && !confirm("Descartar as alterações não salvas?")) return; onClose(); }}
        >
          Cancelar
        </button>
      </div>
    </Modal>
  );
}
