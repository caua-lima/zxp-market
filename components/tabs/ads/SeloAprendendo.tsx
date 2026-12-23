"use client";

import { DIAS_DE_APRENDIZADO, type Aprendizado } from "@/lib/domain/ads-aprendizado";

const dataHora = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const data = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

/**
 * "Aprendendo · 5 dias" — o mesmo selo do painel do ML, ao lado do nome da
 * campanha (lib/domain/ads-aprendizado.ts). Pedido do dono (23/12/2026): na
 * própria campanha, sem painel à parte.
 */
export function SeloAprendendo({ a }: { a: Aprendizado }) {
  return (
    <span
      title={`Alterada em ${dataHora(a.alteradaEm)}. O Mercado Livre leva ${DIAS_DE_APRENDIZADO} dias pra estabilizar: até ${data(a.estabilizaEm)} os números oscilam e não valem pra decidir.`}
      style={{
        marginLeft: 6, fontSize: ".72rem", fontWeight: 700, whiteSpace: "nowrap", cursor: "help",
        color: "var(--aprendendo)", background: "var(--aprendendo-soft)", borderRadius: 999, padding: "1px 8px",
      }}
    >
      ◷ Aprendendo · {a.diasRestantes} dia{a.diasRestantes === 1 ? "" : "s"}
    </span>
  );
}
