import { NextResponse } from "next/server";
import { cupomDoItem } from "@/lib/domain/cupom-vendedor";
import { ratearFretePorPedido } from "@/lib/domain/frete-pacote";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { completarCustosEmLote } from "@/lib/ml/custos-do-pedido";
import { inicioDaBusca, maiorTexto, SEM_DOCS } from "@/lib/ml/orders";
import { registrarSkus } from "@/lib/domain/indice-sku";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireAccess } from "@/lib/api-auth";
import { custoNaData, impostoNaData, type CustoFaixa, type ImpostoFaixa } from "@/lib/domain/types";
import { paraBR } from "@/lib/domain/tempo";
import { detectarPedidosSubstituidos, ehStatusNaoVenda } from "@/lib/domain/venda-status";
import { diaBRDe, recortarPorDiaBR } from "@/lib/domain/periodo-br";

type ProdutoData = { custo: number; custoMedioFaixas?: CustoFaixa[]; imposto: number; impostoFaixas?: ImpostoFaixa[]; name: string };
type OrderItem = { sku?: string; item_id?: string; quantity?: number; unit_price?: number; sale_fee?: number; title?: string };

function normalizeSku(s: string) {
  return s.trim().toLowerCase();
}
function normalizeItemId(s: string) {
  return s.trim().toUpperCase().replace(/^MLB/, "");
}

function buildRange(from?: string | null, to?: string | null) {
  if (from && to) {
    return {
      start: `${from}T00:00:00.000Z`, end: `${to}T23:59:59.999Z`,
      startBR: `${from}T00:00:00.000-03:00`, endBR: `${to}T23:59:59.999-03:00`,
    };
  }
  const br = new Date(Date.now() - 3 * 3600 * 1000);
  const y = br.getUTCFullYear();
  const m = br.getUTCMonth() + 1;
  const mm = String(m).padStart(2, "0");
  const ld = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
  return {
    start: `${y}-${mm}-01T00:00:00.000Z`, end: `${y}-${mm}-${ld}T23:59:59.999Z`,
    startBR: `${y}-${mm}-01T00:00:00.000-03:00`, endBR: `${y}-${mm}-${ld}T23:59:59.999-03:00`,
  };
}

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_operacao" });
  if (gate instanceof NextResponse) return gate;

  try {
    const url = new URL(req.url);
    const { start, end, startBR, endBR } = buildRange(url.searchParams.get("from"), url.searchParams.get("to"));
    const db = getAdminDb();

    // Pedidos do período (dedupe UTC/BR)
    const snapUTC = await db.collection("ml_orders").where("date_created", ">=", inicioDaBusca(start, startBR)).where("date_created", "<=", maiorTexto(end, endBR)).get();
    const ordersMap = new Map<string, FirebaseFirestore.DocumentData>();
    for (const d of recortarPorDiaBR(snapUTC.docs.map((doc) => ({ order_id: doc.id, ...doc.data() }) as FirebaseFirestore.DocumentData), startBR.slice(0, 10), endBR.slice(0, 10)).dentro) ordersMap.set(String(d.order_id), d);

    // Cancelamentos/devoluções do período — mesma fonte e mesmo critério que
    // app/api/ml/metrics/route.ts usa pro Dashboard (não é cálculo novo, só
    // reaproveitado aqui pra marcar cada pedido).
    const [retUTC, retBR] = await Promise.all([
      db.collection("ml_returns").where("date_created", ">=", inicioDaBusca(start, startBR)).where("date_created", "<=", maiorTexto(end, endBR)).get(),
      SEM_DOCS,
    ]);
    const cancelIds = new Set<string>();
    const devolIds = new Set<string>();
    for (const snap of [retUTC, retBR]) {
      for (const doc of snap.docs) {
        const r = doc.data();
        if (String(r.tipo ?? "") === "devolucao") devolIds.add(doc.id);
        else cancelIds.add(doc.id);
      }
    }

    /**
     * Compra com produtos diferentes vira um pacote: o comprador fez UMA venda,
     * mas a API devolve um pedido por produto. Sem juntar, cada linha mostrava
     * só parte da compra e o lucro real da venda não aparecia em lugar nenhum.
     */
    /**
     * Separação de pacote: o ML cancela os pedidos originais e cria outros no
     * lugar (lib/domain/separacao-pacote). O original não é venda cancelada
     * nem venda — some da lista; os novos aparecem como as vendas que são.
     * Mesma detecção do Dashboard (detectarPedidosSubstituidos).
     */
    const substituidos = detectarPedidosSubstituidos(
      [...ordersMap.values()].map((o) => ({
        orderId: String(o.order_id ?? ""),
        packId: (o.pack_id as string | null | undefined) ?? null,
        status: o.status,
        motivoCancelamento: (o.motivo_cancelamento as string | null | undefined) ?? null,
        buyerId: (o.buyer_id as string | null | undefined) ?? null,
        dia: diaBRDe(String(o.date_created ?? "")),
        itens: ((o.items as OrderItem[]) ?? []).map((it) => ({ itemId: String(it.item_id ?? ""), qty: Number(it.quantity ?? 1) })),
      })),
    );
    for (const id of substituidos) ordersMap.delete(id);

    /**
     * Venda recém-chegada sem frete ou sem cupom gravado: busca agora (poucas,
     * as mais novas primeiro) em vez de mostrar custo zero.
     */
    const semCusto = [...ordersMap.entries()]
      .filter(([, o]) => !ehStatusNaoVenda(o.status) && ((o.shipping_cost == null && String(o.shipping_id ?? "").trim()) || typeof o.cupom_vendedor !== "number"))
      .sort((a, b) => String(b[1].date_created ?? "").localeCompare(String(a[1].date_created ?? "")))
      .map(([id]) => id)
      .slice(0, 20);
    if (semCusto.length) {
      const token = await getValidMlAccessToken().catch(() => null);
      if (token) {
        const { gravados } = await completarCustosEmLote(token, semCusto, 8_000);
        for (const [id, g] of gravados) Object.assign(ordersMap.get(id) ?? {}, g);
      }
    }
    // Frete que continua desconhecido não é frete zero: a linha avisa.
    const semFrete = (o: FirebaseFirestore.DocumentData) => o.shipping_cost == null && !!String(o.shipping_id ?? "").trim() && !ehStatusNaoVenda(o.status);

    const porPacote = new Map<string, FirebaseFirestore.DocumentData[]>();
    for (const d of ordersMap.values()) {
      // Separação de pacote: os envios novos ganham pack_id novo, mas a compra é a do
      // pacote original (pack_original, lib/ml/separacao-datas.ts) — uma linha só.
      const chave = String(d.pack_original ?? "") || String(d.pack_id ?? "") || String(d.order_id ?? "");
      const arr = porPacote.get(chave) ?? [];
      arr.push(d);
      porPacote.set(chave, arr);
    }

    const orders: FirebaseFirestore.DocumentData[] = Array.from(porPacote.values()).map((grupo) => {
      // cancelado/devolvido e repasse do MP são checados ANTES do merge —
      // ml_returns e net_received são gravados por order_id ORIGINAL do ML,
      // não pelo pack_id que a linha exibida passa a usar.
      const algumCancelado = grupo.some((o) => cancelIds.has(String(o.order_id ?? "")));
      const algumDevolvido = grupo.some((o) => devolIds.has(String(o.order_id ?? "")));
      const netTotal = grupo.reduce((s, o) => s + Number(o.net_received ?? 0), 0);
      const releaseMax = grupo.reduce((s, o) => (String(o.money_release_date ?? "") > s ? String(o.money_release_date ?? "") : s), "");

      const freteDesconhecido = grupo.some(semFrete);

      if (grupo.length === 1) {
        return {
          ...grupo[0], freteDesconhecido, cancelado: algumCancelado, devolvido: algumDevolvido,
          net_received: netTotal, money_release_date: releaseMax,
        } as FirebaseFirestore.DocumentData;
      }
      // Mais antigo primeiro: a venda herda a data e o id do primeiro pedido.
      grupo.sort((a, b) => String(a.date_created ?? "").localeCompare(String(b.date_created ?? "")));
      const base = grupo[0];
      // A venda vale se algum pedido do pacote vale: o status da linha não
      // pode ser herdado de um pedido cancelado só porque ele é o mais antigo.
      const valido = grupo.find((o) => !ehStatusNaoVenda(o.status));
      return {
        ...base,
        status: (valido ?? base).status,
        order_id: String(base.pack_id ?? base.order_id ?? ""),
        // O frete é do ENVIO: cada envio entra uma vez, e compra dividida em
        // dois envios soma os dois (lib/domain/frete-pacote, a do Dashboard).
        shipping_cost: ratearFretePorPedido((valido ? grupo.filter((o) => !ehStatusNaoVenda(o.status)) : grupo).map((o) => ({
          orderId: String(o.order_id ?? ""), packId: o.pack_id as string | null | undefined,
          shippingId: o.shipping_id as string | null | undefined, shippingCost: Number(o.shipping_cost ?? 0),
          unidades: ((o.items as OrderItem[]) ?? []).reduce((s, it) => s + Number(it.quantity ?? 1), 0),
        }))).total,
        // Cada pedido tem o seu pagamento, e o seu cupom.
        cupom_vendedor: (valido ? grupo.filter((o) => !ehStatusNaoVenda(o.status)) : grupo).reduce((s, o) => s + Number(o.cupom_vendedor ?? 0), 0),
        freteDesconhecido,
        total_amount: grupo.reduce((s, o) => s + Number(o.total_amount ?? 0), 0),
        items: grupo.flatMap((o) => (o.items ?? []) as Record<string, unknown>[]),
        pedidosNoPacote: grupo.length,
        cancelado: algumCancelado,
        devolvido: algumDevolvido,
        net_received: netTotal,
        money_release_date: releaseMax,
      } as FirebaseFirestore.DocumentData;
    });

    // Índice de produtos
    const prodSnap = await db.collection("estoque").get();
    const porMlb = new Map<string, ProdutoData>();
    const porSku = new Map<string, ProdutoData>();
    const skusAtuais = new Set<string>();
    for (const doc of prodSnap.docs) {
      const d = doc.data();
      const entry: ProdutoData = {
        // Custo médio ponderado (livro de movimentações do Estoque) tem
        // prioridade — é a MESMA fonte que app/api/ml/metrics/route.ts usa
        // pro Dashboard. Cair pro custo manual só quando ainda não há
        // custoMedio calculado (produto sem movimentação lançada ainda).
        custo: Number(d.custoMedio ?? d.custo ?? 0),
        custoMedioFaixas: Array.isArray(d.custoMedioFaixas) ? (d.custoMedioFaixas as CustoFaixa[]) : undefined,
        imposto: Number(d.imposto ?? 0),
        impostoFaixas: Array.isArray(d.impostoFaixas) ? (d.impostoFaixas as ImpostoFaixa[]) : undefined,
        name: String(d.name ?? ""),
      };
      const mlbList: string[] = Array.isArray(d.mlbs) && d.mlbs.length ? d.mlbs : d.mlb ? [String(d.mlb)] : [];
      for (const m of mlbList) {
        const n = normalizeItemId(String(m));
        if (n) porMlb.set(n, entry);
      }
      // SKU atual e os anteriores — ver lib/domain/indice-sku.ts.
      registrarSkus(porSku, d, entry, normalizeSku, skusAtuais);
    }

    const pedidos = orders.map((o) => {
      // Alíquota da data da venda — mudar o imposto hoje não reescreve o
      // lucro de meses já fechados.
      // Também convertido: perto da meia-noite, fatiar podia jogar a venda
      // pro dia anterior e aplicar a alíquota/custo médio de outra vigência.
      const diaPedido = paraBR(String(o.date_created ?? ""))?.dia ?? "";
      const items = (o.items as OrderItem[]) ?? [];
      const totalUnits = items.reduce((s, it) => s + Number(it.quantity ?? 1), 0);
      const orderShipping = Number(o.shipping_cost ?? 0);
      const envioPerUnit = totalUnits > 0 ? orderShipping / totalUnits : 0;

      let bruto = 0, cmv = 0, envio = 0, taxaML = 0, imposto = 0, cupom = 0;
      const cupomDoPedido = Number(o.cupom_vendedor ?? 0);
      const brutoDoPedido = items.reduce((s, it) => s + Number(it.unit_price ?? 0) * Number(it.quantity ?? 1), 0);
      let vinculado = true;
      const nomes: string[] = [];
      // Detalhe por item: um pedido pode ter mais de um produto. Sem isto, o
      // resumo "por produto" não teria como separar um pedido misto.
      const itens: {
        produto: string; mlb: string; qtd: number;
        valor: number; retorno: number; cmv: number; envio: number;
        taxaML: number; cupom: number; imposto: number; lucro: number; vinculado: boolean;
      }[] = [];

      for (const item of items) {
        const qty = Number(item.quantity ?? 1);
        const skuRaw = String(item.sku ?? "").trim();
        const itemId = String(item.item_id ?? "").trim();
        const ret = Number(item.unit_price ?? 0) * qty;
        const itTaxa = Number(item.sale_fee ?? 0) * qty;
        const itEnvio = envioPerUnit * qty;
        const itCupom = cupomDoItem(cupomDoPedido, ret, brutoDoPedido);
        cupom += itCupom;
        bruto += ret;
        taxaML += itTaxa;
        envio += itEnvio;

        const prod = porMlb.get(normalizeItemId(itemId)) ?? porSku.get(normalizeSku(skuRaw));
        const nome = prod?.name || String(item.title ?? skuRaw);
        const itCmv = prod ? custoNaData(prod, diaPedido) * qty : 0;
        const itImposto = prod ? ret * (impostoNaData(prod, diaPedido) / 100) : 0;
        if (prod) {
          cmv += itCmv;
          imposto += itImposto;
        } else {
          vinculado = false;
        }
        nomes.push(nome);

        // Mesma fórmula do pedido, aplicada ao item.
        const itRetorno = ret - itTaxa - itEnvio - itCupom;
        itens.push({
          produto: nome,
          mlb: itemId.toUpperCase(),
          qtd: qty,
          valor: ret,
          retorno: itRetorno,
          cmv: itCmv,
          envio: itEnvio,
          taxaML: itTaxa,
          cupom: itCupom,
          imposto: itImposto,
          lucro: itRetorno - itCmv - itImposto,
          vinculado: Boolean(prod),
        });
      }

      /**
       * ATENÇÃO À PALAVRA "RETORNO": aqui ela é LÍQUIDA (valor − taxa − frete),
       * e no Dashboard é BRUTA (preço × quantidade, com taxa e frete
       * descontados depois, separadamente).
       *
       * O LUCRO das duas telas é o mesmo — só a ordem das subtrações muda —
       * mas o número rotulado "retorno" não é, e comparar os dois lado a lado
       * dá a impressão de que uma das telas está errada. Um comentário antigo
       * aqui afirmava que eram iguais; não são.
       *
       * A margem também é a mesma nos dois lugares: lucro ÷ VALOR BRUTO.
       */
      const retorno = bruto - taxaML - envio - cupom;
      const lucro = retorno - cmv - imposto;
      const margem = bruto > 0 ? (lucro / bruto) * 100 : 0;

      // Link direto pro anúncio — best-effort: monta a URL padrão do ML a
      // partir do MLB do primeiro item (não vem da API, então pode não
      // resolver em casos raros de anúncio removido/alterado).
      const primeiroMlb = items[0]?.item_id?.trim().toUpperCase() ?? "";
      const linkAnuncio = /^MLB\d+$/.test(primeiroMlb)
        ? `https://produto.mercadolivre.com.br/${primeiroMlb.replace(/^MLB/, "MLB-")}`
        : null;

      return {
        order_id: String(o.order_id ?? ""),
        // Convertido, nao fatiado: o ML devolve o timestamp com o offset dele
        // (na pratica -04:00), e fatiar mostrava a venda das 13:01 como 12:01.
        // Ver lib/domain/tempo.ts.
        data: paraBR(String(o.date_created ?? ""))?.dia ?? "",
        hora: paraBR(String(o.date_created ?? ""))?.hora ?? "",
        status: String(o.status ?? ""),
        // Sem repetir nome quando o mesmo produto vem em mais de uma linha.
        produto: Array.from(new Set(nomes)).join(", "),
        qtd: totalUnits,
        valor: Number(o.total_amount ?? 0),
        bruto, retorno, cmv, envio, taxaML, cupom, imposto,
        freteDesconhecido: Boolean(o.freteDesconhecido),
        lucro, margem, vinculado, itens,
        pedidosNoPacote: Number(o.pedidosNoPacote ?? 1),
        // Cancelamento/devolução (ver ml_returns acima).
        cancelado: Boolean(o.cancelado),
        devolvido: Boolean(o.devolvido),
        // Logística — já salva pelo sync (lib/ml/sync.ts), só repassada aqui.
        shippingStatus: String(o.shipping_status ?? ""),
        logisticType: String(o.logistic_type ?? ""),
        tracking: String(o.tracking ?? ""),
        estimatedDelivery: String(o.estimated_delivery ?? ""),
        // Substatus e limite alimentam a frase de entrega (ver
        // lib/domain/entrega-status.ts): "ready_to_ship" significa coisas
        // opostas no Full e fora dele, e a faixa vira "entre os dias 2 e 3".
        shippingSubstatus: String(o.shipping_substatus ?? ""),
        estimatedDeliveryLimit: String(o.estimated_delivery_limit ?? ""),
        dateDelivered: String(o.date_delivered ?? ""),
        // Repasse do Mercado Pago: net_received > 0 = valor CONFIRMADO pelo MP;
        // sem isso, "retorno" acima é a nossa ESTIMATIVA (mesma que o resto do app usa).
        netReceived: Number(o.net_received ?? 0) || null,
        // Frete pago pelo COMPRADOR. Não entra em nenhuma conta — serve pra
        // tela explicar a linha "Envios" do painel do ML, que mostra esse
        // valor e não o custo do vendedor.
        freteComprador: Number(o.shipping_cost_comprador ?? 0) || null,
        moneyReleaseDate: String(o.money_release_date ?? "") || null,
        linkAnuncio,
      };
    });

    pedidos.sort((a, b) => (b.data + b.hora).localeCompare(a.data + a.hora));

    return NextResponse.json({ pedidos, count: pedidos.length });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: "pedidos_failed", details: msg }, { status: 500 });
  }
}
