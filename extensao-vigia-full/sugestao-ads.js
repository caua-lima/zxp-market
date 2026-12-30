/**
 * As contas da tela de campanhas (campanhas-ads.js). Puro, sem tela e sem chrome.*:
 * testado em lib/domain/sugestao-ads-extensao.test.ts.
 */

/** O número da campanha, no link do nome dela: ".../campaigns/7469663/dashboard". */
export function idDaCampanha(endereco) {
  const m = /\/campaigns\/(\d+)(?:[/?#]|$)/.exec(String(endereco || ""));
  return m ? m[1] : null;
}

/** "18.9x" → 18,9 · "14,51x" → 14,51 · "R$ 1.200,50" → 1200,5. Sem número, null. */
export function lerValor(texto) {
  const t = String(texto || ""), m = /\d[\d.,]*/.exec(t);
  if (!m) return null;
  // No ROAS o ML usa ponto ou vírgula pra casa decimal; no dinheiro, ponto é milhar.
  const limpo = /R\$/.test(t) ? m[0].replace(/\./g, "").replace(",", ".") : m[0].replace(",", ".");
  const v = parseFloat(limpo);
  return Number.isFinite(v) ? v : null;
}

const igual = (a, b) => Math.abs(a - b) < 0.006;

/**
 * Como está a sugestão perto do que a tela mostra agora:
 * "fazer" · "feito" (já está no valor novo) · "mudou" (alguém pôs outro valor depois da leitura)
 * · "so_texto" (não é troca de número: esperar, não mexer, voltar ao preço cheio).
 */
export function situacaoDa(sugestao, naTela) {
  if (!sugestao || sugestao.campo == null) return "so_texto";
  if (naTela == null || igual(naTela, sugestao.de)) return "fazer";
  return igual(naTela, sugestao.para) ? "feito" : "mudou";
}

/** O valor como a pessoa vai digitar: 18,4 · R$ 45. */
export function valorNovo(campo, v) {
  return campo === "roas"
    ? v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })
    : `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** Quantas faltam fazer nesta página e nas outras: a lista do ML vem de 10 em 10. */
export function ondeFaltam(campanhas, situacoes) {
  const mexer = Object.keys(campanhas).filter((id) => campanhas[id].grupo === "mexer");
  const aqui = mexer.filter((id) => situacoes[id] === "fazer" || situacoes[id] === "so_texto").length;
  const fora = mexer.filter((id) => !(id in situacoes)).length;
  if (!aqui && !fora) return "Nada para fazer agora.";
  return [aqui ? `Nesta página: ${aqui} para fazer.` : "Nesta página: nada para fazer.", fora ? `Fora dela: ${fora}.` : ""].filter(Boolean).join(" ");
}
