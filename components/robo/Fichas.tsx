"use client";

import type { ReactNode } from "react";
import type { AnaliseDeAds, DecisaoAds, GrupoDaDecisao } from "@/lib/domain/robo/regras-ads";
import s from "./robo.module.css";

/** A decisão de uma campanha: a ordem em destaque, o motivo com os números e a regra que decidiu. */
export function Ficha({ d, acoes }: { d: DecisaoAds; acoes?: ReactNode }) {
  return (
    <div className={s.ficha} data-grupo={d.grupo}>
      <span className={s.nome}>{d.nome}</span>
      <span className={s.ordem}>{d.titulo}</span>
      <span className={s.porque}>{d.porque}</span>
      {d.avisos.map((a) => <span key={a} className={s.aviso}>{a}</span>)}
      <span className={s.regra}>Regra: {d.regra}</span>
      {acoes && <div className={s.acoes}>{acoes}</div>}
    </div>
  );
}

const GRUPOS: { id: GrupoDaDecisao; titulo: string }[] = [
  { id: "mexer", titulo: "Mexer agora" }, { id: "esperar", titulo: "Esperar" }, { id: "conferir", titulo: "Conferir antes" }, { id: "deixar", titulo: "Não mexer" },
];

/** Os 5 dias inteiros, por grupo. Só o que pede ação vem aberto. */
export function ListaDeFichas({ analise, abertos, acoesDe }: { analise: AnaliseDeAds; abertos: readonly GrupoDaDecisao[]; acoesDe?: (d: DecisaoAds) => ReactNode }) {
  return (
    <div className={s.bloco}>
      {GRUPOS.filter((g) => analise.porGrupo[g.id].length > 0).map((g) => (
        <details key={g.id} className={s.grupo} open={abertos.includes(g.id)}>
          <summary><span>{g.titulo} ({analise.porGrupo[g.id].length})</span></summary>
          <div className={s.dentro}>{analise.porGrupo[g.id].map((d) => <Ficha key={d.id} d={d} acoes={acoesDe?.(d)} />)}</div>
        </details>
      ))}
    </div>
  );
}
