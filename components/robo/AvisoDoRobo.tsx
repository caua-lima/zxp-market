"use client";

import { useEffect } from "react";
import { hojeNaOperacao, somarDias } from "@/lib/domain/periodos";
import { REGRAS_ADS } from "@/lib/domain/robo/regras-ads";
import { resumoDaAnalise } from "@/lib/domain/robo/responder";
import { abrirRobo, lerCampanhas, useLeituraDoAds } from "./leitura";
import s from "./robo.module.css";

/** Os 5 dias que o robô olha, no formato do seletor da aba. */
export function periodoDoRobo() {
  const hoje = hojeNaOperacao();
  return { from: somarDias(hoje, -(REGRAS_ADS.dias - 1)), to: hoje };
}

/**
 * A sugestão no alto da aba Ads. Com a aba nos últimos 5 dias, o robô lê sozinho (a
 * consulta ao Mercado Livre é a mesma da aba, já em cache). Em outro período, só oferece.
 */
export default function AvisoDoRobo({ periodo, aoVerCincoDias }: { periodo: { from: string; to: string }; aoVerCincoDias: (p: { from: string; to: string }) => void }) {
  const { pronta, lendo, erro } = useLeituraDoAds(), cinco = periodoDoRobo();
  const nosCincoDias = periodo.from === cinco.from && periodo.to === cinco.to;
  useEffect(() => { if (nosCincoDias) void lerCampanhas(); }, [nosCincoDias]);

  if (!nosCincoDias) {
    return (
      <div className={s.faixa}>
        <span><b>Robô:</b> eu decido olhando os últimos {REGRAS_ADS.dias} dias.</span>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => { aoVerCincoDias(cinco); abrirRobo(); }}>Ver os últimos {REGRAS_ADS.dias} dias</button>
      </div>
    );
  }
  return (
    <div className={s.faixa} aria-live="polite">
      <span>{pronta ? <><b>Robô:</b> {resumoDaAnalise(pronta.analise)}</> : lendo ? <span className={s.pensando}>O robô está lendo os últimos {REGRAS_ADS.dias} dias…</span> : erro || "O robô ainda não leu os últimos dias."}</span>
      {pronta ? <button type="button" className="btn btn-sm btn-primary" onClick={() => abrirRobo()}>Ver o que fazer</button>
        : !lendo && <button type="button" className="btn btn-sm btn-ghost" onClick={() => void lerCampanhas(true)}>Tentar de novo</button>}
    </div>
  );
}
