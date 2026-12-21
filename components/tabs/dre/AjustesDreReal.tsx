"use client";

import { useState } from "react";
import Modal from "@/components/Modal";
import { authedFetch } from "@/lib/api/authed-fetch";
import { fmtBRL, fmtPct } from "@/lib/domain/calc";
import { emprestimoValido, taxaMensal, type Emprestimo } from "@/lib/domain/emprestimo";
import type { PagoPorFora } from "@/lib/domain/dre-real";
import { paraCentavos } from "@/lib/financeiro/dinheiro";

/**
 * O que a DRE Real precisa e não está em lugar nenhum: a receita de serviços do
 * mesmo CNPJ (empurra a alíquota do Simples), o empréstimo (pra separar o juro)
 * e os custos pagos com dinheiro de fora do caixa da empresa.
 */

export type ConfigDreReal = { outraReceitaMensal: number; porFora: PagoPorFora[]; emprestimo: Emprestimo | null };

const CATEGORIAS = ["Equipe", "Estrutura", "Contador", "Softwares", "Outros"];
const br = (n: number) => (n ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const reais = (t: string) => (paraCentavos(t) ?? 0) / 100;

type LinhaPorFora = { descricao: string; categoria: string; valor: string; desde: string; ate: string };

const Campo = ({ rotulo, children }: { rotulo: string; children: React.ReactNode }) => (
  <label className="field" style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: ".8rem", color: "var(--muted)", minWidth: 0 }}>{rotulo}{children}</label>
);
const Titulo = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: ".85rem", fontWeight: 700, marginTop: 16, marginBottom: 6 }}>{children}</div>
);
const GRADE: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 };

export default function AjustesDreReal({ config, onFechar, onSalvo }: { config: ConfigDreReal; onFechar: () => void; onSalvo: () => void }) {
  const [outra, setOutra] = useState(br(config.outraReceitaMensal));
  const e = config.emprestimo;
  const [emp, setEmp] = useState({ valor: br(e?.valor ?? 0), parcela: br(e?.parcela ?? 0), parcelas: e ? String(e.parcelas) : "", primeira: e?.primeira ?? "" });
  const [porFora, setPorFora] = useState<LinhaPorFora[]>(config.porFora.map((p) => ({ descricao: p.descricao, categoria: p.categoria, valor: br(p.valor), desde: p.desde, ate: p.ate ?? "" })));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mexeu, setMexeu] = useState(false);

  const mudaEmp = (k: keyof typeof emp, v: string) => { setMexeu(true); setEmp((x) => ({ ...x, [k]: v })); };
  const mudaLinha = (i: number, k: keyof LinhaPorFora, v: string) => { setMexeu(true); setPorFora((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x))); };

  const semEmprestimo = !emp.valor && !emp.parcela && !emp.parcelas && !emp.primeira;
  const lido: Emprestimo = { valor: reais(emp.valor), parcela: reais(emp.parcela), parcelas: Number(emp.parcelas), primeira: emp.primeira };

  async function salvar(ev: React.FormEvent) {
    ev.preventDefault();
    if (salvando) return;
    setSalvando(true); setErro(null);
    try {
      const r = await authedFetch("/api/financeiro/dre-real", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outraReceitaMensal: outra, porFora, emprestimo: semEmprestimo ? null : emp }),
      });
      if (!r.ok) { setErro(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "não consegui salvar"); return; }
      onSalvo();
    } catch { setErro("sem conexão: nada foi salvo"); } finally { setSalvando(false); }
  }

  return (
    <Modal open onClose={onFechar} titulo="Ajustes da DRE Real" wide confirmarDescarte={mexeu && !salvando}>
      <div className="modal-title">Ajustes da DRE Real</div>
      <form onSubmit={salvar}>
        <div style={{ fontSize: ".8rem", color: "var(--muted)", lineHeight: 1.5 }}>
          Aluguel, água, luz, internet, contador e salários vêm do Financeiro sozinhos. Aqui fica só o que não está lá.
        </div>

        <Titulo>Serviços faturados pelo mesmo CNPJ</Titulo>
        <Campo rotulo="Média por mês (R$)">
          <input id="dre-outra" className="inp" inputMode="decimal" value={outra} onChange={(x) => { setMexeu(true); setOutra(x.target.value); }} placeholder="0,00" />
        </Campo>
        <div style={{ fontSize: ".75rem", color: "var(--muted)", marginTop: 4 }}>Não entra como receita da loja. Só aumenta a alíquota do Simples, que olha o CNPJ inteiro.</div>

        <Titulo>Empréstimo</Titulo>
        <div style={GRADE}>
          <Campo rotulo="Valor recebido (R$)"><input id="dre-emp-valor" className="inp" inputMode="decimal" value={emp.valor} onChange={(x) => mudaEmp("valor", x.target.value)} /></Campo>
          <Campo rotulo="Parcela (R$)"><input id="dre-emp-parcela" className="inp" inputMode="decimal" value={emp.parcela} onChange={(x) => mudaEmp("parcela", x.target.value)} /></Campo>
          <Campo rotulo="Nº de parcelas"><input id="dre-emp-n" className="inp" inputMode="numeric" value={emp.parcelas} onChange={(x) => mudaEmp("parcelas", x.target.value.replace(/\D/g, ""))} /></Campo>
          <Campo rotulo="Vencimento da 1ª"><input id="dre-emp-primeira" className="inp" type="date" value={emp.primeira} onChange={(x) => mudaEmp("primeira", x.target.value)} /></Campo>
        </div>
        <div style={{ fontSize: ".75rem", color: "var(--muted)", marginTop: 4 }}>
          {emprestimoValido(lido)
            ? `Juro de ${fmtPct(taxaMensal(lido) * 100, 2)} ao mês. Total de juros: ${fmtBRL(lido.parcela * lido.parcelas - lido.valor)}.`
            : "Só o juro entra na DRE. O resto da parcela é devolução do dinheiro: sai do caixa, não é despesa."}
        </div>

        <Titulo>Custos da empresa pagos por fora do caixa</Titulo>
        {porFora.map((p, i) => (
          <div key={i} style={{ ...GRADE, marginBottom: 10, paddingBottom: 10, borderBottom: "1px solid var(--border)" }}>
            <Campo rotulo="O que é"><input id={`dre-fora-nome-${i}`} className="inp" value={p.descricao} onChange={(x) => mudaLinha(i, "descricao", x.target.value)} required /></Campo>
            <Campo rotulo="Categoria">
              <select id={`dre-fora-cat-${i}`} className="inp" value={p.categoria} onChange={(x) => mudaLinha(i, "categoria", x.target.value)}>
                {CATEGORIAS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Campo>
            <Campo rotulo="Por mês (R$)"><input id={`dre-fora-valor-${i}`} className="inp" inputMode="decimal" value={p.valor} onChange={(x) => mudaLinha(i, "valor", x.target.value)} required /></Campo>
            <Campo rotulo="Desde (AAAA-MM)"><input id={`dre-fora-desde-${i}`} className="inp" value={p.desde} pattern="\d{4}-\d{2}" placeholder="2027-01" onChange={(x) => mudaLinha(i, "desde", x.target.value)} required /></Campo>
            <Campo rotulo="Até (opcional)"><input id={`dre-fora-ate-${i}`} className="inp" value={p.ate} pattern="\d{4}-\d{2}" onChange={(x) => mudaLinha(i, "ate", x.target.value)} /></Campo>
            <button type="button" className="btn btn-ghost btn-xs" style={{ alignSelf: "end" }} onClick={() => { setMexeu(true); setPorFora((l) => l.filter((_, j) => j !== i)); }}>Tirar</button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => { setMexeu(true); setPorFora((l) => [...l, { descricao: "", categoria: "Equipe", valor: "", desde: "", ate: "" }]); }}>＋ Custo pago por fora</button>

        {erro && <div style={{ color: "var(--red-text)", fontSize: ".82rem", marginTop: 10 }}>{erro}</div>}
        <div className="modal-btns">
          <button type="submit" className="btn btn-primary" disabled={salvando}>{salvando ? "Salvando…" : "Salvar ajustes"}</button>
          <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={salvando}>Cancelar</button>
        </div>
      </form>
    </Modal>
  );
}
