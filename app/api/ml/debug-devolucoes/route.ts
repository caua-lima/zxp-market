import { rotaDeDiagnostico } from "@/lib/diagnostico";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getMlAccessToken } from "../token";
import { getAdminDb } from "@/lib/firebase/admin";
import { sellerIdAtual } from "@/lib/ml/vendedor";

const ML_API = "https://api.mercadolibre.com";

/**
 * Diagnóstico das devoluções (29/11/2026). `?probe=filtros` testa os filtros que
 * a busca de reclamações aceita; `?claim=ID` traz o detalhe de uma, a devolução
 * dela, o envio de volta, a conferência, o histórico de ações e quanto custou;
 * `?envio=ID` o envio, o custo e o histórico de estados dele.
 * Passa por rotaDeDiagnostico: só admin, auditado, sem dado pessoal.
 */
export const GET = rotaDeDiagnostico("debug-devolucoes", async (req) => {
  const token = await getMlAccessToken();
  if (!token) return { corpo: { error: "sem token" }, status: 400 };
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json", "x-format-new": "true" };
  const url = new URL(req.url);
  const pegar = async (u: string) => {
    const r = await fetchML(u, { headers, cache: "no-store" }, { maxTentativas: 1 }).catch(() => null);
    return { url: u.replace(ML_API, ""), status: r?.status ?? 0, body: r ? await r.json().catch(() => null) : null };
  };

  const claim = (url.searchParams.get("claim") ?? "").replace(/\D/g, "");
  const envio = (url.searchParams.get("envio") ?? "").replace(/\D/g, "");
  /**
   * ?pagamentos=id1,id2 (pedidos): o que de fato aconteceu com o dinheiro de
   * cada um no Mercado Pago (líquido, reembolsado, encargos).
   * ?faturas=AAAA-MM-01&pedidos=id1,id2: as linhas da fatura do ML desses
   * pedidos e os TIPOS de cobrança do período (pra achar a de devolução).
   */
  const pagamentos = (url.searchParams.get("pagamentos") ?? "").split(",").map((x) => x.replace(/\D/g, "")).filter(Boolean).slice(0, 12);
  if (pagamentos.length) {
    const saida = [];
    for (const id of pagamentos) {
      const ped = await pegar(`${ML_API}/orders/${id}`);
      const o = ped.body as { status?: string; total_amount?: number; payments?: { id?: number }[]; shipping?: { id?: number }; tags?: string[] } | null;
      const pags = [];
      for (const p of (o?.payments ?? []).slice(0, 3)) {
        const r = await pegar(`https://api.mercadopago.com/v1/payments/${p.id}`);
        const b = (r.body ?? {}) as Record<string, unknown>;
        pags.push({
          http: r.status, status: b.status, detalhe: b.status_detail, valor: b.transaction_amount, reembolsado: b.transaction_amount_refunded,
          freteDoComprador: b.shipping_amount, liquido: (b.transaction_details as Record<string, unknown> | undefined)?.net_received_amount,
          encargos: b.charges_details, reembolsos: b.refunds,
        });
      }
      saida.push({ pedido: id, http: ped.status, status: o?.status, total: o?.total_amount, envio: o?.shipping?.id, tags: o?.tags, pagamentos: pags });
    }
    return { corpo: { saida } };
  }
  const faturas = (url.searchParams.get("faturas") ?? "").replace(/[^0-9-]/g, "");
  if (faturas) {
    const alvos = (url.searchParams.get("pedidos") ?? "").split(",").map((x) => x.replace(/\D/g, "")).filter(Boolean);
    const linhas: Record<string, unknown>[] = [];
    let ultimo = 0;
    for (let offset = 0; offset < 12000; offset += 1000) {
      const r = await pegar(`${ML_API}/billing/integration/periods/key/${faturas}/group/ML/details?document_type=BILL&limit=1000&offset=${offset}`);
      ultimo = r.status;
      const res = (r.body as { results?: Record<string, unknown>[] } | null)?.results ?? [];
      linhas.push(...res);
      if (res.length < 1000) break;
    }
    const tipos: Record<string, { n: number; soma: number }> = {};
    for (const l of linhas) {
      const c = (l.charge_info ?? {}) as Record<string, unknown>;
      const k = `${c.detail_type} · ${c.detail_sub_type} · ${c.transaction_detail}`;
      tipos[k] = { n: (tipos[k]?.n ?? 0) + 1, soma: Math.round(((tipos[k]?.soma ?? 0) + Number(c.detail_amount ?? 0)) * 100) / 100 };
    }
    const dosPedidos = linhas.filter((l) => { const t = JSON.stringify(l); return alvos.some((a) => t.includes(a)); }).slice(0, 40);
    return { corpo: { status: ultimo, lidas: linhas.length, tipos, dosPedidos } };
  }
  /**
   * ?conferir=id1,id2 (pedido OU pacote): o que o ML e o Mercado Pago dizem de
   * cada venda (preço, tarifa, frete do vendedor, cada encargo e o líquido),
   * pra bater com a aba Pedidos. Sem dado do comprador.
   */
  const conferir = (url.searchParams.get("conferir") ?? "").split(",").map((x) => x.replace(/\D/g, "")).filter(Boolean).slice(0, 10);
  if (conferir.length) {
    type Pedido = {
      status?: string; total_amount?: number; shipping?: { id?: number }; payments?: { id?: number; status?: string }[];
      order_items?: { item?: { id?: string }; quantity?: number; unit_price?: number; sale_fee?: number }[];
    };
    type Encargo = { name?: string; type?: string; accounts?: { from?: string; to?: string }; amounts?: { original?: number; refunded?: number } };
    const saida = [];
    for (const id of conferir) {
      let ids = [id];
      const direto = await pegar(`${ML_API}/orders/${id}`);
      if (direto.status !== 200) {
        const pacote = (await pegar(`${ML_API}/packs/${id}`)).body as { orders?: { id?: number | string }[] } | null;
        ids = (pacote?.orders ?? []).map((o) => String(o.id));
      }
      // O que o Dash tem gravado: acha os pedidos que a linha junta (pacote e separação de pacote).
      const col = getAdminDb().collection("ml_orders");
      const achados = await Promise.all([col.where("pack_id", "==", id).get(), col.where("pack_original", "==", id).get(), col.doc(id).get()]);
      const docs = new Map<string, FirebaseFirestore.DocumentData>();
      for (const d of [...achados[0].docs, ...achados[1].docs]) docs.set(d.id, d.data());
      if (achados[2].exists) docs.set(id, achados[2].data()!);
      for (const d of [...docs.values()]) {
        const original = String(d.pack_original ?? "");
        if (original) for (const x of (await col.where("pack_original", "==", original).get()).docs) docs.set(x.id, x.data());
      }
      const gravado = [...docs.entries()].map(([k, d]) => ({
        id: k, status: d.status, total: d.total_amount, envio: d.shipping_id, frete: d.shipping_cost ?? null,
        freteComprador: d.shipping_cost_comprador ?? null, pacote: d.pack_id ?? null, pacoteOriginal: d.pack_original ?? null,
        liquido: d.net_received ?? null,
      }));
      if (docs.size) ids = [...new Set([...ids.filter((x) => x !== id || direto.status === 200), ...docs.keys()])];
      const pedidos = [];
      const envios = new Map<string, unknown>();
      for (const oid of ids.slice(0, 8)) {
        const o = (ids.length === 1 && oid === id ? direto.body : (await pegar(`${ML_API}/orders/${oid}`)).body) as Pedido | null;
        const pags = [];
        for (const p of (o?.payments ?? []).filter((x) => x.status === "approved").slice(0, 3)) {
          const b = ((await pegar(`https://api.mercadopago.com/v1/payments/${p.id}`)).body ?? {}) as {
            transaction_amount?: number; shipping_amount?: number; coupon_amount?: number; charges_details?: Encargo[];
            transaction_details?: { net_received_amount?: number };
          };
          pags.push({
            valor: b.transaction_amount, freteDoComprador: b.shipping_amount, cupom: b.coupon_amount,
            liquido: b.transaction_details?.net_received_amount,
            encargos: (b.charges_details ?? []).map((c) => ({
              nome: c.name, tipo: c.type, de: c.accounts?.from, para: c.accounts?.to,
              valor: Math.round((Number(c.amounts?.original ?? 0) - Number(c.amounts?.refunded ?? 0)) * 100) / 100,
            })),
          });
        }
        const sid = String(o?.shipping?.id ?? "");
        if (sid && !envios.has(sid)) {
          const c = (await pegar(`${ML_API}/shipments/${sid}/costs`)).body as {
            gross_amount?: number; senders?: { cost?: number; save?: number; compensation?: number }[]; receiver?: { cost?: number };
          } | null;
          // Os pagamentos DO ENVIO (a parte do comprador pode vir separada do pagamento do produto).
          const doEnvio = (await pegar(`${ML_API}/shipments/${sid}/payments`)).body as { payment_id?: number; amount?: number; status?: string }[] | null;
          const pagamentosDoEnvio = [];
          for (const sp of (Array.isArray(doEnvio) ? doEnvio : []).slice(0, 3)) {
            const b = ((await pegar(`https://api.mercadopago.com/v1/payments/${sp.payment_id}`)).body ?? {}) as {
              status?: string; operation_type?: string; transaction_amount?: number; shipping_amount?: number; charges_details?: Encargo[];
              transaction_details?: { net_received_amount?: number };
            };
            pagamentosDoEnvio.push({
              valorNoEnvio: sp.amount, status: b.status ?? sp.status, tipo: b.operation_type, valor: b.transaction_amount, liquido: b.transaction_details?.net_received_amount,
              encargos: (b.charges_details ?? []).map((e) => ({ nome: e.name, de: e.accounts?.from, para: /^\d+$/.test(String(e.accounts?.to)) ? "conta" : e.accounts?.to, valor: e.amounts?.original })),
            });
          }
          envios.set(sid, {
            id: sid, pagamentosDoEnvio, tarifaCheia: c?.gross_amount, comprador: c?.receiver?.cost,
            vendedor: (c?.senders ?? []).reduce((s, x) => s + Number(x?.cost ?? 0), 0),
          });
        }
        pedidos.push({
          id: oid, status: o?.status, total: o?.total_amount, envio: sid,
          itens: (o?.order_items ?? []).map((i) => ({ mlb: i.item?.id, qtd: i.quantity, preco: i.unit_price, tarifaUn: i.sale_fee })),
          pagamentos: pags,
        });
      }
      saida.push({ id, pedidos, gravado, envios: [...envios.values()] });
    }
    return { corpo: { saida } };
  }
  /**
   * ?cupom=pedido1,pedido2: de onde veio o cupom cobrado do vendedor (descontos
   * do pedido, cobranças do pagamento) e as campanhas de promoção da conta.
   * Sem dado do comprador.
   */
  const doCupom = (url.searchParams.get("cupom") ?? "").split(",").map((x) => x.replace(/\D/g, "")).filter(Boolean).slice(0, 4);
  if (doCupom.length) {
    const saida = [];
    for (const id of doCupom) {
      const o = (await pegar(`${ML_API}/orders/${id}`)).body as { coupon?: unknown; context?: unknown; payments?: { id?: number; status?: string; coupon_id?: unknown; coupon_amount?: number }[] } | null;
      const descontos = await pegar(`${ML_API}/orders/${id}/discounts`);
      const pags = [];
      for (const p of (o?.payments ?? []).filter((x) => x.status === "approved").slice(0, 2)) {
        const b = ((await pegar(`https://api.mercadopago.com/v1/payments/${p.id}`)).body ?? {}) as Record<string, unknown> & { charges_details?: Record<string, unknown>[] };
        pags.push({
          coupon_amount: b.coupon_amount, coupon_id: p.coupon_id, campaign_id: b.campaign_id,
          encargos: (b.charges_details ?? []).filter((c) => c.type === "coupon").map((c) => ({
            name: c.name, accounts: c.accounts, amounts: c.amounts, metadata: c.metadata, reference_id: c.reference_id, date_created: c.date_created,
          })),
        });
      }
      saida.push({ pedido: id, cupomDoPedido: o?.coupon, contexto: o?.context, descontos: { status: descontos.status, body: descontos.body }, pagamentos: pags });
    }
    const seller = await sellerIdAtual();
    const campanhas = await pegar(`${ML_API}/seller-promotions/users/${seller}?app_version=v2`);
    return { corpo: { saida, campanhas: { status: campanhas.status, body: campanhas.body } } };
  }
  // ?campanha=C-MLB…: o que o ML informa de uma campanha de cupom do vendedor.
  const campanha = (url.searchParams.get("campanha") ?? "").replace(/[^A-Z0-9-]/gi, "");
  if (campanha) {
    const q = `promotion_type=SELLER_COUPON_CAMPAIGN&app_version=v2`;
    return {
      corpo: {
        detalhe: await pegar(`${ML_API}/seller-promotions/promotions/${campanha}?${q}`),
        itens: await pegar(`${ML_API}/seller-promotions/promotions/${campanha}/items?${q}&limit=50`),
      },
    };
  }
  // ?publico=MLB…,MLB…: dados PÚBLICOS de anúncio/produto de catálogo pela API oficial (ficha técnica).
  const publico = (url.searchParams.get("publico") ?? "").split(",").map((x) => x.trim().toUpperCase()).filter((x) => /^MLBU?\d+$/.test(x)).slice(0, 6);
  if (publico.length) {
    const saida = [];
    for (const id of publico) {
      saida.push({
        id,
        item: await pegar(`${ML_API}/items/${id}`),
        descricao: await pegar(`${ML_API}/items/${id}/description`),
        produto: await pegar(`${ML_API}/products/${id}`),
      });
    }
    return { corpo: { saida } };
  }
  if (envio) {
    return {
      corpo: {
        envio: await pegar(`${ML_API}/shipments/${envio}`),
        custos: await pegar(`${ML_API}/shipments/${envio}/costs`),
        // A volta do pacote não entregue (lib/domain/devolucao-no-ml.ts lê `status_history.date_returned`).
        historico: await pegar(`${ML_API}/shipments/${envio}/history`),
      },
    };
  }
  if (claim) {
    const devolucao = await pegar(`${ML_API}/post-purchase/v2/claims/${claim}/returns`);
    const corpoDaDevolucao = devolucao.body as { id?: unknown; data?: { id?: unknown }[] } | null;
    const devolucaoId = String(corpoDaDevolucao?.id ?? corpoDaDevolucao?.data?.[0]?.id ?? "").replace(/\D/g, "");
    return {
      corpo: {
        claim: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}`),
        devolucao,
        // O que a volta automática ao estoque lê (lib/domain/devolucao-no-ml.ts).
        conferencia: devolucaoId ? await pegar(`${ML_API}/post-purchase/v1/returns/${devolucaoId}/reviews`) : null,
        historicoDeAcoes: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}/actions-history`),
        custoDaDevolucao: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}/charges/return-cost`),
        quemPaga: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}/detail`),
        resolucoes: await pegar(`${ML_API}/post-purchase/v1/claims/${claim}/expected-resolutions`),
      },
    };
  }
  const seller = await sellerIdAtual();
  const base = `${ML_API}/post-purchase/v1/claims/search`;
  // ?q=<filtros> testa outra combinação (SELLER vira o id da própria conta).
  const q = (url.searchParams.get("q") ?? "").replace(/[^A-Za-z0-9_=&.,:\-]/g, "").replace(/SELLER/g, seller);
  const testes = q ? [`${base}?${q}`] : [
    `${base}?status=opened&limit=50`,
    `${base}?status=closed&limit=50&sort=date_created,desc`,
    `${base}?players.role=respondent&players.user_id=${seller}&limit=50&sort=date_created,desc`,
    `${base}?type=returns&limit=20`,
    `${base}?stage=claim&limit=5`,
    `${base}?resource=order&limit=5`,
  ];
  const resultados = [];
  for (const t of testes) {
    const r = await pegar(t);
    const b = r.body as { data?: Record<string, unknown>[]; paging?: { total?: number }; message?: string } | null;
    resultados.push({
      url: r.url.replace(seller, "SELLER"), status: r.status, total: b?.paging?.total ?? null, erro: r.status >= 400 ? b?.message : undefined,
      amostra: (b?.data ?? []).slice(0, 50).map((c) => ({
        id: c.id, type: c.type, stage: c.stage, status: c.status, reason: c.reason_id, resource: c.resource, resource_id: c.resource_id,
        criada: c.date_created, mudou: c.last_updated, relacionadas: c.related_entities, resolucao: c.resolution, fulfilled: c.fulfilled,
      })),
    });
  }
  return { corpo: { resultados } };
});
