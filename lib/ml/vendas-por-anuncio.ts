import "server-only";
import { registrarSkus } from "@/lib/domain/indice-sku";
import { devolucaoConcluida, ehDevolucao } from "@/lib/domain/devolucao-estado";
import { cupomDoItem } from "@/lib/domain/cupom-vendedor";
import { classificarVenda, detectarPedidosSubstituidos } from "@/lib/domain/venda-status";
import { diaBRDe } from "@/lib/domain/periodo-br";
import { custoNaData, impostoNaData, type CustoFaixa, type ImpostoFaixa } from "@/lib/domain/types";
import { ratearFretePorPedido } from "@/lib/domain/frete-pacote";
import { inicioDaBusca, maiorTexto } from "@/lib/ml/orders";

/**
 * Venda e lucro antes do Ads de cada anúncio, a partir dos pedidos. É a conta da aba Ads, e
 * mora aqui porque o histórico do robô (lib/ml/ads-diario.ts) precisa da MESMA conta, só que
 * dia a dia: duas versões dariam duas margens para a mesma campanha.
 */

export type ProdutoData = {
  /**
   * ─── O CUSTO DE HOJE APLICADO NA VENDA DE MARÇO ──────────────────────
   *
   * Era `custo: number` e `imposto: number` — os valores de HOJE, lidos uma
   * vez e aplicados a toda venda do período, de qualquer data.
   *
   * Quem comprou mais barato em março aparecia com a margem de hoje. Pior:
   * ajustar o custo médio de um produto reescrevia o lucro de meses já
   * fechados nesta aba, e só nesta — `order-finance` (usado pela
   * notificação de venda) e a rota de métricas (Dashboard e DRE) já
   * respeitavam a data da venda via `custoNaData`/`impostoNaData`.
   *
   * Ou seja: as duas telas mostravam margens diferentes pro MESMO pedido, e
   * a diferença aparecia só depois de alguém mexer no cadastro.
   *
   * Agora as faixas de vigência vêm inteiras, e a alíquota e o custo são os
   * que valiam no dia do pedido — a mesma definição que o resto do app usa.
   */
  custoMedio: number;
  custoMedioFaixas?: CustoFaixa[];
  imposto: number | string;
  impostoFaixas?: ImpostoFaixa[];
  /**
   * Id do produto no Estoque. Existe pra agrupar as vendas por PRODUTO, e não
   * só por anúncio: um produto costuma ter várias listagens, e a venda que o
   * ML atribui ao anúncio X frequentemente é registrada no anúncio Y do mesmo
   * produto (catálogo, variação, listagem antiga).
   */
  produtoId: string;
};
type OrderItem = { sku?: string; item_id?: string; quantity?: number; unit_price?: number; sale_fee?: number };
export const normSku = (s: string) => s.trim().toLowerCase();
export const normId = (s: string) => s.trim().toUpperCase().replace(/^MLB/, "");

export type VendaItem = {
  receita: number; unidades: number; cmv: number; imposto: number; taxaML: number; envio: number;
  /**
   * Alguma unidade vendida não tem produto vinculado no Estoque, então o CMV
   * e o imposto dela são DESCONHECIDOS.
   *
   * Antes o custo ausente entrava como zero (`prod?.custo ?? 0`), e o anúncio
   * aparecia com margem perto de 100% — o melhor investimento da tela, por
   * falta de dado. Medido na conta: 5 anúncios sem vínculo, R$ 1.975,13 em 60
   * dias, 5,3% do faturamento.
   *
   * O Dashboard (app/api/ml/metrics) e a aba de Pedidos já tratavam isso
   * certo, com `if (produto)` — só esta rota divergia, e por isso o "lucro
   * antes de ads" daqui não batia com o da tela principal.
   */
  semCusto: boolean;
};

/** Um item vendido que vale, com tudo o que ele custou. `produtoId` null = sem vínculo no Estoque: custo e imposto desconhecidos. */
export type ItemVendido = { dia: string; mlb: string; produtoId: string | null; /** A parte de `taxaML` que é cupom da loja, e não tarifa. */ cupom: number } & Omit<VendaItem, "semCusto">;

/**
 * Os itens vendidos de verdade, um a um, a partir dos MESMOS pedidos que o
 * dashboard usa (ao vivo do ML). Exclui cancelados e devolvidos, igual ao lucro
 * do dashboard — assim "vendas totais" e "lucro" batem com a tela principal.
 */
export function itensVendidos(
  orders: FirebaseFirestore.DocumentData[],
  porMlb: Map<string, ProdutoData>, porSku: Map<string, ProdutoData>,
  cancelIds: Set<string>, devolIds: Set<string>,
): ItemVendido[] {
  const vendidos: ItemVendido[] = [];
  // Separação de envio: o ML cancela o pedido e cria outros no mesmo pacote.
  // Sem isto o item apareceria com a receita contada duas vezes aqui.
  const substituidos = detectarPedidosSubstituidos(
    orders.map((o) => ({
      orderId: String(o.order_id ?? ""),
      packId: o.pack_id as string | null | undefined,
      status: o.status,
      motivoCancelamento: (o.motivo_cancelamento as string | null | undefined) ?? null,
      // Comprador + dia + itens: a 2ª regra de detectarPedidosSubstituidos,
      // que pega a separação de envio quando o ML não reaproveita o pack_id.
      buyerId: (o.buyer_id as string | null | undefined) ?? null,
      dia: diaBRDe(String(o.date_created ?? "")),
      itens: ((o.items as OrderItem[]) ?? []).map((it) => ({
        itemId: String(it.item_id ?? ""),
        qty: Number(it.quantity ?? 1),
      })),
    })),
  );
  // Mesmo rateio do Dashboard: o frete e do ENVIO, e um pacote tem um envio
  // so — sem isto o custo do anuncio saia inflado e o ROAS, pessimista.
  const rateio = ratearFretePorPedido(
    orders.map((o) => ({
      orderId: String(o.order_id ?? ""),
      packId: o.pack_id as string | null | undefined,
      shippingId: o.shipping_id as string | null | undefined,
      shippingCost: Number(o.shipping_cost ?? 0),
      unidades: ((o.items as OrderItem[]) ?? []).reduce((s, it) => s + Number(it.quantity ?? 1), 0),
    })),
  );

  for (const o of orders) {
    const oid = String(o.order_id ?? "");
    /**
     * MESMA regra do Dashboard (lib/domain/venda-status.ts): o status ao vivo
     * manda sobre o cache de `ml_returns`. Antes esta rota repetia a condição
     * à mão, então uma venda "resgatada" contava no Dashboard e continuava
     * fora daqui — e o ROAS saía calculado sobre uma receita menor.
     */
    if (classificarVenda({
      status: o.status,
      noCacheDeCancelados: cancelIds.has(oid),
      temDevolucaoConcluida: devolIds.has(oid),
      substituidoNoPacote: substituidos.has(oid),
    }).classe !== "valida") continue;
    /**
     * O dia da venda, em horário de Brasília — é a chave que escolhe qual
     * faixa de custo e de imposto valia. `diaBRDe` é a mesma função que a
     * rota de métricas usa; converter aqui de outro jeito produziria uma
     * divergência de um dia nas viradas de mês.
     */
    const diaPedido = diaBRDe(String(o.date_created ?? ""));
    const items = (o.items as OrderItem[]) ?? [];
    const totalUnits = items.reduce((s, it) => s + Number(it.quantity ?? 1), 0);
    const envioPerUnit = totalUnits > 0 ? (rateio.porPedido.get(oid) ?? 0) / totalUnits : 0;
    const brutoDoPedido = items.reduce((s, it) => s + Number(it.unit_price ?? 0) * Number(it.quantity ?? 1), 0);
    for (const it of items) {
      const id = String(it.item_id ?? "").trim().toUpperCase();
      if (!id) continue;
      const qty = Number(it.quantity ?? 1);
      const receita = Number(it.unit_price ?? 0) * qty;
      const prod = porMlb.get(normId(id)) ?? porSku.get(normSku(String(it.sku ?? ""))), cupom = cupomDoItem(Number(o.cupom_vendedor ?? 0), receita, brutoDoPedido);
      vendidos.push({
        dia: diaPedido, mlb: id, produtoId: prod?.produtoId ?? null, receita, unidades: qty, cupom,
        // Tarifa de venda + a fatia do cupom cobrado do vendedor.
        taxaML: Number(it.sale_fee ?? 0) * qty + cupom,
        envio: envioPerUnit * qty,
        // Custo e alíquota VIGENTES NO DIA DA VENDA, não os de hoje. Sem vínculo no
        // Estoque o custo é desconhecido: fica zero aqui e `produtoId` null avisa.
        cmv: prod ? custoNaData(prod, diaPedido) * qty : 0,
        imposto: prod ? receita * (impostoNaData(prod, diaPedido) / 100) : 0,
      });
    }
  }
  return vendidos;
}

const nada = (): VendaItem => ({ receita: 0, unidades: 0, cmv: 0, imposto: 0, taxaML: 0, envio: 0, semCusto: false });
function somar(mapa: Map<string, VendaItem>, chave: string, x: ItemVendido) {
  const acc = mapa.get(chave) ?? nada();
  acc.receita += x.receita; acc.unidades += x.unidades; acc.cmv += x.cmv; acc.imposto += x.imposto; acc.taxaML += x.taxaML; acc.envio += x.envio;
  // Receita, taxa e frete são conhecidos mesmo sem vínculo — o que falta é o CUSTO.
  // Somar zero no lugar dele não é estimar, é inventar pra cima: quem lê vê `semCusto`.
  if (x.produtoId == null) acc.semCusto = true;
  mapa.set(chave, acc);
}

/** Vendas + lucro (antes de ads) por anúncio, no período inteiro. */
export function vendasPorItem(...args: Parameters<typeof itensVendidos>): { porItem: Map<string, VendaItem>; porProduto: Map<string, VendaItem> } {
  const porItem = new Map<string, VendaItem>();
  /**
   * As mesmas somas, agrupadas por PRODUTO. Servem só pra calcular a MARGEM
   * (uma taxa) quando o anúncio não tem venda própria — nunca pra somar
   * receita, senão o mesmo dinheiro entraria duas vezes.
   */
  const porProduto = new Map<string, VendaItem>();
  for (const x of itensVendidos(...args)) {
    somar(porItem, x.mlb, x);
    if (x.produtoId != null) somar(porProduto, x.produtoId, x);
  }
  return { porItem, porProduto };
}

/** Lucro antes do Ads de uma soma de vendas. */
export const lucroAntesDoAds = (v: Omit<VendaItem, "semCusto">) => v.receita - v.cmv - v.imposto - v.taxaML - v.envio;

/** Produtos do Estoque (custo e imposto com vigência) pelo código do anúncio e pelo SKU. */
export function indexarProdutos(docs: readonly FirebaseFirestore.QueryDocumentSnapshot[]) {
  const porMlb = new Map<string, ProdutoData>();
  const porSku = new Map<string, ProdutoData>();
  const skusAtuais = new Set<string>();
  const nomeDoProduto = new Map<string, string>();
  for (const doc of docs) {
    const d = doc.data();
    nomeDoProduto.set(String(d.id ?? doc.id), String(d.name ?? ""));
    const entry: ProdutoData = {
      custoMedio: Number(d.custoMedio ?? d.custo ?? 0),
      // As faixas são o histórico: cada uma diz a partir de quando aquele
      // custo/alíquota passou a valer. Sem elas, só resta o valor de hoje.
      custoMedioFaixas: Array.isArray(d.custoMedioFaixas) ? (d.custoMedioFaixas as CustoFaixa[]) : undefined,
      imposto: d.imposto ?? 0,
      impostoFaixas: Array.isArray(d.impostoFaixas) ? (d.impostoFaixas as ImpostoFaixa[]) : undefined,
      produtoId: String(d.id ?? doc.id),
    };
    const mlbs: string[] = Array.isArray(d.mlbs) && d.mlbs.length ? d.mlbs : d.mlb ? [String(d.mlb)] : [];
    for (const m of mlbs) { const n = normId(String(m)); if (n) porMlb.set(n, entry); }
    // SKU atual e os anteriores (pedido antigo guarda o SKU da hora da venda) — ver lib/domain/indice-sku.ts.
    registrarSkus(porSku, d, entry, normSku, skusAtuais);
  }
  return { porMlb, porSku, nomeDoProduto };
}

/** O que saiu da conta no período: cancelado e devolvido (só devolução concluída). */
export async function lerBaixas(db: FirebaseFirestore.Firestore, start: string, end: string, fromISO: string, toISO: string) {
  const snap = await db.collection("ml_returns").where("date_created", ">=", inicioDaBusca(start, fromISO)).where("date_created", "<=", maiorTexto(end, toISO)).get();
  const cancelIds = new Set<string>();
  const devolIds = new Set<string>();
  for (const doc of snap.docs) {
    const r = doc.data();
    /**
     * Só o TIPO era olhado aqui — `status` e `stage` eram ignorados. Bastava
     * o comprador ABRIR a solicitação pra a venda sair do faturamento e do
     * lucro NESTA rota, enquanto o Dashboard, que checava o status, seguia
     * contando a mesma venda.
     *
     * Aqui essa receita é o DENOMINADOR do ROAS: a campanha aparecia pior do
     * que é enquanto a disputa corria, e o ajuste seria feito em cima de um
     * número que voltaria ao normal sozinho.
     */
    if (ehDevolucao(r)) {
      if (devolucaoConcluida(r)) devolIds.add(doc.id);
      // Em andamento: a venda continua valendo. Não entra em devolvidos nem
      // em cancelados — é uma pendência, não uma baixa.
      continue;
    }
    cancelIds.add(doc.id);
  }
  return { cancelIds, devolIds };
}
