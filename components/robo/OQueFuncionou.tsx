"use client";

import { useEffect } from "react";
import { lerHistorico, useHistorico } from "./historico";

/** O que cada mudança de campanha fez, medido no diário do Ads. Só Master: mostra margem. */
export default function OQueFuncionou() {
  const { h, faltam, lendo, erro } = useHistorico();
  useEffect(() => { void lerHistorico(); }, []);
  const guardados = h ? Object.keys(h.dias).length : 0;
  return (
    <div className="panel" aria-live="polite">
      <div className="panel-head" style={{ marginBottom: 6 }}>
        <span className="panel-title">O que funcionou</span>
        <span className="panel-sub">{guardados ? `${guardados} dias guardados` : ""}</span>
      </div>
      <div style={{ color: "var(--muted)", fontSize: ".86rem" }}>
        {erro || (lendo ? (faltam ? `Lendo o histórico no Mercado Livre. Faltam ${faltam} dias…` : "Lendo o histórico…") : "Histórico em dia.")}
      </div>
    </div>
  );
}
