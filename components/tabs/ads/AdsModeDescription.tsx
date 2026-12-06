"use client";

import type { Modo } from "./ads-types";

const DESCRICOES: Record<Modo, { titulo: string; resumo: string; texto: string }> = {
  pub: {
    titulo: "Publicidade direta",
    resumo: "Só vendas que vieram do clique no anúncio — mede a eficiência do anúncio (ROAS e ACOS).",
    texto: "Analisa apenas vendas atribuídas diretamente a cliques em anúncios. Use para avaliar eficiência do anúncio. Métrica de eficiência: ACOS (investido ÷ vendas diretas).",
  },
  geral: {
    titulo: "Geral",
    resumo: "Todas as vendas do item, ads + orgânico — mede o impacto do Ads no produto inteiro (TACOS).",
    texto: "Analisa todas as vendas do item no período (ads + orgânico) e mostra o impacto total do investimento em Ads. Use para avaliar a rentabilidade do produto como um todo. Métrica de eficiência: TACOS (investido ÷ vendas totais — quanto menor, mais o Ads se paga sozinho dentro do faturamento geral do item).",
  },
  log: {
    titulo: "Alterações de campanha",
    resumo: "Ajustes manuais registrados pela equipe, pra comparar mudança e resultado.",
    texto: "Registre ajustes manuais de orçamento, ROAS e estratégia para comparar mudança versus resultado. Alterações registradas pela equipe — não vem do Mercado Livre.",
  },
};

/** ACOS e TACOS são a mesma conta (investido ÷ vendas) sobre bases diferentes — explícito aqui pra não exigir que o usuário infira a diferença. */
export default function AdsModeDescription({ modo }: { modo: Modo }) {
  const d = DESCRICOES[modo];
  // Uma linha basta pra quem já conhece a tela; a explicação inteira fica
  // a um clique, sem empurrar os números pra baixo.
  return (
    <div className="ads-modo">
      <p className="ads-modo-resumo"><b>{d.titulo}:</b> {d.resumo}</p>
      <details className="ads-modo-detalhe">
        <summary>Como esta análise funciona</summary>
        <p>{d.texto}</p>
      </details>
    </div>
  );
}
