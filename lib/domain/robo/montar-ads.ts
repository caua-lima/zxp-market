/**
 * Junta o que o Dash já lê (Ads, estoque ao vivo, ritmo de venda, histórico e envios pro
 * Full) na ficha de cada campanha que o robô decide. Puro: quem lê é lib/robo/ads.ts.
 *
 * O que não deu para ler vira "não sei" (null), nunca zero: estoque que não veio não é
 * estoque zerado, e um zero aqui mandaria pausar campanha boa.
 */
import { agregarPorCampanha, type ItemParaCampanha, type MetricasReais } from "../ads-campaigns";
import { nomeDoGrupo, resumirGrupo, type AnuncioConsulta, type ProdutoConsulta } from "../estoque-consulta";
import { canalDaLogistica, type Canal } from "../grupo-produto";
import { hojeNaOperacao, somarDias } from "../periodos";
import type { AdsAlteracao } from "../types";
import { ultimasMexidas } from "./mexidas";
import { diasEntre, type CampanhaDoRobo, type EstoqueDaCampanha } from "./regras-ads";

export type ItemDoAds = ItemParaCampanha & {
  itemId: string;
  title: string;
  custoDisponivel: boolean;
  /** Quanto uma venda deixa antes do Ads. null = não vendeu no período ou sem custo. */
  lucroPorVenda?: number | null;
};
export type AnuncioParado = { itemId: string; title: string; campaignId: string; clicks: number; prints: number };
export type ResumoDaCampanha = {
  id: string; name: string; nomeBruto?: string; status: string;
  dailyBudget?: number; roasTarget?: number; anunciosCadastrados?: number;
  real?: MetricasReais | null;
};
export type AnuncioDoRobo = AnuncioConsulta & { criadoEm?: number };
export type ProdutoDoRobo = ProdutoConsulta & { custo: number; impostoPct: number };
export type VendasDoMes = {
  dias: number;
  porProduto: Record<string, number>;
  porMlb: Record<string, number>;
  /** Realizado por produto nos mesmos dias. */
  financeiro: Record<string, { receita: number; taxaML: number; frete: number; unidades: number }>;
};
/** Um envio que ainda vai chegar no Full. */
export type EnvioACaminho = { dia: string; itens: { mlb: string; unidades: number }[] };

export type DadosDoAds = {
  hoje: string;
  itens: readonly ItemDoAds[];
  parados: readonly AnuncioParado[];
  campanhas: readonly ResumoDaCampanha[];
  /** O ML ainda não contou as vendas de ontem. */
  faltaOntem: boolean;
  historico: readonly AdsAlteracao[];
  produtos: readonly ProdutoDoRobo[];
  /** Estoque ao vivo por anúncio. null = a leitura falhou inteira. */
  anuncios: Readonly<Record<string, AnuncioDoRobo>> | null;
  /** Anúncios que o ML não respondeu: o estoque deles é desconhecido. */
  naoLidos: readonly string[];
  vendas: VendasDoMes | null;
  envios: readonly EnvioACaminho[];
};

const mlbDe = (s: string) => { const u = s.trim().toUpperCase(); return u.startsWith("MLB") ? u : `MLB${u}`; };
const statusDe = (s: string): CampanhaDoRobo["status"] => (/^active$/i.test(s) ? "ativa" : /^(paused|hold)$/i.test(s) ? "pausada" : "desconhecida");
const canalPeloNome = (nome: string): Canal | null => (/\bfull\b/i.test(nome) ? "full" : /ag[eê]ncia/i.test(nome) ? "agencias" : null);

/** Quanto uma unidade deixou, em média, nas vendas do mês (depois de taxa, frete, custo e imposto). */
export function lucroMedioPorVenda(p: ProdutoDoRobo | undefined, v: VendasDoMes | null): number | null {
  const f = p && v?.financeiro[p.id];
  if (!f || !(f.unidades > 0) || !(p.custo > 0)) return null;
  const ticket = f.receita / f.unidades;
  return ticket - (f.taxaML + f.frete) / f.unidades - p.custo - ticket * (p.impostoPct / 100);
}

export function montarCampanhas(d: DadosDoAds): CampanhaDoRobo[] {
  const reais = new Map<string, MetricasReais>();
  for (const c of d.campanhas) {
    if (c.id && c.real) reais.set(String(c.id), { ...c.real, nome: c.name, nomeBruto: c.nomeBruto, anunciosCadastrados: c.anunciosCadastrados, dailyBudget: c.dailyBudget, roasTarget: c.roasTarget });
  }
  // A mesma conta da tela, no modo "Publicidade direta".
  const contas = new Map(agregarPorCampanha([...d.itens], "pub", reais, { campanhasDefasadas: d.faltaOntem }).map((c) => [c.campaignId, c]));

  const produtoPorMlb = new Map<string, ProdutoDoRobo>();
  for (const p of d.produtos) for (const m of p.mlbs) produtoPorMlb.set(mlbDe(m), p);
  const doGrupo = (g: string) => d.produtos.filter((p) => nomeDoGrupo(p) === g);
  const naoLidos = new Set(d.naoLidos.map(mlbDe));

  function estoqueDe(mlb: string): (EstoqueDaCampanha & { canal: Canal }) | null {
    const p = produtoPorMlb.get(mlb), canal = canalDaLogistica(d.anuncios?.[mlb]?.logistic);
    if (!p || !canal || !d.anuncios || !d.vendas) return null;
    const g = nomeDoGrupo(p);
    // Um anúncio do grupo sem leitura deixaria o estoque menor do que é.
    if (doGrupo(g).some((x) => x.mlbs.some((m) => naoLidos.has(mlbDe(m))))) return null;
    const r = resumirGrupo(g, d.produtos, d.anuncios, d.vendas.porProduto, d.vendas.dias, d.vendas.porMlb);
    const mlbsDoGrupo = new Set(doGrupo(g).flatMap((x) => x.mlbs.map(mlbDe)));
    const chega = canal !== "full" ? null : d.envios
      .map((e) => ({ dia: e.dia, unidades: e.itens.reduce((s, i) => s + (mlbsDoGrupo.has(mlbDe(i.mlb)) ? i.unidades : 0), 0) }))
      .filter((e) => e.unidades > 0).sort((a, b) => a.dia.localeCompare(b.dia))[0] ?? null;
    return canal === "full" ? { canal, unidades: r.full, dias: r.diasDeCoberturaFull, chegando: chega, ...(r.agencias > 0 ? { emCasa: r.agencias } : {}) } : { canal, unidades: r.agencias, dias: r.diasDeCoberturaAgencias, chegando: null };
  }

  function idadeDe(mlb: string): number | null {
    const p = produtoPorMlb.get(mlb);
    const datas = (p ? doGrupo(nomeDoGrupo(p)).flatMap((x) => x.mlbs.map(mlbDe)) : [mlb]).map((m) => d.anuncios?.[m]?.criadoEm ?? 0).filter((t) => t > 0);
    return datas.length ? Math.max(diasEntre(hojeNaOperacao(Math.min(...datas)), d.hoje), 0) : null;
  }

  return d.campanhas.filter((c) => c.id).map((c): CampanhaDoRobo => {
    const id = String(c.id), conta = contas.get(id);
    const gastaram = d.itens.filter((i) => String(i.campaignId) === id);
    const mlbs = [...new Set([...gastaram.map((i) => i.itemId), ...d.parados.filter((p) => String(p.campaignId) === id).map((p) => p.itemId)].map(mlbDe))];

    const estoques = mlbs.map(estoqueDe);
    // Mais de um produto: pausar só faz sentido se TODOS estão acabando, e soltar só se nenhum está curto.
    const lidos = estoques.filter((e) => e != null);
    const folga = (e: EstoqueDaCampanha) => (e.unidades <= 0 ? -1 : e.dias ?? Infinity);
    const completo = lidos.length > 0 && lidos.length === mlbs.length;
    const maisFolgado = completo ? lidos.reduce((a, b) => (folga(b) > folga(a) ? b : a)) : null;
    const maisCurto = completo ? lidos.reduce((a, b) => (folga(b) < folga(a) ? b : a)) : null;
    const nomeDe = (e: (typeof estoques)[number]) => { const p = produtoPorMlb.get(mlbs[estoques.indexOf(e)]); return p ? nomeDoGrupo(p) : ""; };

    const lucros = mlbs.map((m) => gastaram.find((i) => mlbDe(i.itemId) === m)?.lucroPorVenda ?? lucroMedioPorVenda(produtoPorMlb.get(m), d.vendas)).filter((v): v is number => v != null);
    const idades = mlbs.map(idadeDe).filter((v): v is number => v != null);
    const mexidas = ultimasMexidas(d.historico, id);
    const antes = conta?.margemAntesAds;

    return {
      id, nome: c.name.trim(), produtos: [...new Set(mlbs.map((m) => produtoPorMlb.get(m)).filter((p) => p != null).map(nomeDoGrupo))], status: statusDe(c.status), canal: maisFolgado?.canal ?? canalPeloNome(c.name), anuncios: c.anunciosCadastrados ?? null,
      verba: c.dailyBudget || conta?.dailyBudget || 0, roasAlvo: c.roasTarget || conta?.roasTarget || 0,
      gasto: conta?.cost ?? 0, cliques: conta?.clicks ?? 0, impressoes: conta?.prints ?? 0,
      receitaDireta: conta?.receita ?? 0, vendasDiretas: conta?.unidades ?? 0, lucroDireto: conta?.lucroAposAds ?? null, margemDireta: conta?.margem ?? null,
      margemAntesAds: antes == null ? null : antes * 100,
      // Campanha com mais de um produto: o que a venda mais barata deixa, para não esperar demais.
      lucroDeUmaVenda: lucros.length ? Math.min(...lucros) : null,
      semCusto: gastaram.length > 0 && gastaram.every((i) => !i.custoDisponivel),
      faltaOntem: conta?.receitaParcial ?? false,
      vendaEstimada: conta?.atribuicaoIncerta === true && !conta.receitaParcial,
      mudouRoas: mexidas.roas, mudouVerba: mexidas.verba,
      diasDoProduto: idades.length ? Math.max(...idades) : null,
      estoque: maisFolgado && maisCurto ? {
        unidades: maisFolgado.unidades, dias: maisFolgado.dias, chegando: maisFolgado.chegando, ...(maisFolgado.emCasa ? { emCasa: maisFolgado.emCasa } : {}),
        ...(maisCurto !== maisFolgado && folga(maisCurto) < Infinity ? { curto: { nome: nomeDe(maisCurto), unidades: maisCurto.unidades, dias: maisCurto.unidades <= 0 ? 0 : maisCurto.dias } } : {}),
      } : null,
    };
  });
}

/** Na lista do dia: o que está ligado, ou gastou nos 5 dias. O resto só aparece se perguntarem pelo nome. */
export const noRadar = (c: CampanhaDoRobo) => c.status === "ativa" || c.gasto > 0;

/** O dia em que um envio pro Full deve estar à venda: a coleta mais uns dias, e nunca no passado. */
export const DIAS_ATE_VENDER_NO_FULL = 3;
export const diaAVenda = (coleta: string, hoje: string) => { const d = somarDias(coleta, DIAS_ATE_VENDER_NO_FULL); return d > hoje ? d : somarDias(hoje, 1); };
