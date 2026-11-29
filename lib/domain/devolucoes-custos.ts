/**
 * DEVOLUÇÕES, CANCELAMENTOS E REEMBOLSOS — o que cada um é e quanto custou.
 *
 * Pedido do dono (29/11/2026): separar cancelamento (o comprador nem recebeu),
 * devolução (de fato devolveu) e separação de pacote (não é nada disso), saber
 * se cada um foi 0 a 0 ou custou, e pôr isso certo no DRE.
 *
 * ─── DE ONDE VEM O DINHEIRO (medido em 29/11/2026) ──────────────────────
 *
 *  · Mercado Pago, pagamento do pedido: valor, cada ENCARGO e quanto dele foi
 *    devolvido, e cada REEMBOLSO com quem pagou (`status_detail`):
 *      - bpp_covered  → o ML pagou o comprador; o dinheiro da venda fica;
 *      - *_refunded   → saiu da sua venda.
 *  · Reclamação: se houve envio de devolução, `charges/return-cost` é o frete
 *    de volta — o MESMO valor da fatura do ML ("Tarifa de devolução", CXDED):
 *    R$ 31,50 e R$ 4,47 nos pedidos 2000019449079746 / …090092. Sem envio de
 *    devolução, esse campo é só uma cotação e NÃO conta.
 *
 * Puro e autossuficiente (sem `@/`).
 */

export type Categoria =
  /** Cancelada antes de sair: o produto nunca foi. */
  | "cancelamento"
  /** Saiu, não foi entregue e volta. */
  | "nao_entregue"
  /** O comprador devolveu (há envio de volta). */
  | "devolucao"
  /** Devolveram parte do dinheiro e o comprador ficou com o produto. */
  | "reembolso_parcial"
  /** Devolveram o dinheiro e o produto não voltou, saindo da sua venda. */
  | "reembolso_sem_devolucao"
  /** O ML pagou o comprador: o dinheiro da venda ficou com você. */
  | "coberta_ml"
  /** Reclamação ainda sem decisão. */
  | "em_aberto"
  /** Reclamação encerrada sem mexer no dinheiro. */
  | "sem_efeito";

export const ROTULO_DA_CATEGORIA: Record<Categoria, string> = {
  cancelamento: "Cancelamento (não saiu)",
  nao_entregue: "Não entregue (voltou)",
  devolucao: "Devolução",
  reembolso_parcial: "Reembolso parcial",
  reembolso_sem_devolucao: "Reembolso sem o produto voltar",
  coberta_ml: "Coberta pelo ML",
  em_aberto: "Reclamação em aberto",
  sem_efeito: "Reclamação sem efeito",
};

export type Encargo = { nome: string; valor: number; devolvido: number };
export type Reembolso = { valor: number; detalhe: string };
export type Pagamento = { status: string; valor: number; encargos: Encargo[]; reembolsos: Reembolso[] };

export type Dinheiro = {
  vendido: number;
  /** Reembolsado ao comprador saindo da SUA venda. */
  reembolsadoDeVoce: number;
  /** Reembolsado pelo ML (cobertura). */
  cobertoPeloML: number;
  /** Tarifas e fretes que NÃO voltaram. */
  encargosRetidos: number;
  encargosDevolvidos: number;
  /** Frete de ida que ficou com você (parte dos encargos retidos). */
  freteRetido: number;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function somarDinheiro(pagamentos: readonly Pagamento[]): Dinheiro {
  const d: Dinheiro = { vendido: 0, reembolsadoDeVoce: 0, cobertoPeloML: 0, encargosRetidos: 0, encargosDevolvidos: 0, freteRetido: 0 };
  for (const p of pagamentos) {
    // Pagamento recusado/cancelado nunca foi dinheiro.
    if (["rejected", "cancelled", "pending", "in_process"].includes(p.status)) continue;
    d.vendido += p.valor;
    /**
     * O reembolso inclui o FRETE QUE O COMPRADOR PAGOU por fora da sua venda
     * (envio por conta do comprador): venda de R$ 76,19 reembolsada em
     * R$ 83,18. Esse excedente nunca foi seu — o que sai de você é no máximo o
     * valor do pagamento.
     */
    let deVoce = 0;
    let doMl = 0;
    for (const r of p.reembolsos) {
      if (r.detalhe === "bpp_covered") doMl += r.valor;
      else deVoce += r.valor;
    }
    deVoce = Math.min(deVoce, p.valor);
    d.reembolsadoDeVoce += deVoce;
    d.cobertoPeloML += Math.min(doMl, p.valor);
    for (const e of p.encargos) {
      const retido = Math.max(e.valor - e.devolvido, 0);
      d.encargosRetidos += retido;
      d.encargosDevolvidos += Math.min(e.devolvido, e.valor);
      if (/^shp_/i.test(e.nome)) d.freteRetido += retido;
    }
  }
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, r2(v as number)])) as Dinheiro;
}

export type Fatos = {
  statusDoPedido: string;
  motivoCancelamento?: string | null;
  /** shipping_status do pedido. */
  envio?: string | null;
  reclamacao?: { tipo: string; status: string; resolucao?: string | null } | null;
  /** Há envio de devolução (return) criado na reclamação. */
  temEnvioDeVolta: boolean;
  dinheiro: Dinheiro;
};

const SAIU = new Set(["shipped", "delivered", "not_delivered"]);

/** `null` = não é caso nenhum (separação de pacote, venda normal). */
export function classificar(f: Fatos): Categoria | null {
  if (String(f.motivoCancelamento ?? "") === "pack_splitted") return null;
  const cancelado = f.statusDoPedido === "cancelled";
  const claim = f.reclamacao ?? null;
  const d = f.dinheiro;
  if (f.temEnvioDeVolta && (d.reembolsadoDeVoce > 0 || d.cobertoPeloML > 0 || cancelado)) return "devolucao";
  if (claim && claim.status !== "closed") return "em_aberto";
  if (d.cobertoPeloML > 0 && d.reembolsadoDeVoce === 0) return "coberta_ml";
  if (cancelado) {
    if (String(f.motivoCancelamento ?? "") === "shipment_not_delivered" || f.envio === "not_delivered") return "nao_entregue";
    if (!SAIU.has(String(f.envio ?? ""))) return "cancelamento";
    return d.reembolsadoDeVoce > 0 ? "reembolso_sem_devolucao" : "cancelamento";
  }
  if (d.reembolsadoDeVoce > 0) {
    return d.reembolsadoDeVoce < d.vendido - 0.005 ? "reembolso_parcial" : "reembolso_sem_devolucao";
  }
  return claim ? "sem_efeito" : null;
}

/** O produto voltou (ou volta) pra você? Sem isso, o custo dele é perda. */
export function produtoPerdido(categoria: Categoria, avariado: boolean): boolean {
  if (categoria === "devolucao" || categoria === "nao_entregue") return avariado;
  return categoria === "reembolso_sem_devolucao" || categoria === "coberta_ml";
}

export type Resultado = {
  /** Quanto este caso tirou do seu bolso em frete/tarifa (sem contar o produto). */
  custoDeFreteETarifa: number;
  /** Custo do produto perdido (não voltou ou voltou avariado). */
  custoDoProduto: number;
  /**
   * O que o DRE precisa somar ao lucro por causa deste caso (negativo = perda).
   * Depende de o DRE já contar ou não a venda:
   *  · venda FORA do DRE (cancelada/devolvida): entra o que de fato sobrou de
   *    dinheiro, menos o produto perdido;
   *  · venda DENTRO do DRE (reembolso parcial, reclamação com pedido pago):
   *    o DRE já tem receita, tarifas e produto — falta tirar o que você
   *    devolveu (descontadas as tarifas que voltaram) e o frete de volta.
   */
  ajusteNoDre: number;
};

/** Dinheiro já gravado antes da regra do frete do comprador: aplica o mesmo teto na leitura. */
export function limitarAoVendido(d: Dinheiro): Dinheiro {
  return d.reembolsadoDeVoce > d.vendido ? { ...d, reembolsadoDeVoce: d.vendido } : d;
}

export function resultadoDoCaso(e: {
  categoria: Categoria; dinheiro: Dinheiro; freteDeVolta: number; cmv: number; avariado: boolean; vendaContadaNoDre: boolean;
}): Resultado {
  const { dinheiro: d } = e;
  if (e.categoria === "cancelamento" && d.vendido === 0) return { custoDeFreteETarifa: 0, custoDoProduto: 0, ajusteNoDre: 0 };
  const perdido = produtoPerdido(e.categoria, e.avariado) ? e.cmv : 0;
  const sobrou = d.vendido - d.reembolsadoDeVoce - d.encargosRetidos - e.freteDeVolta;

  if (e.vendaContadaNoDre) {
    // Reclamação em aberto ou sem efeito: nada a ajustar ainda.
    if (e.categoria === "em_aberto" || e.categoria === "sem_efeito") return { custoDeFreteETarifa: 0, custoDoProduto: 0, ajusteNoDre: 0 };
    const devolvidoLiquido = d.reembolsadoDeVoce - d.encargosDevolvidos;
    return {
      custoDeFreteETarifa: r2(e.freteDeVolta),
      // O DRE já tem o custo do produto desta venda.
      custoDoProduto: r2(perdido),
      ajusteNoDre: r2(-devolvidoLiquido - e.freteDeVolta),
    };
  }
  // Com o dinheiro da venda mantido, o "custo" é só o que passou do recebido.
  const custoFrete = sobrou < 0 ? -sobrou : 0;
  return { custoDeFreteETarifa: r2(custoFrete), custoDoProduto: r2(perdido), ajusteNoDre: r2(sobrou - perdido) };
}

export type CasoResumivel = { categoria: Categoria; canal: "full" | "agencias"; unidades: number; custoDeFreteETarifa: number; custoDoProduto: number; ajusteNoDre: number; reembolsadoDeVoce: number; cobertoPeloML: number };

export type Resumo = {
  porCategoria: { categoria: Categoria; casos: number; unidades: number; custo: number; ajusteNoDre: number }[];
  devolucoes: number;
  /** Devoluções ÷ pedidos que chegaram ao comprador. null sem base. */
  taxaDeDevolucao: number | null;
  /** Cancelamentos (nem saíram) ÷ pedidos do período. */
  taxaDeCancelamento: number | null;
  custoTotal: number;
  ajusteNoDre: number;
  full: { devolucoes: number; custo: number };
  agencias: { devolucoes: number; custo: number };
};

export function resumir(casos: readonly CasoResumivel[], base: { entregues: number; pedidos: number }): Resumo {
  const ordem = Object.keys(ROTULO_DA_CATEGORIA) as Categoria[];
  const custoDe = (c: CasoResumivel) => c.custoDeFreteETarifa + c.custoDoProduto;
  const porCategoria = ordem.map((categoria) => {
    const l = casos.filter((c) => c.categoria === categoria);
    return { categoria, casos: l.length, unidades: l.reduce((s, c) => s + c.unidades, 0), custo: r2(l.reduce((s, c) => s + custoDe(c), 0)), ajusteNoDre: r2(l.reduce((s, c) => s + c.ajusteNoDre, 0)) };
  }).filter((x) => x.casos > 0);
  const devolucoes = casos.filter((c) => c.categoria === "devolucao").length;
  const cancel = casos.filter((c) => c.categoria === "cancelamento").length;
  const canal = (k: "full" | "agencias") => {
    const l = casos.filter((c) => c.canal === k);
    return { devolucoes: l.filter((c) => c.categoria === "devolucao").length, custo: r2(l.reduce((s, c) => s + custoDe(c), 0)) };
  };
  return {
    porCategoria,
    devolucoes,
    taxaDeDevolucao: base.entregues > 0 ? (devolucoes / base.entregues) * 100 : null,
    taxaDeCancelamento: base.pedidos > 0 ? (cancel / base.pedidos) * 100 : null,
    custoTotal: r2(casos.reduce((s, c) => s + custoDe(c), 0)),
    ajusteNoDre: r2(casos.reduce((s, c) => s + c.ajusteNoDre, 0)),
    full: canal("full"),
    agencias: canal("agencias"),
  };
}
