"use client";

import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip, type TooltipItem } from "chart.js";
import { Bar } from "react-chartjs-2";
import { fmtBRL } from "@/lib/domain/calc";
import { melhorHora, type HoraDeVendas } from "@/lib/domain/vendas-por-hora";
import { GRAFICO } from "@/lib/tema-graficos";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

const vazio = { height: 260, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: ".85rem" } as const;

/** O dia hora a hora, no lugar do gráfico por dia, que com um dia só virava um ponto solto. */
export default function VendasPorHora({ horas, loading, onVerDia }: { horas: readonly HoraDeVendas[]; loading?: boolean; onVerDia?: () => void }) {
  const melhor = melhorHora(horas);
  if (loading) return <div style={vazio}>Carregando as vendas do dia…</div>;
  if (!melhor) return <div style={vazio}>Sem vendas neste dia.</div>;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <span style={{ fontSize: ".85rem", color: "var(--text)" }}>A hora que mais vendeu: <b>{melhor.hora}h</b>, com <b>{fmtBRL(melhor.valor)}</b></span>
        {onVerDia && <button type="button" className="btn btn-ghost btn-sm" onClick={onVerDia}>Ver os pedidos do dia</button>}
      </div>
      <div style={{ height: 260, position: "relative" }}>
        <Bar
          role="img"
          aria-label={`Vendas por hora: ${horas.map((h, i) => (h.valor > 0 ? `${i}h ${fmtBRL(h.valor)}` : "")).filter(Boolean).join(", ")}`}
          data={{
            labels: horas.map((_, i) => `${i}h`),
            datasets: [{ label: "Faturamento líquido", data: horas.map((h) => h.valor), backgroundColor: GRAFICO.serie, borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 26, categoryPercentage: 0.86 }],
          }}
          options={{
            responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
            plugins: {
              legend: { display: false },
              tooltip: {
                backgroundColor: GRAFICO.tooltipFundo, borderColor: GRAFICO.tooltipBorda, borderWidth: 1, titleColor: GRAFICO.tooltipTitulo, bodyColor: GRAFICO.tooltipTexto, padding: 10, displayColors: false,
                callbacks: {
                  title: (i: TooltipItem<"bar">[]) => (i[0] ? `Das ${i[0].dataIndex}h às ${i[0].dataIndex}h59` : ""),
                  label: (c: TooltipItem<"bar">) => { const h = horas[c.dataIndex]; return `${fmtBRL(h.valor)} em ${h.vendas} venda${h.vendas === 1 ? "" : "s"}`; },
                },
              },
            },
            scales: {
              x: { ticks: { color: GRAFICO.eixo, font: { size: 10 } }, grid: { display: false } },
              y: { beginAtZero: true, ticks: { color: GRAFICO.eixo, font: { size: 10 }, callback: (v) => `R$ ${Number(v).toLocaleString("pt-BR")}` }, grid: { color: GRAFICO.grade } },
            },
          }}
        />
      </div>
    </div>
  );
}
