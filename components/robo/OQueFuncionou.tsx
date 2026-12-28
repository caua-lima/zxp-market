"use client";

import { useEffect, useState } from "react";
import { porDia, type MudancaMedida, type ResumoDoHistorico } from "@/lib/domain/robo/historico";
import { contaDoRoas, falaDaConta, licoesDoHistorico, NOME_DA_FAIXA, nomeDoMes, PALAVRA_DO_TOM, reais, resultadoDa, tomDaFaixa } from "@/lib/domain/robo/historico-falas";
import { diaCurto, pctBR, REGRAS_ADS, roasBR } from "@/lib/domain/robo/regras-ads";
import { junto } from "./Fichas";
import { lerHistorico, trazerAntigas, useHistorico } from "./historico";
import s from "./robo.module.css";

const margem = (v: number | null) => (v == null ? "sem venda" : pctBR(v));

/** Só até as mudanças de antes do Dash entrarem. Depois disso ela some. */
function TrazerAntigas() {
  const [texto, setTexto] = useState(""), [aviso, setAviso] = useState(""), [indo, setIndo] = useState(false);
  const enviar = async () => { setIndo(true); setAviso(await trazerAntigas(texto)); setIndo(false); };
  return (
    <details className={s.contas}>
      <summary>Trazer as mudanças de antes do Dash</summary>
      <label className={s.campo}>
        O histórico de alterações do Mercado Livre, uma mudança por linha
        <textarea className="input" rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="23/12/2026 17:17 · Nome da campanha · ROAS · 12 → 13,5" />
      </label>
      <div className={s.acoes}><button type="button" className="btn btn-sm btn-primary" disabled={indo || !texto.trim()} onClick={() => void enviar()}>{indo ? "Guardando…" : "Guardar"}</button></div>
      {aviso && <span className={s.aviso} role="alert">{aviso}</span>}
    </details>
  );
}

/** O ROAS de hoje de cada campanha, a margem que ele tende a dar e o que faltaria para a boa. */
function PorCampanha({ h }: { h: ResumoDoHistorico }) {
  const linhas = Object.entries(h.campanhas).flatMap(([id, c]) => {
    const roas = c.fases.at(-1)?.roas ?? 0, conta = c.recente.gasto > 0 ? contaDoRoas(h, id, roas) : null;
    return conta ? [{ id, c, conta }] : [];
  }).sort((a, b) => b.conta.margem - a.conta.margem);
  if (!linhas.length) return null;
  return (
    <details className={s.grupo}>
      <summary><span>O que esperar de cada campanha ({linhas.length})</span></summary>
      <div className={s.dentro}>
        {linhas.map(({ id, c, conta }) => (
          <div key={id} className={s.linhaDaCampanha}>
            <b>{c.nome}</b>
            <span>{junto(falaDaConta(conta))}</span>
            {c.melhor && <span className={s.regra}>{junto(`Melhor fase: ROAS ${roasBR(c.melhor.roas)}, de ${diaCurto(c.melhor.de)} a ${diaCurto(c.melhor.ate)}, com ${margem(c.melhor.j.margem)} de margem e ${reais(porDia(c.melhor.j, c.melhor.j.lucro))} de lucro por dia.`)}</span>}
          </div>
        ))}
      </div>
    </details>
  );
}

/** O que cada mudança de campanha fez, medido no diário do Ads. Só Master: mostra margem. */
export default function OQueFuncionou() {
  const { h, antigas, faltam, lendo, erro } = useHistorico();
  useEffect(() => { void lerHistorico(); }, []);
  if (!h) return <div className="panel" aria-live="polite"><span className="panel-title">O que funcionou</span><p className={s.regra}>{erro || (lendo ? <span className={s.pensando}>Lendo o histórico das campanhas…</span> : "Ainda não há dias de Ads guardados.")}</p></div>;
  const faixas = h.subir.filter((f) => f.vezes > 0);
  return (
    <div className="panel">
      <div className="panel-head" style={{ marginBottom: 10 }}>
        <span className="panel-title">O que funcionou</span>
        <span className="panel-sub">{h.mudancas.length} mudanças medidas desde {diaCurto(h.de)}{faltam ? ` · lendo mais ${faltam} dias` : ""}</span>
      </div>
      <div className={s.bloco} style={{ gap: 14 }}>
        <div className={s.meses}>
          {h.meses.filter((m) => m.j.dias >= 5).map((m) => (
            <div key={m.mes}><span className={s.regra}>{nomeDoMes(m.mes)}</span><b>{margem(m.j.margem)}</b><span className={s.regra}>{junto(`${reais(porDia(m.j, m.j.lucro))} por dia`)}</span></div>
          ))}
        </div>
        <ul className={s.licoes}>
          {licoesDoHistorico(h).map((l) => <li key={l.id} data-tom={l.tom}><b>{l.titulo}</b><span>{junto(l.texto)}</span></li>)}
        </ul>
        {faixas.length > 0 && (
          <div className={s.rolavel}>
            <table className={s.faixas}>
              <caption>Subir o ROAS, conforme a margem de antes</caption>
              <thead><tr><th scope="col">Margem antes</th><th scope="col">Deu certo</th><th scope="col">Margem</th><th scope="col">Lucro por dia</th></tr></thead>
              <tbody>
                {faixas.map((f) => (
                  <tr key={f.id}>
                    <th scope="row">{NOME_DA_FAIXA[f.id]}</th>
                    <td>{f.medidas ? `${f.certo} de ${f.medidas}` : "—"} <span className={s.tom} data-tom={tomDaFaixa(f)}>{PALAVRA_DO_TOM[tomDaFaixa(f)]}</span></td>
                    <td>{margem(f.antes.margem)} → {margem(f.depois.margem)}</td>
                    <td>{junto(`${reais(porDia(f.antes, f.antes.lucro))} → ${reais(porDia(f.depois, f.depois.lucro))}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <PorCampanha h={h} />
        <span className={s.regra}>Comparo os {REGRAS_ADS.dias} dias antes com os {REGRAS_ADS.dias} dias depois, só a venda direta do clique. Deu certo é a margem subir sem o lucro por dia cair.</span>
        {!antigas && <TrazerAntigas />}
        {erro && <span className={s.aviso}>{erro}</span>}
      </div>
    </div>
  );
}

/** O resultado ao lado de cada mudança da lista. */
export function ResultadoDaMudanca({ m }: { m: MudancaMedida }) {
  const r = resultadoDa(m);
  return (
    <div className={s.resultado}>
      <span className={s.tom} data-tom={r.tom}>{r.palavra}</span>
      {r.texto && <span>{junto(r.texto)}</span>}
    </div>
  );
}
