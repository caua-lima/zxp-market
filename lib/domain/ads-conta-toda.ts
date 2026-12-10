/**
 * A visão "Conta toda" da aba Ads: o mesmo investimento em Ads comparado ao
 * faturamento da CONTA inteira, e não só ao dos itens anunciados.
 *
 * A aba olha, por padrão, só os itens que estão em campanha. Anúncio fora de
 * campanha também vende, e a pergunta "quanto do meu faturamento total vai pro
 * Ads?" pede o denominador da conta. O investimento é o mesmo nas duas visões;
 * muda só o que se compara com ele.
 */
export type ContaDoPeriodo = { receita: number; unidades: number; lucroAntesAds: number; itens: number };

export type VisaoContaToda = {
  investimento: number;
  receita: number;
  lucroAntesAds: number;
  lucroAposAds: number;
  /** Investido ÷ faturamento da conta, em %. */
  tacos: number;
  /** Faturamento da conta ÷ investido. */
  roas: number;
  margem: number | null;
  unidades: number;
  itens: number;
};

export function visaoDaContaToda(investimento: number, conta: ContaDoPeriodo): VisaoContaToda {
  const receita = Math.max(0, Number(conta.receita) || 0);
  const inv = Math.max(0, Number(investimento) || 0);
  const lucroAntesAds = Number(conta.lucroAntesAds) || 0;
  const lucroAposAds = lucroAntesAds - inv;
  return {
    investimento: inv,
    receita,
    lucroAntesAds,
    lucroAposAds,
    tacos: receita > 0 ? (inv / receita) * 100 : 0,
    roas: inv > 0 ? receita / inv : 0,
    margem: receita > 0 ? (lucroAposAds / receita) * 100 : null,
    unidades: Number(conta.unidades) || 0,
    itens: Number(conta.itens) || 0,
  };
}
