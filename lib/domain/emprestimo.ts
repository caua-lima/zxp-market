/**
 * Empréstimo de parcela fixa (tabela Price): quanto de cada parcela é JURO.
 *
 * Só o juro é despesa. O resto devolve dinheiro que já tinha entrado: sai do
 * caixa, mas não é prejuízo. Lançar a parcela inteira na DRE esconderia lucro;
 * não lançar nada esconderia o custo do dinheiro.
 *
 * Puro e autossuficiente (sem `@/`).
 */

export type Emprestimo = {
  /** Quanto caiu na conta. */
  valor: number;
  parcela: number;
  parcelas: number;
  /** AAAA-MM-DD da primeira parcela. */
  primeira: string;
};

export type ParcelaPrice = { numero: number; mes: string; juros: number; principal: number; saldo: number };

const centavo = (n: number) => Math.round(n * 100) / 100;

export const emprestimoValido = (e: Emprestimo | null | undefined): e is Emprestimo =>
  Boolean(e && e.valor > 0 && e.parcela > 0 && Number.isInteger(e.parcelas) && e.parcelas > 0 && e.parcelas <= 120
    && e.parcela * e.parcelas >= e.valor && /^\d{4}-\d{2}-\d{2}$/.test(e.primeira));

/** A taxa mensal embutida (0,0388 = 3,88%), por bisseção. */
export function taxaMensal(e: Emprestimo): number {
  const presente = (i: number) => (i === 0 ? e.parcela * e.parcelas : (e.parcela * (1 - (1 + i) ** -e.parcelas)) / i);
  let lo = 0, hi = 1;
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    if (presente(mid) > e.valor) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function tabelaPrice(e: Emprestimo): ParcelaPrice[] {
  const i = taxaMensal(e);
  const [ano, mes] = e.primeira.split("-").map(Number);
  let saldo = e.valor;
  return Array.from({ length: e.parcelas }, (_, k) => {
    const juros = saldo * i;
    const principal = e.parcela - juros;
    saldo = Math.max(saldo - principal, 0);
    const d = new Date(Date.UTC(ano, mes - 1 + k, 1));
    return {
      numero: k + 1,
      mes: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      juros: centavo(juros), principal: centavo(principal), saldo: centavo(saldo),
    };
  });
}

/** Juros e devolução do principal das parcelas que vencem nesses meses. */
export function parcelasNosMeses(e: Emprestimo | null | undefined, meses: readonly string[]): { juros: number; principal: number; numeros: number[] } {
  if (!emprestimoValido(e)) return { juros: 0, principal: 0, numeros: [] };
  const dentro = tabelaPrice(e).filter((p) => meses.includes(p.mes));
  return {
    juros: centavo(dentro.reduce((s, p) => s + p.juros, 0)),
    principal: centavo(dentro.reduce((s, p) => s + p.principal, 0)),
    numeros: dentro.map((p) => p.numero),
  };
}
