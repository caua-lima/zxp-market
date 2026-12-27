import "server-only";
import { getMlAccessToken } from "@/app/api/ml/token";
import { montarCampanhas, diaAVenda, type AnuncioDoRobo, type AnuncioParado, type EnvioACaminho, type ItemDoAds, type ProdutoDoRobo, type ResumoDaCampanha, type VendasDoMes } from "@/lib/domain/robo/montar-ads";
import { diasEntre, REGRAS_ADS, type CampanhaDoRobo, type RegrasAds } from "@/lib/domain/robo/regras-ads";
import { diaDaColeta, situacaoDoEnvio, type EnvioFullML } from "@/lib/domain/envios-full-ml";
import { somarDias } from "@/lib/domain/periodos";
import { custoNaData, impostoNaData, type AdsAlteracao } from "@/lib/domain/types";
import { getAdminDb } from "@/lib/firebase/admin";
import { relogioDeSaoPaulo } from "@/lib/financeiro/lembretes";
import { log } from "@/lib/log";
import { COLECAO_ENVIOS_ML, DOC_DA_SYNC } from "@/lib/ml/envios-full-sync";
import { fetchML } from "@/lib/ml/fetch-ml";
import { anuncioDaLinha, urlDeItens, type LinhaDoLote } from "@/lib/ml/itens-em-lote";

/**
 * O que o robô lê para decidir o Ads: os últimos 5 dias, sempre, qualquer que seja o
 * período da tela. A conta de margem é a da aba Ads (a mesma rota), o estoque é ao vivo
 * e o ritmo de venda é o da previsão do Estoque. Só leitura: o robô não mexe no ML.
 *
 * Economia: as duas rotas têm cache próprio, o estoque sai em 3 chamadas para a loja
 * toda, e a ficha pronta fica 5 min na memória.
 */
export type AdsDoRobo = {
  hoje: string;
  de: string;
  ate: string;
  /** Hora de Brasília na leitura, com fração: 14,5 = 14h30. */
  hora: number;
  lidoEm: number;
  /** O ML ainda não contou as vendas de ontem. */
  faltaOntem: boolean;
  regras: RegrasAds;
  campanhas: CampanhaDoRobo[];
};
export type LeituraDoAds = { ok: true; ads: AdsDoRobo } | { ok: false; texto: string };

const TTL = 5 * 60_000;
/** Mudança mais velha que isto não segura mais nada. */
const DIAS_DE_HISTORICO = 20;
const cache = new Map<string, AdsDoRobo>();

/** Lê o estoque de todos os anúncios em blocos de 20. Quem não respondeu volta em `naoLidos`. */
async function estoqueAoVivo(token: string, mlbs: readonly string[]): Promise<{ anuncios: Record<string, AnuncioDoRobo>; naoLidos: string[] }> {
  const anuncios: Record<string, AnuncioDoRobo> = {}, naoLidos: string[] = [];
  const ler = async (ids: string[]) => {
    const r = await fetchML(urlDeItens(ids, "id,available_quantity,status,shipping,inventory_id,item_relations,date_created"), { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" }).catch(() => null);
    return r?.ok ? ((await r.json().catch(() => null)) as LinhaDoLote[] | null) : null;
  };
  const guardar = (linhas: LinhaDoLote[]) => {
    for (const linha of linhas) {
      const b = anuncioDaLinha(linha);
      if (!b) continue;
      const id = String(b.id).toUpperCase(), rel = Array.isArray(b.item_relations) ? (b.item_relations as { id?: string }[]).map((r) => String(r?.id ?? "").toUpperCase()).filter(Boolean) : [];
      anuncios[id] = {
        available: Number(b.available_quantity ?? 0), logistic: String((b.shipping as Record<string, unknown> | undefined)?.logistic_type ?? ""), status: String(b.status ?? ""),
        inventoryId: String(b.inventory_id ?? ""), ...(rel.length ? { poolProprio: [id, ...rel].sort().join("+") } : {}), criadoEm: Date.parse(String(b.date_created ?? "")) || 0,
      };
    }
  };
  const blocos: string[][] = [];
  for (let i = 0; i < mlbs.length; i += 20) blocos.push(mlbs.slice(i, i + 20));
  await Promise.all(blocos.map(async (ids) => {
    const linhas = (await ler(ids)) ?? (await ler(ids));
    if (!linhas) { naoLidos.push(...ids); return; }
    guardar(linhas);
    // Faltou no lote: pergunta sozinho. Se o ML diz que não existe (404), está fora mesmo.
    for (const id of ids.filter((x) => !anuncios[x])) {
      const uma = await ler([id]);
      if (uma) guardar(uma);
      if (!anuncios[id] && Number(uma?.[0]?.status_code ?? uma?.[0]?.code ?? 0) !== 404) naoLidos.push(id);
    }
  }));
  return { anuncios, naoLidos };
}

export async function lerAdsDoRobo(req: Request, tenantId: string | null | undefined, { forcar = false, regras = REGRAS_ADS, agora = Date.now() }: { forcar?: boolean; regras?: RegrasAds; agora?: number } = {}): Promise<LeituraDoAds> {
  const { dia: hoje } = relogioDeSaoPaulo(agora), chave = `${tenantId ?? "raiz"}|${hoje}|${JSON.stringify(regras)}`;
  const guardado = cache.get(chave);
  if (guardado && !forcar && agora - guardado.lidoEm < TTL) return { ok: true, ads: guardado };

  const de = somarDias(hoje, -(regras.dias - 1)), db = getAdminDb();
  const headers = { authorization: req.headers.get("authorization") ?? "" };
  const interna = async <T,>(caminho: string): Promise<T | null> => {
    const r = await fetch(new URL(caminho, req.url), { headers, cache: "no-store" }).catch(() => null);
    return r?.ok ? ((await r.json().catch(() => null)) as T | null) : null;
  };

  const produtosPromessa = db.collection("estoque").get();
  const estoquePromessa = Promise.all([produtosPromessa, getMlAccessToken().catch(() => null)]).then(([snap, token]) => {
    const mlbs = [...new Set(snap.docs.flatMap((d) => mlbsDe(d.data())))];
    return token ? estoqueAoVivo(token, mlbs) : null;
  }).catch(() => null);

  const adsPromessa = interna<{ error?: string; details?: string; items?: ItemDoAds[]; semGasto?: AnuncioParado[]; campanhasResumo?: ResumoDaCampanha[]; consolidacao?: { pendente?: boolean } | null }>(`/api/ml/ads?from=${de}&to=${hoje}${forcar ? "&forcar=1" : ""}`);
  const [ads, previsao, snapProdutos, historico, snapEnvios, estoque] = await Promise.all([
    adsPromessa,
    interna<{ error?: string; dias?: number; vendas?: Record<string, number>; vendasPorMlb?: Record<string, number>; financeiro?: VendasDoMes["financeiro"] }>("/api/ml/estoque-forecast?dias=30"),
    produtosPromessa,
    // Depois do Ads: é a leitura dele que registra a mudança que a pessoa acabou de fazer no ML.
    adsPromessa.then(() => db.collection("ads_alteracoes").where("createdAt", ">=", agora - DIAS_DE_HISTORICO * 86_400_000).get()),
    db.collection(COLECAO_ENVIOS_ML).get().catch(() => null),
    estoquePromessa,
  ]);
  if (!ads || ads.error || !ads.campanhasResumo?.length) {
    log.error("robo", { mensagem: "não leu o Ads dos últimos dias", erro: ads?.error ?? "sem resposta" });
    return { ok: false, texto: "Não consegui ler o Ads no Mercado Livre agora. Tente de novo em um minuto." };
  }

  const produtos: ProdutoDoRobo[] = snapProdutos.docs.map((d) => {
    const p = d.data();
    return {
      id: String(p.id ?? d.id), name: String(p.name ?? d.id), grupo: p.grupo ? String(p.grupo) : undefined, mlbs: mlbsDe(p), ativo: p.ativo !== false, estoqueDividido: p.estoqueDividido === true,
      ...(p.canal === "full" || p.canal === "agencias" ? { canal: p.canal as "full" | "agencias" } : {}), custo: custoNaData(p, hoje), impostoPct: impostoNaData(p, hoje),
    };
  }).filter((p) => p.ativo);

  const envios: EnvioACaminho[] = (snapEnvios?.docs ?? []).filter((d) => d.id !== DOC_DA_SYNC).flatMap((d) => {
    const e = d.data() as EnvioFullML, coleta = diaDaColeta(e);
    if (!coleta || !["agendado", "travado", "recebendo"].includes(situacaoDoEnvio(e, agora)) || diasEntre(coleta, hoje) > 15) return [];
    return [{ dia: diaAVenda(coleta, hoje), itens: (e.produtos ?? []).map((p) => ({ mlb: p.itemId, unidades: Math.max(p.declarado - p.aVenda, 0) })) }];
  });

  const faltaOntem = ads.consolidacao?.pendente === true;
  const pronta: AdsDoRobo = {
    hoje, de, ate: hoje, hora: horaDeSaoPaulo(agora), lidoEm: agora, faltaOntem, regras,
    campanhas: montarCampanhas({
      hoje, itens: ads.items ?? [], parados: ads.semGasto ?? [], campanhas: ads.campanhasResumo, faltaOntem, historico: historico.docs.map((d) => d.data() as AdsAlteracao),
      produtos, anuncios: estoque?.anuncios ?? null, naoLidos: estoque?.naoLidos ?? [],
      vendas: previsao && !previsao.error && previsao.vendas ? { dias: previsao.dias ?? 30, porProduto: previsao.vendas, porMlb: previsao.vendasPorMlb ?? {}, financeiro: previsao.financeiro ?? {} } : null,
      envios,
    }),
  };
  cache.set(chave, pronta);
  for (const [k, v] of cache) if (agora - v.lidoEm > TTL) cache.delete(k);
  return { ok: true, ads: pronta };
}

function mlbsDe(p: FirebaseFirestore.DocumentData): string[] {
  const lista: string[] = Array.isArray(p.mlbs) && p.mlbs.length ? p.mlbs.map(String) : p.mlb ? [String(p.mlb)] : [];
  return lista.map((m) => m.trim().toUpperCase()).filter(Boolean).map((m) => (m.startsWith("MLB") ? m : `MLB${m}`));
}

/** 14h30 → 14,5. */
function horaDeSaoPaulo(agora: number): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(agora).split(":").map(Number);
  return h + m / 60;
}
