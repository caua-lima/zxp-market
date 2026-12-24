"use client";

import { SimboloDaMarca } from "@/components/Marca";

/**
 * O nome dos apps de equipe (ZXP Tarefas, Etiquetas, Atendimento) no topo:
 * o símbolo da marca da tela (VX para a operação, neutro para outra empresa)
 * e o nome do produto em texto — o "ZXP" é o nome do produto, não um logo.
 */
export default function NomeDoApp({ app }: { app: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 900, letterSpacing: ".02em", minWidth: 0 }}>
      <SimboloDaMarca largura={30} />
      <span style={{ whiteSpace: "nowrap" }}>ZXP <span style={{ color: "var(--link)" }}>{app}</span></span>
    </div>
  );
}
