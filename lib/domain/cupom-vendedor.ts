/**
 * Cupom cobrado do VENDEDOR numa venda.
 *
 * Ele não aparece no pedido do Mercado Livre (preço cheio, tarifa sobre o
 * preço cheio, frete à parte). Só existe nas cobranças do pagamento no Mercado
 * Pago, como um encargo do tipo "coupon" saindo da conta do vendedor
 * (`coupon_fee`). Medido em 29/11/2026: 18 de 71 pedidos tinham R$ 5,00 que o
 * app não descontava — preço, tarifa e frete batiam em todos os 71.
 *
 * Puro e autossuficiente (sem `@/`).
 */
export type EncargoDoPagamento = {
  type?: string;
  accounts?: { from?: string };
  amounts?: { original?: number; refunded?: number };
};

const centavos = (n: number) => Math.round(n * 100) / 100;

export function cupomDoPagamento(encargos: readonly EncargoDoPagamento[] | null | undefined): number {
  let soma = 0;
  for (const c of encargos ?? []) {
    // "collector" é o vendedor. O mesmo cupom aparece também como desconto do
    // ML pro comprador (from "ml"), que não é custo seu.
    if (c?.type !== "coupon" || c.accounts?.from !== "collector") continue;
    soma += Math.max(Number(c.amounts?.original ?? 0) - Number(c.amounts?.refunded ?? 0), 0);
  }
  return centavos(soma);
}

/** A fatia do cupom de um pedido que cabe a um item, pelo valor dele. */
export function cupomDoItem(cupomDoPedido: number, valorDoItem: number, valorDoPedido: number): number {
  if (!(cupomDoPedido > 0) || !(valorDoPedido > 0)) return 0;
  return cupomDoPedido * (valorDoItem / valorDoPedido);
}
