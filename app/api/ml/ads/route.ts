import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { requireAccess } from "@/lib/api-auth";
import { getAdsFullByItem, getAdsSettingsByItem, getItemStatusByItem, probeAds, verificarConsolidacao, type AdSettings } from "@/lib/ml/ads";
import { contarAnunciosPorCampanha } from "@/lib/domain/ads-consolidacao";
import { registrarAlteracoesDeCampanha } from "@/lib/ml/ads-alteracoes-auto";
import { log } from "@/lib/log";

/**
 * Etiqueta é sobre a CAMPANHA (o que o vendedor pediu), não o anúncio no
 * catálogo — uma campanha pausada não gasta nem gira, mesmo com o anúncio
 * "active" no catálogo. Sem campaignId resolvido = "sem_campanha" (não é erro,
 * é um anúncio que nunca foi posto em nenhuma campanha, ou a campanha não foi
 * encontrada na busca).
 */
function statusLabel(campaignId: string, campaignStatus: string): "ativo" | "pausado" | "sem_campanha" | "config_indisponivel" {
  if (!campaignId) return "sem_campanha";
  const s = campaignStatus.toLowerCase();
  if (s === "active") return "ativo";
  if (s === "paused") return "pausado";
  // Tem campanha (sabemos o id), mas não conseguimos carregar a config dela —
  // "sem campanha" aqui seria falso.
  return "config_indisponivel";
}
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { fetchOrdersLive, loadOrders, lerCustosGravados } from "@/lib/ml/orders";
import { indexarProdutos, lerBaixas, normId, vendasPorItem } from "@/lib/ml/vendas-por-anuncio";

export const maxDuration = 30;

function todayISO(offsetDays = 0): string {
  const d = new Date(Date.now() - 3 * 3600 * 1000 - offsetDays * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/**
 * A aba Ads refaz ~10 idas ao ML (métricas, campanhas, status, pedidos) e lê
 * produtos, fretes e devoluções a cada abertura — 14 s. O resultado de um
 * período não muda de minuto em minuto: fica 5 min por empresa e período.
 * `?forcar` refaz na hora (o botão de atualizar da tela).
 */
const cacheAds = new Map<string, { at: number; corpo: Record<string, unknown> }>();
const TTL_ADS = 5 * 60 * 1000;

export async function GET(req: Request) {
  // Somente leitura, e o resumo diário busca o gasto de publicidade daqui — sem
  // `allowCron` a chamada interna leva 401 e o aviso morre calado.
  const gate = await requireAccess(req, { allowCron: true, capacidade: "ver_financeiro" });
  if (gate instanceof NextResponse) return gate;

  try {
    const url = new URL(req.url);
    const from = url.searchParams.get("from") || todayISO(29);
    const to = url.searchParams.get("to") || todayISO(0);

    // A API de ADS do ML rejeita datas futuras (404) → limita o fim ao dia de
    // hoje no fuso BR. Mesma trava que o dashboard já usa.
    const hj = todayISO(0);
    const adsTo = to > hj ? hj : to;

    const chaveCache = `${gate.tenantId ?? "raiz"}|${from}|${to}`;
    const guardado = cacheAds.get(chaveCache);
    if (guardado && !url.searchParams.has("forcar") && Date.now() - guardado.at < TTL_ADS) {
      return NextResponse.json({ ...guardado.corpo, cached: true });
    }

    // Em paralelo com tudo: só pergunta ao ML quando o período inclui ontem.
    const consolidacaoPromessa = verificarConsolidacao(from, adsTo);

    let ads;
    try {
      ads = from <= adsTo ? await getAdsFullByItem(from, adsTo) : [];
    } catch {
      // Pode ser o período terminando no dia corrente (dados de hoje ainda não
      // fecharam do lado do ML). Tenta de novo terminando ontem.
      const ontem = todayISO(1);
      try {
        ads = from <= ontem ? await getAdsFullByItem(from, ontem) : [];
      } catch (e2) {
        const diag = await probeAds(from, adsTo);
        return NextResponse.json({ error: "ads_failed", details: String(e2).slice(0, 200), diag, from, to: adsTo, items: [] });
      }
    }

    // Só o que teve investimento no período — anúncio parado é poluição
    // visual aqui, e cortar cedo também poupa chamada de config (campanha)
    // pra quem nem entraria na tela.
    const totalAntesDoFiltro = ads.length;
    /**
     * Contagem ANTES do filtro: o painel do ML conta todo anúncio cadastrado
     * na campanha, inclusive o que não gastou no período ("MS, LC, TT": 3 no
     * ML, 2 no app, porque o terceiro teve R$ 0).
     */
    const anunciosCadastrados = contarAnunciosPorCampanha(
      ads.map((a) => ({ campaignId: a.campaignId, status: a.status })),
    );
    /**
     * Em que campanha está cada anúncio que não gastou: a tela não lista, mas o robô precisa
     * saber que produto está numa campanha parada (lib/domain/robo/montar-ads.ts).
     */
    const semGasto = ads.filter((a) => !(a.cost > 0) && a.campaignId && /^(active|paused)$/i.test(a.status))
      .map((a) => ({ itemId: a.itemId, title: a.title, campaignId: a.campaignId, clicks: a.clicks, prints: a.prints }));
    ads = ads.filter((a) => a.cost > 0);
    const semGastoNoPeriodo = totalAntesDoFiltro - ads.length;

    const db = getAdminDb();

    // ── Produtos (custo médio + imposto) indexados por MLB e SKU ──
    const prodSnap = await db.collection("estoque").get();
    const { porMlb, porSku, nomeDoProduto } = indexarProdutos(prodSnap.docs);

    // ── Pedidos AO VIVO (mesma fonte do dashboard) com fallback ao Firestore ──
    const fromISO = `${from}T00:00:00.000-03:00`;
    const toISO = `${to}T23:59:59.999-03:00`;
    const start = `${from}T00:00:00.000Z`, end = `${to}T23:59:59.999Z`;
    const token = await getValidMlAccessToken().catch(() => "");
    let orders = token ? await fetchOrdersLive(token, fromISO, toISO) : null;
    if (!orders) orders = await loadOrders(db, start, end, fromISO, toISO);

    // enriquece frete do cache do Firestore
    const ids = orders.map((o) => String(o.order_id ?? "")).filter(Boolean);
    const { frete: shipMap, cupom: cupomMap } = await lerCustosGravados(db, ids);
    for (const o of orders) if (o.cupom_vendedor == null) { const c = cupomMap.get(String(o.order_id)); if (c != null) o.cupom_vendedor = c; }
    for (const o of orders) if (o.shipping_cost == null) o.shipping_cost = shipMap.get(String(o.order_id)) ?? 0;

    // ── Devoluções + cancelamentos (excluídos do lucro, igual ao dashboard) ──
    const { cancelIds, devolIds } = await lerBaixas(db, start, end, fromISO, toISO);

    const { porItem: vendas, porProduto: vendasProduto } = vendasPorItem(orders, porMlb, porSku, cancelIds, devolIds);

    // Configuração de cada anúncio (orçamento, meta de ROAS, última alteração).
    // Best-effort: se falhar, os anúncios ainda saem, só sem esses campos.
    // O campaign_id que já veio junto das métricas poupa uma chamada por item.
    const mlbsAds = ads.map((a) => a.itemId).filter((s) => /^MLB\d+$/i.test(s));
    const campaignIdByItem: Record<string, string> = {};
    const costByItem: Record<string, number> = {};
    for (const a of ads) {
      const id = a.itemId.toUpperCase();
      if (a.campaignId) campaignIdByItem[id] = a.campaignId;
      costByItem[id] = a.cost;
    }
    const statusPromessa = getItemStatusByItem(mlbsAds).catch(() => ({} as Record<string, string>));
    const cfg = await getAdsSettingsByItem(mlbsAds, campaignIdByItem, costByItem, { from, to }).catch(
      () => ({
        porItem: {} as Record<string, AdSettings>, amostraCampanha: null,
        tentativas: [] as { url: string; status: number }[], campanhasEncontradas: 0,
        campanhasTotal: 0,
        campanhasResumo: [] as { id: string; name: string; status: string; gasto: number; totalAds: number; dailyBudget?: number; roasTarget?: number; atualizadaEm?: number; strategy?: string }[],
        anunciosTotal: 0, anunciosNoPeriodo: 0, anunciosContagemFalhou: false,
        campanhasOrfas: [] as string[], gastoOrfao: 0, gastoSemVinculo: 0,
        amostraCampanhaOrfa: null,
      }),
    );
    // Status do catálogo (se o anúncio em si está ativo/pausado/encerrado) —
    // vira só um dado extra no tooltip agora; a etiqueta principal é da campanha.
    const statusPorItem = await statusPromessa;

    // id → nome de TODAS as campanhas da conta, pra nomear também as fatias de
    // campanhas que não são a principal do anúncio.
    const nomePorCampanha = new Map<string, string>();
    for (const c of cfg.campanhasResumo) if (c.id) nomePorCampanha.set(String(c.id), c.name);

    const items = ads.map((a) => {
      const v = vendas.get(a.itemId) ?? { receita: 0, unidades: 0, cmv: 0, imposto: 0, taxaML: 0, envio: 0, semCusto: false };
      /**
       * Sem custo cadastrado não há lucro a afirmar. Mesma regra do
       * `diretoDisponivel` logo abaixo: marcar como indisponível em vez de
       * inventar — só que aqui o erro era inventar LUCRO, que é pior, porque
       * mandaria o vendedor colocar mais verba no anúncio.
       */
      const custoDisponivel = !v.semCusto;
      const lucroAntesAds = v.receita - v.cmv - v.imposto - v.taxaML - v.envio;
      const lucroLiquido = lucroAntesAds - a.cost; // GERAL: todas as vendas − ads

      /**
       * Lucro considerando SÓ as vendas diretas do anúncio. Aplica a margem do
       * produto (lucro/receita) sobre a receita direta — não temos CMV/taxa
       * separados por venda direta, então a proporção é a melhor aproximação.
       * Responde: o ad se paga só com o que ele converte na hora?
       *
       * Sem v.receita (produto não vinculado no Estoque, ou nenhuma venda
       * nossa achada no período — acontece mesmo o ML atribuindo venda direta
       * ao clique), a margem cai pra 0 e o cálculo virava "0 de lucro − custo
       * do ad inteiro" = -100%, puxando a soma geral pra negativo mesmo com
       * ROAS bom. Isso não é um prejuízo real, é falta de dado — marcamos
       * como indisponível em vez de inventar perda.
       */
      /**
       * ─── A MARGEM CAI NO PRODUTO QUANDO O ANÚNCIO NÃO VENDEU ──────────
       *
       * `v` são as vendas REGISTRADAS naquele MLB. Só que um produto costuma
       * ter várias listagens, e a venda que o ML atribui ao clique no anúncio
       * X entra com frequência pelo anúncio Y do mesmo produto — catálogo,
       * variação, listagem antiga.
       *
       * Medido na conta em 01–05/09: 13 dos 22 anúncios tinham R$ 0,00 de
       * venda no próprio MLB enquanto o PRODUTO vendia. Abacaxi & Hortelã:
       * R$ 0 no anúncio, R$ 192,65 no produto. Limão Caipira: R$ 0 e
       * R$ 278,20. Trot's Tradicional: R$ 0 e R$ 221,16.
       *
       * Resultado: "Lucro após ads" e "Margem" vinham "—" na maioria das
       * campanhas, e a tela não conseguia responder a única pergunta que
       * justifica ela existir.
       *
       * ─── POR QUE A TAXA, E NÃO O VALOR ────────────────────────────────
       *
       * O que se toma emprestado do produto é a MARGEM (uma proporção),
       * aplicada sobre a receita direta DO PRÓPRIO anúncio. Herdar a receita
       * faria o mesmo dinheiro contar em cada anúncio do produto e inflaria
       * o total da conta — o erro que a fatia por campanha acabou de corrigir.
       */
      // O produto do anuncio vem do mapa de MLB, que ja carrega a identidade.
      const produtoDoAnuncio = porMlb.get(normId(a.itemId))?.produtoId;
      const vProd = produtoDoAnuncio ? vendasProduto.get(produtoDoAnuncio) : undefined;
      const lucroAntesAdsProd = vProd
        ? vProd.receita - vProd.cmv - vProd.imposto - vProd.taxaML - vProd.envio
        : 0;

      /** Margem do próprio anúncio quando ele vendeu; senão, a do produto. */
      const margemItem = custoDisponivel
        ? (v.receita > 0
          ? lucroAntesAds / v.receita
          : (vProd && !vProd.semCusto && vProd.receita > 0 ? lucroAntesAdsProd / vProd.receita : 0))
        : 0;

      /**
       * Há margem utilizável — do anúncio ou do produto. Sem NENHUMA das
       * duas continua indisponível: aí é falta de dado mesmo, e inventar
       * margem zero viraria "prejuízo de 100% do investido", que não é
       * verdade.
       */
      const diretoDisponivel = custoDisponivel && margemItem !== 0;
      const lucroDiretoAntesAds = a.directSales * margemItem;
      const lucroDiretoLiquido = diretoDisponivel ? lucroDiretoAntesAds - a.cost : 0;

      const c = cfg.porItem[a.itemId.toUpperCase()];
      const mlStatus = statusPorItem[a.itemId.toUpperCase()] ?? ""; // status do catálogo — só informativo

      /**
       * Nome de CADA campanha em que este anúncio rodou. `cfg.porItem` só
       * conhece a campanha principal, então as demais (ex.: uma campanha
       * antiga que gastou no começo do período) sairiam sem nome. O resumo de
       * campanhas da conta cobre esse caso.
       */
      const campanhas = a.campanhas.map((f) => ({
        ...f,
        // Nome resolvido abaixo; `sales`/`units` já vêm da fatia e são a base
        // do ROAS que o painel do Mercado Ads mostra.
        campaignName:
          nomePorCampanha.get(f.campaignId)
          ?? (f.campaignId === (c?.campaignId ?? "") ? c?.campaignName ?? "" : "")
          ?? "",
      }));

      return {
        itemId: a.itemId, title: a.title,
        status: statusLabel(c?.campaignId ?? "", c?.status ?? ""),
        campaignId: c?.campaignId ?? "", campaignName: c?.campaignName ?? "", mlStatus,
        clicks: a.clicks, prints: a.prints, cost: a.cost,
        directSales: a.directSales, directUnits: a.directUnits,
        adSales: a.sales, adUnits: a.units,
        /**
         * "Vendas atribuidas" como o painel do Mercado Ads conta: direta +
         * assistida. NAO e `advertising_items_quantity` (o antigo adUnits) —
         * medido em 5 campanhas da conta, os dois so batem quando a venda
         * assistida e zero; no resto o app mostrava 6 contra 14 do ML.
         */
        // Unidades (o que o painel conta); itens distintos só se o ML não mandou unidade.
        adUnitsAtribuidas: a.vendasAtribuidas ?? a.directUnits + a.indirectUnits,
        indirectUnits: a.indirectUnits,
        totalSales: v.receita, totalUnits: v.unidades,
        lucroAntesAds, lucroLiquido, custoDisponivel,
        lucroDiretoAntesAds, lucroDiretoLiquido, diretoDisponivel,
        /**
         * A margem em si, e não só o lucro já multiplicado pela venda direta
         * do anúncio: a tela aplica sobre a venda que o ML atribui à CAMPANHA
         * (ver agregarPorCampanha). `null` quando não há margem — mesma regra
         * do `diretoDisponivel`.
         */
        margemAntesAds: diretoDisponivel ? margemItem : null,
        /** Quanto uma venda deixa antes do Ads, em reais: do anúncio, senão do produto. */
        lucroPorVenda: !custoDisponivel ? null
          : v.unidades > 0 ? lucroAntesAds / v.unidades
            : vProd && !vProd.semCusto && vProd.unidades > 0 ? lucroAntesAdsProd / vProd.unidades : null,
        // Configuração da campanha do anúncio (0/"" quando não achamos a campanha).
        dailyBudget: c?.dailyBudget ?? 0,
        roasTarget: c?.roasTarget ?? 0,
        acosTarget: c?.acosTarget ?? 0,
        campanhas,
      };
      // Sem campanha vai pro fim da lista, não importa o investimento — é
      // ruído pra quem quer olhar o que está rodando de verdade primeiro.
    }).sort((x, y) => {
      const semA = x.status === "sem_campanha" ? 1 : 0;
      const semB = y.status === "sem_campanha" ? 1 : 0;
      if (semA !== semB) return semA - semB;
      return y.cost - x.cost;
    });

    /**
     * Reconciliação com o dashboard. A tabela cobre SÓ os itens anunciados, mas
     * o rótulo "Geral (todas as vendas)" dava a entender que o total era o
     * faturamento inteiro do período — e não é: R$ 9.465 dos itens anunciados
     * contra R$ 12.040 de faturamento líquido do dashboard. Os dois estão
     * certos e medem coisas diferentes; devolvendo o total da conta, a tela
     * consegue dizer quanto do faturamento esses anúncios representam em vez de
     * deixar o vendedor achar que um dos números está quebrado.
     */
    let receitaConta = 0, unidadesConta = 0, lucroContaAntesAds = 0, receitaSemCusto = 0;
    for (const v of vendas.values()) {
      receitaConta += v.receita;
      unidadesConta += v.unidades;
      /**
       * Receita sem custo cadastrado fica FORA do lucro, e é devolvida à parte
       * pra tela poder dizer por que a soma não fecha. Somá-la com CMV zero
       * inflava o lucro da conta aqui e fazia esta aba discordar do Dashboard,
       * que sempre excluiu esses itens.
       */
      if (v.semCusto) { receitaSemCusto += v.receita; continue; }
      lucroContaAntesAds += v.receita - v.cmv - v.imposto - v.taxaML - v.envio;
    }

    /**
     * Alteração de campanha vira registro sozinha (lib/ml/ads-alteracoes-auto.ts).
     * Roda em toda leitura — inclusive a do resumo diário (cron), então não
     * depende de alguém abrir a aba. Falhar aqui não derruba a tela.
     */
    if (cfg.campanhasResumo.length > 0) {
      const produtoDaCampanha = new Map<string, { id: string; nome: string }>();
      for (const [itemId, s] of Object.entries(cfg.porItem)) {
        const pid = porMlb.get(normId(itemId))?.produtoId;
        if (s.campaignId && pid && !produtoDaCampanha.has(s.campaignId)) {
          produtoDaCampanha.set(s.campaignId, { id: pid, nome: nomeDoProduto.get(pid) || pid });
        }
      }
      await registrarAlteracoesDeCampanha(db, cfg.campanhasResumo.map((c) => ({
        id: String(c.id), nome: c.name, atualizadaEm: c.atualizadaEm ?? 0,
        orcamento: c.dailyBudget ?? 0, roas: c.roasTarget ?? 0, status: c.status ?? "", estrategia: c.strategy ?? "",
      })), produtoDaCampanha).catch((erro) => log.error("ads", { mensagem: "registro automático de alteração de campanha falhou", erro }));
    }

    // amostraCampanha: primeira campanha crua devolvida pelo ML — se
    // orçamento/ROAS vierem 0, mostra o objeto para achar o campo certo sem
    // chutar. cfgDiag: status HTTP das URLs de campanhas tentadas — se
    // nenhuma respondeu 200, o problema é o endpoint, não o nome do campo.
    const corpo = {
      items, from, to,
      semGastoNoPeriodo, // quantos anúncios ficaram de fora por não ter investido
      semGasto,
      cfgAmostra: { campanha: cfg.amostraCampanha, campanhaOrfa: cfg.amostraCampanhaOrfa },
      cfgDiag: cfg.tentativas,
      campanhasEncontradas: cfg.campanhasEncontradas,
      campanhasTotal: cfg.campanhasTotal,
      /**
       * `anunciosCadastrados` vem da listagem das métricas (todos os anúncios
       * do período, com a campanha atual de cada um). A contagem antiga
       * (`totalAds`, busca filtrada por campanha) errava — 0 em "MS, LC, TT",
       * 2 em campanhas que têm 1 — e fica só como fallback.
       */
      campanhasResumo: cfg.campanhasResumo.map((c) => ({
        ...c,
        anunciosCadastrados: anunciosCadastrados.get(String(c.id)) ?? (anunciosCadastrados.size > 0 ? 0 : c.totalAds),
      })),
      /**
       * O ML ainda não liberou ONTEM na API pública (ver ads-consolidacao.ts).
       * A tela usa isto pra não confundir dia faltando com anúncio rateado.
       */
      consolidacao: await consolidacaoPromessa,
      anunciosTotal: cfg.anunciosTotal,
      anunciosNoPeriodo: cfg.anunciosNoPeriodo,
      anunciosContagemFalhou: cfg.anunciosContagemFalhou,
      campanhasOrfas: cfg.campanhasOrfas,
      gastoOrfao: cfg.gastoOrfao,
      gastoSemVinculo: cfg.gastoSemVinculo,
      conta: {
        receita: receitaConta, unidades: unidadesConta,
        lucroAntesAds: lucroContaAntesAds, itens: vendas.size,
        receitaSemCusto,
      },
    };
    cacheAds.set(chaveCache, { at: Date.now(), corpo });
    for (const [k, v] of cacheAds) if (Date.now() - v.at > TTL_ADS) cacheAds.delete(k);
    return NextResponse.json(corpo);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: "unexpected", details: msg, items: [] }, { status: 500 });
  }
}
