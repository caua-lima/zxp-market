/**
 * Junta o que o Dash já lê (Ads, estoque ao vivo, ritmo de venda, histórico e envios pro
 * Full) na ficha de cada campanha que o robô decide. Puro: quem lê é lib/robo/ads.ts.
 *
 * O que não deu para ler vira "não sei" (null), nunca zero: estoque que não veio não é
 * estoque zerado, e um zero aqui mandaria parar de olhar campanha boa.
 */
import { agregarPorCampanha, type ItemParaCampanha, type MetricasReais } from "../ads-campaigns";
import { recorteDoProduto } from "../margem-sem-produtos";
import { nomeDoGrupo, resumirGrupo, type AnuncioConsulta, type ProdutoConsulta } from "../estoque-consulta";
import { canalDaLogistica, type Canal } from "../grupo-produto";
import { hojeNaOperacao, somarDias } from "../periodos";
import type { AdsAlteracao } from "../types";
import { acharCampanhas } from "./entender";
import { mudancaDeVerdade } from "../ads-aprendizado";
import { horaNaOperacao, ultimasMexidas } from "./mexidas";
import type { DadosDaReposicao } from "./reposicao-full";
import { acabandoSemReposicao, diasEntre, type CampanhaDoRobo, type EmPromocao, type EstoqueDaCampanha } from "./regras-ads";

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
  /** A última alteração no ML (ms): a do selo "Aprendendo". */
  atualizadaEm?: number;
  real?: MetricasReais | null;
};
/** `cheio`: o preço sem promoção. Igual ao `preco` quando não está em nenhuma. */
export type AnuncioDoRobo = AnuncioConsulta & { criadoEm?: number; preco?: number; cheio?: number };
/** Um produto num canal, com ou sem campanha: serve para saber o que está acabando e o que está em promoção. */
export type EstoqueNoCanal = { produto: string; canal: Canal; /** null = não consegui ler. */ estoque: EstoqueDaCampanha | null; promocao?: EmPromocao | null; queima?: string; /** Só no Full: o que a conta do envio precisa. */ reposicao?: DadosDaReposicao };
export type ProdutoDoRobo = ProdutoConsulta & { custo: number; impostoPct: number };
export type VendasDoMes = {
  dias: number;
  porProduto: Record<string, number>;
  porMlb: Record<string, number>;
  /** Realizado por produto nos mesmos dias. */
  financeiro: Record<string, { receita: number; taxaML: number; frete: number; unidades: number }>;
};
/** Um envio que ainda vai chegar no Full. */
export type EnvioACaminho = { dia: string; /** Ainda dá para editar: as unidades continuam contando no estoque de casa. */ emCasa?: boolean; itens: { mlb: string; unidades: number }[] };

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

type DadosDoEstoque = Pick<DadosDoAds, "hoje" | "produtos" | "anuncios" | "naoLidos" | "vendas" | "envios">;

/** O estoque, o preço e a idade de cada produto num canal, a partir do que foi lido. */
function leitorDeProdutos(d: DadosDoEstoque) {
  const produtoPorMlb = new Map<string, ProdutoDoRobo>();
  for (const p of d.produtos) for (const m of p.mlbs) produtoPorMlb.set(mlbDe(m), p);
  const mlbsDoGrupo = new Map<string, string[]>();
  for (const p of d.produtos) mlbsDoGrupo.set(nomeDoGrupo(p), [...new Set([...(mlbsDoGrupo.get(nomeDoGrupo(p)) ?? []), ...p.mlbs.map(mlbDe)])]);
  const naoLidos = new Set(d.naoLidos.map(mlbDe));
  const canalDe = (mlb: string) => canalDaLogistica(d.anuncios?.[mlb]?.logistic);
  const doGrupo = (g: string) => mlbsDoGrupo.get(g) ?? [];

  function estoqueDe(g: string, canal: Canal): EstoqueDaCampanha | null {
    // Um anúncio do grupo sem leitura deixaria o estoque menor do que é.
    if (!d.anuncios || !d.vendas || doGrupo(g).some((m) => naoLidos.has(m))) return null;
    const r = resumirGrupo(g, d.produtos, d.anuncios, d.vendas.porProduto, d.vendas.dias, d.vendas.porMlb);
    if (canal !== "full") return { unidades: r.agencias, dias: r.diasDeCoberturaAgencias, chegando: null };
    const mlbs = new Set(doGrupo(g));
    const chegando = d.envios.map((e) => ({ dia: e.dia, unidades: e.itens.reduce((s, i) => s + (mlbs.has(mlbDe(i.mlb)) ? i.unidades : 0), 0) }))
      .filter((e) => e.unidades > 0).sort((a, b) => a.dia.localeCompare(b.dia))[0] ?? null;
    return { unidades: r.full, dias: r.diasDeCoberturaFull, chegando, ...(r.agencias > 0 ? { emCasa: r.agencias } : {}) };
  }

  /** O ritmo do Full, tudo que está a caminho e o que sobra em casa. */
  function reposicaoDe(g: string): DadosDaReposicao | undefined {
    if (!d.anuncios || !d.vendas) return undefined;
    const r = resumirGrupo(g, d.produtos, d.anuncios, d.vendas.porProduto, d.vendas.dias, d.vendas.porMlb), mlbs = new Set(doGrupo(g));
    const indo = (envios: readonly EnvioACaminho[]) => envios.reduce((s, e) => s + e.itens.reduce((n, i) => n + (mlbs.has(mlbDe(i.mlb)) ? i.unidades : 0), 0), 0);
    return { porDia: r.mediaDiaFull, aCaminho: indo(d.envios), emCasa: doGrupo(g).some((m) => canalDe(m) === "agencias") ? r.agencias : null, separado: indo(d.envios.filter((e) => e.emCasa)), porDiaEmCasa: r.mediaDiaAgencias ?? 0 };
  }

  /** Todos os anúncios no ar do produto naquele canal, e não só o que está na campanha: o estoque é o mesmo. */
  function promocaoDe(g: string, canal: Canal): EmPromocao | null | undefined {
    const lidos = doGrupo(g).filter((m) => canalDe(m) === canal).flatMap((m) => { const { status, preco, cheio } = d.anuncios![m]; return status === "active" && preco && cheio ? [{ preco, cheio }] : []; });
    const nela = lidos.filter((a) => a.cheio - a.preco > 0.009).sort((a, b) => a.preco - b.preco);
    return nela.length ? { ...nela[0], anuncios: nela.length } : lidos.length ? null : undefined;
  }

  return { produtoPorMlb, grupos: [...mlbsDoGrupo.keys()], doGrupo, canalDe, estoqueDe, reposicaoDe, promocaoDe, queimaDe: (g: string) => recorteDoProduto(g, d.hoje)?.motivo };
}

/**
 * Todos os produtos com anúncio no ar, canal por canal, mesmo os que não estão em campanha
 * nenhuma. E os que acabaram: o ML tira o anúncio do ar, mas é deles que se pergunta.
 */
export function montarEstoques(d: DadosDoEstoque): EstoqueNoCanal[] {
  const p = leitorDeProdutos(d);
  return p.grupos.flatMap((g) => (["full", "agencias"] as const).flatMap((canal): EstoqueNoCanal[] => {
    const dele = p.doGrupo(g).filter((m) => p.canalDe(m) === canal), noAr = dele.some((m) => d.anuncios?.[m]?.status === "active"), estoque = dele.length ? p.estoqueDe(g, canal) : null;
    // Fora do ar só conta o que acabou agora: vendeu no mês, ou tem mais chegando. Anúncio parado há tempos não é notícia.
    if (!noAr && !(estoque && estoque.unidades <= 0 && (estoque.dias != null || estoque.chegando))) return [];
    const queima = p.queimaDe(g), reposicao = canal === "full" && estoque ? p.reposicaoDe(g) : undefined;
    return [{ produto: g, canal, estoque, promocao: p.promocaoDe(g, canal), ...(queima ? { queima } : {}), ...(reposicao ? { reposicao } : {}) }];
  }));
}

export function montarCampanhas(d: DadosDoAds): CampanhaDoRobo[] {
  const reais = new Map<string, MetricasReais>();
  for (const c of d.campanhas) {
    if (c.id && c.real) reais.set(String(c.id), { ...c.real, nome: c.name, nomeBruto: c.nomeBruto, anunciosCadastrados: c.anunciosCadastrados, dailyBudget: c.dailyBudget, roasTarget: c.roasTarget });
  }
  // A mesma conta da tela, no modo "Publicidade direta".
  const contas = new Map(agregarPorCampanha([...d.itens], "pub", reais, { campanhasDefasadas: d.faltaOntem }).map((c) => [c.campaignId, c]));

  const { produtoPorMlb, grupos, doGrupo, canalDe, estoqueDe: doProduto, promocaoDe, queimaDe } = leitorDeProdutos(d);
  /** A campanha ficou vazia: de que produto ela era, pelo nome. Só vale quando dá um só. */
  function produtoDoNome(nome: string): string | null {
    const achados = canalPeloNome(nome) ? acharCampanhas(nome, grupos.map((g) => ({ id: g, nome: g, produtos: [], canal: null }))) : [];
    return achados.length === 1 ? achados[0] : null;
  }
  function estoqueDe(mlb: string): (EstoqueDaCampanha & { canal: Canal; produto: string }) | null {
    const p = produtoPorMlb.get(mlb), canal = canalDe(mlb), e = p && canal && doProduto(nomeDoGrupo(p), canal);
    return e ? { ...e, canal, produto: nomeDoGrupo(p) } : null;
  }

  function idadeDe(mlb: string): number | null {
    const p = produtoPorMlb.get(mlb);
    const datas = (p ? doGrupo(nomeDoGrupo(p)) : [mlb]).map((m) => d.anuncios?.[m]?.criadoEm ?? 0).filter((t) => t > 0);
    return datas.length ? Math.max(diasEntre(hojeNaOperacao(Math.min(...datas)), d.hoje), 0) : null;
  }

  return d.campanhas.filter((c) => c.id).map((c): CampanhaDoRobo => {
    const id = String(c.id), conta = contas.get(id);
    const gastaram = d.itens.filter((i) => String(i.campaignId) === id);
    const mlbs = [...new Set([...gastaram.map((i) => i.itemId), ...d.parados.filter((p) => String(p.campaignId) === id).map((p) => p.itemId)].map(mlbDe))];

    const estoques = mlbs.map(estoqueDe);
    // Mais de um produto: a campanha só está acabando se TODOS estão, e soltar só se nenhum está curto.
    const lidos = estoques.filter((e) => e != null);
    const folga = (e: EstoqueDaCampanha) => (e.unidades <= 0 ? -1 : e.dias ?? Infinity);
    const completo = lidos.length > 0 && lidos.length === mlbs.length;
    const maisFolgado = completo ? lidos.reduce((a, b) => (folga(b) > folga(a) ? b : a)) : null;
    const maisCurto = completo ? lidos.reduce((a, b) => (folga(b) < folga(a) ? b : a)) : null;
    // Todos os produtos dela em queima: só aí a promoção fica. Com um de fora, vale a regra geral.
    const daCampanha = [...new Set(lidos.map((e) => e.produto))], queimas = daCampanha.map(queimaDe), queima = queimas.length && queimas.every(Boolean) ? queimas[0] : undefined;
    const precos = daCampanha.map((g) => promocaoDe(g, lidos.find((e) => e.produto === g)!.canal)), emPromocao = precos.filter((p) => p != null);
    const promocao: EmPromocao | null | undefined = !emPromocao.length ? (precos.length && precos.every((p) => p === null) ? null : undefined)
      : daCampanha.length === 1 ? emPromocao[0] : { ...emPromocao[0], anuncios: emPromocao.reduce((s, p) => s + p.anuncios, 0), varios: true };
    const curtoEmPromocao = maisCurto && !queimaDe(maisCurto.produto) && acabandoSemReposicao(maisCurto, maisCurto.canal, d.hoje) ? promocaoDe(maisCurto.produto, maisCurto.canal) : null;

    const era = mlbs.length ? null : produtoDoNome(c.name), sobrou = era ? doProduto(era, canalPeloNome(c.name)!) : null;

    const lucros = mlbs.map((m) => gastaram.find((i) => mlbDe(i.itemId) === m)?.lucroPorVenda ?? lucroMedioPorVenda(produtoPorMlb.get(m), d.vendas)).filter((v): v is number => v != null);
    const idades = mlbs.map(idadeDe).filter((v): v is number => v != null);
    const mexidas = ultimasMexidas(d.historico, id), selo = mudancaDeVerdade(c.atualizadaEm, id, d.historico);
    const antes = conta?.margemAntesAds;

    return {
      id, nome: c.name.trim(), produtos: era ? [era] : [...new Set(mlbs.map((m) => produtoPorMlb.get(m)).filter((p) => p != null).map(nomeDoGrupo))], status: statusDe(c.status), canal: maisFolgado?.canal ?? canalPeloNome(c.name), anuncios: c.anunciosCadastrados ?? null,
      verba: c.dailyBudget || conta?.dailyBudget || 0, roasAlvo: c.roasTarget || conta?.roasTarget || 0,
      gasto: conta?.cost ?? 0, cliques: conta?.clicks ?? 0, impressoes: conta?.prints ?? 0,
      receitaDireta: conta?.receita ?? 0, vendasDiretas: conta?.unidades ?? 0, lucroDireto: conta?.lucroAposAds ?? null, margemDireta: conta?.margem ?? null,
      margemAntesAds: antes == null ? null : antes * 100,
      // Campanha com mais de um produto: o que a venda mais barata deixa, para não esperar demais.
      lucroDeUmaVenda: lucros.length ? Math.min(...lucros) : null,
      semCusto: gastaram.length > 0 && gastaram.every((i) => !i.custoDisponivel),
      faltaOntem: conta?.receitaParcial ?? false,
      vendaEstimada: conta?.atribuicaoIncerta === true && !conta.receitaParcial,
      mudouRoas: mexidas.roas, mudouVerba: mexidas.verba, ...(selo ? { mudou: { dia: hojeNaOperacao(selo), hora: horaNaOperacao(selo), de: null, para: null } } : {}),
      diasDoProduto: idades.length ? Math.max(...idades) : null,
      estoque: maisFolgado && maisCurto ? {
        unidades: maisFolgado.unidades, dias: maisFolgado.dias, chegando: maisFolgado.chegando, ...(maisFolgado.emCasa ? { emCasa: maisFolgado.emCasa } : {}),
        ...(maisCurto !== maisFolgado && folga(maisCurto) < Infinity ? { curto: { nome: maisCurto.produto, unidades: maisCurto.unidades, dias: maisCurto.unidades <= 0 ? 0 : maisCurto.dias, ...(curtoEmPromocao ? { tirar: curtoEmPromocao } : {}) } } : {}),
      } : sobrou,
      ...(promocao === undefined ? {} : { promocao }), ...(queima ? { queima } : {}),
    };
  });
}

/** O dia em que um envio pro Full deve estar à venda: a coleta mais uns dias, e nunca no passado. */
export const DIAS_ATE_VENDER_NO_FULL = 3;
export const diaAVenda = (coleta: string, hoje: string) => { const d = somarDias(coleta, DIAS_ATE_VENDER_NO_FULL); return d > hoje ? d : somarDias(hoje, 1); };
