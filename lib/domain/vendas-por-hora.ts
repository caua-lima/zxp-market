import { paraBR } from "./tempo";

/** O faturamento líquido de UM dia, hora a hora, no relógio de Brasília. */
export type HoraDeVendas = { valor: number; vendas: number };

const centavos = (v: number) => Math.round(v * 100) / 100;

/**
 * As 24 horas do dia. `compra` junta os pedidos do mesmo pacote: o comprador fez uma venda só,
 * e ela conta uma vez, na hora do primeiro pedido.
 */
export function vendasPorHora(pedidos: readonly { em: string; valor: number; compra: string }[]): HoraDeVendas[] {
  const horas: HoraDeVendas[] = Array.from({ length: 24 }, () => ({ valor: 0, vendas: 0 }));
  const daCompra = new Map<string, number>();
  for (const p of pedidos) {
    const h = paraBR(p.em)?.horaNum;
    if (h == null || !horas[h]) continue;
    horas[h].valor = centavos(horas[h].valor + p.valor);
    daCompra.set(p.compra, Math.min(daCompra.get(p.compra) ?? 24, h));
  }
  for (const h of daCompra.values()) horas[h].vendas++;
  return horas;
}

/** O balcão entra na mesma conta: as duas listas somadas hora a hora. */
export const somarHoras = (a: readonly HoraDeVendas[], b: readonly HoraDeVendas[]): HoraDeVendas[] =>
  a.map((x, i) => ({ valor: centavos(x.valor + (b[i]?.valor ?? 0)), vendas: x.vendas + (b[i]?.vendas ?? 0) }));

/** A hora que mais vendeu. `null` = o dia não teve venda. */
export function melhorHora(horas: readonly HoraDeVendas[]): { hora: number; valor: number } | null {
  const valor = Math.max(0, ...horas.map((h) => h.valor));
  return valor > 0 ? { hora: horas.findIndex((h) => h.valor === valor), valor } : null;
}
