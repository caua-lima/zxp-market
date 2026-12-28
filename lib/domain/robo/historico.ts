/**
 * O QUE CADA MUDANÇA DE CAMPANHA FEZ, medido no diário do Ads (diario.ts).
 *
 * Pedido do dono em 28/12/2026: "analise todas as mudanças já feitas nas campanhas,
 * identifique padrões, identifique os que deram certo". A medida é a dele: 5 dias antes
 * contra 5 dias depois, só a venda DIRETA do clique. O dia da mudança fica de fora, porque
 * é metade de cada.
 *
 * DEU CERTO = a margem da venda direta subiu E o lucro em reais por dia não caiu. Subir a
 * margem vendendo metade não é acerto.
 *
 * SÓ O CLIQUE CONTA. No meio da medição o produto pode passar a deixar outra margem com o mesmo
 * preço: quando acaba uma promoção que o Mercado Livre ajudava a pagar, a tarifa volta ao normal.
 * Quem compra não vê isso, então a conta de depois sai com a margem que o produto deixava antes.
 * Quando foi o PREÇO que mudou, a venda muda junto e não há como separar: fica de fora do padrão.
 *
 * A CONTA DO ROAS, que saiu daqui: a venda direta entrega uma fração quase fixa do ROAS
 * objetivo (`entrega`). Então a margem que a campanha tende a dar é a margem do produto
 * menos 100 ÷ (entrega × ROAS). Testada só com o que já se sabia em cada dia, ela erra bem
 * menos que o resultado dos últimos 5 dias, que com pouca venda é quase só sorte. O mesmo
 * teste escolheu a loja inteira para a entrega (a de cada campanha sozinha erra mais) e os
 * últimos 7 dias para a margem do produto.
 *
 * Puro. Quem lê e guarda é lib/robo/historico.ts; quem fala é historico-falas.ts.
 */
import { somarDias } from "../periodos";
import type { DiaDoAds } from "./diario";
import type { Mudanca } from "./mudancas";
import { diasEntre, REGRAS_ADS, type RegrasAds } from "./regras-ads";

export type Dias = Readonly<Record<string, DiaDoAds>>;

/** Um período de uma campanha. Margens em %, dinheiro em reais, tudo só da venda direta. */
export type Janela = { dias: number; gasto: number; cliques: number; venda: number; unidades: number; /** Margem do produto antes do Ads. */ produto: number | null; /** Quanto da venda o ML cobrou de tarifa, em %. Ausente = não deu para saber. */ tarifa?: number; lucro: number | null; margem: number | null };
/** O primeiro e o último dia. */
type Periodo = readonly [de: string, ate: string];

type Indice = { dias: Dias; ordem: string[]; produtoDe: Map<string, string>; /** A última campanha em que cada anúncio rodou. */ campanhaDe: Map<string, string> };
const duas = (v: number) => Math.round(v * 100) / 100 || 0;

export function indexar(dias: Dias): Indice {
  const ordem = Object.keys(dias).sort(), produtoDe = new Map<string, string>(), campanhaDe = new Map<string, string>();
  for (const d of ordem) {
    for (const [mlb, v] of Object.entries(dias[d].v)) if (v[3]) produtoDe.set(mlb, v[3]);
    for (const [mlb, a] of Object.entries(dias[d].a)) if (a[0]) campanhaDe.set(mlb, a[0]);
  }
  return { dias, ordem, produtoDe, campanhaDe };
}

type Conta = { receita: number; lucro: number; /** A venda dos dias com a tarifa conhecida, e a tarifa dela. */ comTarifa: number; tarifa: number };
const somar = (m: Map<string, Conta>, k: string, v: DiaDoAds["v"][string]) => {
  const x = m.get(k) ?? { receita: 0, lucro: 0, comTarifa: 0, tarifa: 0 };
  m.set(k, { receita: x.receita + v[0], lucro: x.lucro + v[1], comTarifa: x.comTarifa + (v[4] == null ? 0 : v[0]), tarifa: x.tarifa + (v[4] ?? 0) });
};

/**
 * A mesma conta do painel (agregarPorCampanha): a venda direta da campanha vezes a margem dos
 * produtos dela, menos o gasto. A margem de cada anúncio é a das vendas dele no período; sem
 * venda, a do produto. Gastou e não vendeu: o prejuízo é o gasto.
 */
export function janelaDe(x: Indice, campanha: string, de: string, ate: string): Janela {
  let dias = 0, gasto = 0, cliques = 0, venda = 0, unidades = 0;
  const pesoDaVenda = new Map<string, number>(), pesoDoGasto = new Map<string, number>(), porAnuncio = new Map<string, Conta>(), porProduto = new Map<string, Conta>();
  for (let dia = de; dia <= ate; dia = somarDias(dia, 1)) {
    const d = x.dias[dia];
    if (!d || d.semAds) continue;
    dias++;
    const c = d.c[campanha];
    if (c) { gasto += c[0]; cliques += c[1]; venda += c[3]; unidades += c[4]; }
    for (const [mlb, a] of Object.entries(d.a)) if (a[0] === campanha) { pesoDoGasto.set(mlb, (pesoDoGasto.get(mlb) ?? 0) + a[1]); pesoDaVenda.set(mlb, (pesoDaVenda.get(mlb) ?? 0) + a[2]); }
    for (const [mlb, v] of Object.entries(d.v)) if (v[3]) { somar(porAnuncio, mlb, v); somar(porProduto, v[3], v); }
  }
  const media = (valor: (c: Conta) => number | null) => {
    const de = (pesos: Map<string, number>) => { let s = 0, p = 0; for (const [mlb, peso] of pesos) { const c = porAnuncio.get(mlb) ?? porProduto.get(x.produtoDe.get(mlb) ?? ""), v = c && peso > 0 ? valor(c) : null; if (v != null) { s += v * peso; p += peso; } } return p > 0 ? s / p : null; };
    return de(pesoDaVenda) ?? de(pesoDoGasto);
  };
  const produto = media((c) => (c.receita > 0 ? c.lucro / c.receita : null)), tarifa = media((c) => (c.comTarifa > 0 ? c.tarifa / c.comTarifa : null)), lucro = venda <= 0 ? -gasto : produto == null ? null : venda * produto - gasto;
  return { dias, gasto: duas(gasto), cliques, venda: duas(venda), unidades, produto: produto == null ? null : duas(produto * 100), ...(tarifa == null ? {} : { tarifa: duas(tarifa * 100) }), lucro: lucro == null ? null : duas(lucro), margem: venda > 0 && lucro != null ? duas((lucro / venda) * 100) : null };
}

export const porDia = (j: Janela, v: number | null) => (j.dias > 0 && v != null ? v / j.dias : 0);
/** Quanto da venda o clique levou, em %. null = não vendeu. */
export const custoDoClique = (j: Pick<Janela, "gasto" | "venda">) => (j.venda > 0 ? (j.gasto / j.venda) * 100 : null);

const juntar = (js: readonly Janela[]): Janela => {
  const s = (f: (j: Janela) => number) => js.reduce((t, j) => t + f(j), 0), venda = s((j) => j.venda), lucro = s((j) => j.lucro ?? 0), gasto = s((j) => j.gasto);
  return { dias: s((j) => j.dias), gasto: duas(gasto), cliques: s((j) => j.cliques), venda: duas(venda), unidades: s((j) => j.unidades), produto: venda > 0 ? duas(((lucro + gasto) / venda) * 100) : null, lucro: duas(lucro), margem: venda > 0 ? duas((lucro / venda) * 100) : null };
};

// ── Cada mudança ───────────────────────────────────────────────────────────

/** `produto` em pontos de margem; `preco` em fração. Menos que isto é oscilação de todo dia. */
const MUDOU = { produto: 3, preco: 0.05 };
type Comparacao = {
  antes: Janela; depois: Janela;
  /** O depois com a margem que o produto deixava antes. Só quando ela mudou no meio, com o mesmo preço. */
  clique?: Janela;
  /** Quanto o preço andou, em %. Só quando andou bastante para mudar a venda. */
  preco?: number;
};

/** Quanto o preço andou entre os dois períodos, em fração. Cada anúncio pesa o quanto aparece na campanha. null = não vendeu dos dois lados. */
function andouOPreco(x: Indice, campanha: string, antes: Periodo, depois: Periodo): number | null {
  const pesos = new Map<string, number>(), vendas = ([de, ate]: Periodo) => {
    const m = new Map<string, { receita: number; un: number }>();
    for (let d = de; d <= ate; d = somarDias(d, 1)) for (const [mlb, v] of Object.entries(x.dias[d]?.v ?? {})) { const s = m.get(mlb) ?? { receita: 0, un: 0 }; m.set(mlb, { receita: s.receita + v[0], un: s.un + v[2] }); }
    return m;
  };
  for (let d = antes[0]; d <= antes[1]; d = somarDias(d, 1)) for (const [mlb, a] of Object.entries(x.dias[d]?.a ?? {})) if (a[0] === campanha) pesos.set(mlb, (pesos.get(mlb) ?? 0) + a[2] + a[1] / 100);
  const va = vendas(antes), vd = vendas(depois);
  let s = 0, p = 0;
  for (const [mlb, peso] of pesos) { const a = va.get(mlb), d = vd.get(mlb); if (a && d && a.receita > 0 && a.un > 0 && d.un > 0) { s += (d.receita / d.un / (a.receita / a.un)) * peso; p += peso; } }
  return p > 0 ? s / p - 1 : null;
}

function comparar(x: Indice, campanha: string, a: Periodo, d: Periodo): Comparacao {
  const antes = janelaDe(x, campanha, ...a), depois = janelaDe(x, campanha, ...d), preco = andouOPreco(x, campanha, a, d);
  if (preco != null && Math.abs(preco) >= MUDOU.preco) return { antes, depois, preco: duas(preco * 100) };
  if (antes.produto == null || depois.produto == null || Math.abs(depois.produto - antes.produto) < MUDOU.produto) return { antes, depois };
  const lucro = (depois.venda * antes.produto) / 100 - depois.gasto;
  return { antes, depois, clique: { ...depois, produto: antes.produto, lucro: duas(lucro), margem: depois.venda > 0 ? duas((lucro / depois.venda) * 100) : null } };
}
/** O depois que vale para julgar a mudança. */
export const soOClique = (c: Pick<Comparacao, "depois" | "clique">) => c.clique ?? c.depois;

export type Veredito = "certo" | "nao" | "meio" | "poucas" | "cedo" | "sem_base" | /** O preço mudou junto: não dá para saber quanto foi dela. */ "preco";
export type MudancaMedida = Mudanca & Comparacao & { veredito: Veredito; /** O último dos dias de depois. */ fecha: string; /** Mexeu nela de novo antes de fechar: o depois é das duas mudanças. */ junto?: true };

/** Com menos vendas que isto, somando antes e depois, uma compra a mais ou a menos vira o resultado. */
export const MINIMO_DE_VENDAS = 6;
/** Diferença menor que isto não é mudança: meio ponto de margem, trinta centavos de lucro por dia. */
const FOLGA = { margem: 0.5, lucro: 0.3 };

export function vereditoDe(antes: Janela, depois: Janela, preco?: number): Veredito {
  if (antes.gasto <= 0 || antes.lucro == null || depois.lucro == null || !depois.dias) return "sem_base";
  if (antes.unidades + depois.unidades < MINIMO_DE_VENDAS) return "poucas";
  if (preco) return "preco";
  const la = porDia(antes, antes.lucro), ld = porDia(depois, depois.lucro), margemSubiu = depois.margem != null && (antes.margem == null || depois.margem > antes.margem + FOLGA.margem);
  if (margemSubiu && ld >= la - FOLGA.lucro) return "certo";
  return !margemSubiu && ld <= la + FOLGA.lucro ? "nao" : "meio";
}

const antesDe = (dia: string, r: RegrasAds): Periodo => [somarDias(dia, -r.dias), somarDias(dia, -1)];
export function medir(x: Indice, mudancas: readonly Mudanca[], hoje: string, r: RegrasAds = REGRAS_ADS): MudancaMedida[] {
  return mudancas.map((m) => {
    const fecha = somarDias(m.dia, r.dias), c = comparar(x, m.campanha, antesDe(m.dia, r), [somarDias(m.dia, 1), fecha < hoje ? fecha : somarDias(hoje, -1)]);
    const junto = mudancas.some((o) => o !== m && o.campanha === m.campanha && o.campo === m.campo && o.dia > m.dia && o.dia < fecha);
    return { ...m, ...c, fecha, veredito: fecha >= hoje ? "cedo" : vereditoDe(c.antes, soOClique(c), c.preco), ...(junto ? { junto: true as const } : {}) };
  });
}

// ── O padrão: subir o ROAS, conforme a margem de antes ─────────────────────

export type FaixaId = "prejuizo" | "zero" | "pouca" | "boa" | "sem_venda";
export type Faixa = { id: FaixaId; vezes: number; /** Com venda bastante e o mesmo preço: as que dão para dizer. O antes e o depois são delas. */ medidas: number; certo: number; nao: number; antes: Janela; depois: Janela; /** O que aconteceu com a mesma margem quando ninguém mexeu. */ parada: { vezes: number; antes: Janela; depois: Janela } | null };

export const PREJUIZO_GRANDE = -5;
export function faixaDe(j: Pick<Janela, "margem" | "venda">, r: RegrasAds = REGRAS_ADS): FaixaId | null {
  if (j.venda <= 0) return "sem_venda";
  return j.margem == null ? null : j.margem <= PREJUIZO_GRANDE ? "prejuizo" : j.margem <= 0 ? "zero" : j.margem <= r.margemRuim ? "pouca" : "boa";
}

export function padraoDeSubir(x: Indice, medidas: readonly MudancaMedida[], hoje: string, r: RegrasAds = REGRAS_ADS): Faixa[] {
  const subidas = medidas.filter((m) => m.campo === "roas" && m.para > m.de && m.veredito !== "cedo" && m.veredito !== "sem_base");
  // Os mesmos 5 dias antes e depois, em cada dia de cada campanha em que ninguém mexeu por perto.
  const paradas: { antes: Janela; depois: Janela }[] = [], ultimo = somarDias(hoje, -1);
  for (const c of new Set(medidas.map((m) => m.campanha))) {
    const dela = medidas.filter((m) => m.campanha === c).map((m) => m.dia);
    for (const dia of x.ordem) {
      const de = somarDias(dia, -r.dias), ate = somarDias(dia, r.dias);
      if (ate > ultimo || !x.dias[de] || x.dias[de].semAds || dela.some((d) => d >= de && d <= ate)) continue;
      const w = comparar(x, c, antesDe(dia, r), [somarDias(dia, 1), ate]), depois = soOClique(w);
      if (!["sem_base", "poucas", "preco"].includes(vereditoDe(w.antes, depois, w.preco))) paradas.push({ antes: w.antes, depois });
    }
  }
  return (["prejuizo", "zero", "pouca", "boa", "sem_venda"] as const).map((id) => {
    const s = subidas.filter((m) => faixaDe(m.antes, r) === id), p = paradas.filter((w) => faixaDe(w.antes, r) === id), ditas = s.filter((m) => m.veredito !== "poucas" && m.veredito !== "preco"), base = ditas.length ? ditas : s;
    return {
      id, vezes: s.length, medidas: ditas.length, certo: ditas.filter((m) => m.veredito === "certo").length, nao: ditas.filter((m) => m.veredito === "nao").length,
      antes: juntar(base.map((m) => m.antes)), depois: juntar(base.map(soOClique)), parada: p.length ? { vezes: p.length, antes: juntar(p.map((w) => w.antes)), depois: juntar(p.map((w) => w.depois)) } : null,
    };
  });
}

/** Quanto tempo a subida leva para aparecer: a margem de antes e a de cada trecho depois, sempre das MESMAS vezes. */
export type Trecho = { de: number; ate: number; vezes: number; antes: number | null; margem: number | null };
/** Para no 5º dia: é a espera do dono, e depois dele quase sempre já teve outra mudança. */
const TRECHOS: readonly [number, number][] = [[1, 2], [3, 5]];

export function ritmoDeSubir(x: Indice, medidas: readonly MudancaMedida[], hoje: string, r: RegrasAds = REGRAS_ADS): Trecho[] {
  const subidas = medidas.filter((m) => m.campo === "roas" && m.para > m.de && m.antes.gasto > 0);
  const proxima = (m: MudancaMedida) => medidas.filter((o) => o.campanha === m.campanha && o.campo === "roas" && o.dia > m.dia).map((o) => o.dia).sort()[0] ?? hoje;
  return TRECHOS.map(([de, ate]) => {
    // Só o trecho inteiro, antes de mexer de novo: senão mistura duas mudanças.
    const cs = subidas.filter((m) => somarDias(m.dia, ate) < proxima(m)).map((m) => comparar(x, m.campanha, antesDe(m.dia, r), [somarDias(m.dia, de), somarDias(m.dia, ate)])).filter((c) => !c.preco);
    return { de, ate, vezes: cs.length, antes: juntar(cs.map((c) => c.antes)).margem, margem: juntar(cs.map(soOClique)).margem };
  });
}

// ── A conta do ROAS ────────────────────────────────────────────────────────

/** O valor que valia num dia, andando para trás pelas mudanças. No dia da mudança valeram os dois: null. */
export function valorNoDia(dela: readonly Mudanca[], agora: number | null, dia: string): number | null {
  const proxima = dela.find((m) => m.dia >= dia);
  return proxima ? (proxima.dia === dia ? null : proxima.de) : agora || dela.at(-1)?.para || null;
}

export type Configuracao = Readonly<Record<string, { roas: number; verba: number; nome?: string }>>;
const DIAS_DA_ENTREGA = 30, VENDAS_PARA_A_ENTREGA = 30;

/** Que fração do ROAS objetivo a venda direta entrega, na loja inteira. null = ainda não há venda para dizer. */
export function entregaDoRoas(x: Indice, mudancas: readonly Mudanca[], agora: Configuracao, hoje: string): number | null {
  let venda = 0, esperada = 0, unidades = 0;
  const desde = somarDias(hoje, -DIAS_DA_ENTREGA), porCampanha = new Map<string, Mudanca[]>();
  for (const m of mudancas) if (m.campo === "roas") porCampanha.set(m.campanha, [...(porCampanha.get(m.campanha) ?? []), m]);
  for (const dia of x.ordem) if (dia >= desde && dia < hoje) for (const [c, v] of Object.entries(x.dias[dia].c)) {
    const roas = valorNoDia(porCampanha.get(c) ?? [], agora[c]?.roas ?? null, dia);
    if (roas) { venda += v[3]; esperada += v[0] * roas; unidades += v[4]; }
  }
  return esperada > 0 && unidades >= VENDAS_PARA_A_ENTREGA ? duas(venda / esperada) : null;
}

/** A margem que este ROAS tende a dar, em %. */
export const margemNormal = (produto: number, roas: number, entrega: number) => produto - 100 / (entrega * roas);
/** O ROAS objetivo que tende a dar esta margem. null = o produto não tem margem para isso. */
export const roasPara = (produto: number, margem: number, entrega: number) => (produto > margem ? 100 / (entrega * (produto - margem)) : null);

// ── Cada campanha ──────────────────────────────────────────────────────────

/** Um período inteiro com o mesmo ROAS objetivo. */
export type Fase = { roas: number; de: string; ate: string; j: Janela };
/** O que mudou nos últimos 5 dias, contra os 15 de antes. Efeitos em pontos de margem. */
export type Diagnostico = {
  antes: Janela; agora: Janela;
  efeitos: { produto: number; clique: number; conversao: number; preco: number };
  /** A conversão saiu do normal mais do que o acaso explica. */
  conversao: "caiu" | "subiu" | null;
  /** O preço de venda mudou de patamar. */
  preco: Patamar | null;
  /** Com o mesmo preço, o produto passou a deixar outra margem antes do Ads: custo, tarifa ou frete. */
  produto: Patamar | null;
  /** O ML passou a cobrar outra fatia da venda, em %: começou ou acabou uma promoção em que ele paga parte. */
  tarifa: Patamar | null;
};
export type Patamar = { de: number; para: number; desde: string };
export type HistoricoDaCampanha = { nome: string; fases: Fase[]; melhor: Fase | null; /** Os últimos 7 dias, ou 15 se nada vendeu neles: quanto o produto deixa hoje. */ recente: Janela; diagnostico: Diagnostico | null };

const DIAS_DE_REFERENCIA = 15, DIAS_DO_PRODUTO = 7;
/** Uma fase serve de exemplo com pelo menos isto. */
const FASE_BOA = { dias: 5, unidades: 8 };

export function fasesDe(x: Indice, campanha: string, dela: readonly Mudanca[], agora: number | null, hoje: string): Fase[] {
  const fases: Fase[] = [], roas = dela.filter((m) => m.campo === "roas"), primeiro = x.ordem.find((d) => !x.dias[d].semAds && x.dias[d].c[campanha]);
  if (!primeiro) return [];
  let de = primeiro;
  for (const m of [...roas, null]) {
    const ate = somarDias(m?.dia ?? hoje, -1), valor = m?.de ?? (agora || roas.at(-1)?.para || 0);
    if (valor > 0 && ate >= de) { const j = janelaDe(x, campanha, de, ate); if (j.gasto > 0) fases.push({ roas: valor, de, ate, j }); }
    if (m) de = m.dia >= primeiro ? somarDias(m.dia, 1) : primeiro;
  }
  return fases;
}

const meio = (l: number[]) => (l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : null);
type VendaDoDia = { dia: string; preco: number; margem: number | null; tarifa: number | null };
/** O preço, a margem antes do Ads e a tarifa do anúncio principal da campanha, dia a dia. */
function vendasDoPrincipal(x: Indice, campanha: string, de: string, ate: string): VendaDoDia[] {
  const venda = new Map<string, number>();
  for (let d = de; d <= ate; d = somarDias(d, 1)) for (const [mlb, a] of Object.entries(x.dias[d]?.a ?? {})) if (a[0] === campanha) venda.set(mlb, (venda.get(mlb) ?? 0) + a[2] + a[1] / 100);
  const principal = [...venda].sort((a, b) => b[1] - a[1])[0]?.[0], dias: VendaDoDia[] = [];
  for (let d = de; principal && d <= ate; d = somarDias(d, 1)) { const v = x.dias[d]?.v[principal]; if (v?.[2] && v[0] > 0) dias.push({ dia: d, preco: v[0] / v[2], margem: v[3] ? (v[1] / v[0]) * 100 : null, tarifa: v[4] == null ? null : (v[4] / v[0]) * 100 }); }
  return dias;
}
/** Mudou de patamar entre antes e depois do corte? `desde` anda para trás enquanto o valor for o de agora. */
function patamar(l: readonly { dia: string; v: number }[], corte: string, mudou: (de: number, para: number) => boolean, igual: (v: number, agora: number) => boolean): Patamar | null {
  const de = meio(l.filter((p) => p.dia < corte).map((p) => p.v)), para = meio(l.filter((p) => p.dia >= corte).map((p) => p.v));
  if (de == null || para == null || !mudou(de, para)) return null;
  let i = l.length;
  while (i > 0 && igual(l[i - 1].v, para)) i--;
  return { de: duas(de), para: duas(para), desde: l[Math.min(i, l.length - 1)].dia };
}

export function diagnosticar(x: Indice, campanha: string, hoje: string, r: RegrasAds = REGRAS_ADS): Diagnostico | null {
  const ate = somarDias(hoje, -1), corte = somarDias(hoje, -r.dias), de = somarDias(corte, -DIAS_DE_REFERENCIA);
  const antes = janelaDe(x, campanha, de, somarDias(corte, -1)), agora = janelaDe(x, campanha, corte, ate);
  if (antes.unidades < 10 || antes.cliques < 60 || agora.cliques < 20 || antes.produto == null || antes.gasto <= 0 || agora.gasto <= 0) return null;
  const conv = (j: Janela) => j.unidades / j.cliques, clique = (j: Janela) => j.gasto / j.cliques, ticket = (j: Janela) => j.venda / j.unidades;
  const esperadas = agora.cliques * conv(antes), desvio = (agora.unidades - esperadas) / Math.sqrt(esperadas);
  // Troca uma coisa por vez, do período de antes para o de agora. Sem venda nenhuma, meia unidade evita dividir por zero.
  const c1 = Math.max(agora.unidades, 0.5) / agora.cliques, t1 = agora.unidades ? ticket(agora) : ticket(antes), acos = (cl: number, cv: number, tk: number) => (cl / (cv * tk)) * 100;
  const base = acos(clique(antes), conv(antes), ticket(antes)), comClique = acos(clique(agora), conv(antes), ticket(antes)), comConversao = acos(clique(agora), c1, ticket(antes)), comPreco = acos(clique(agora), c1, t1);
  const vendas = vendasDoPrincipal(x, campanha, de, ate), preco = patamar(vendas.map((v) => ({ dia: v.dia, v: v.preco })), corte, (a, d) => Math.abs(d / a - 1) >= 0.04, (v, d) => Math.abs(v / d - 1) < 0.03);
  const emPontos = (qual: "margem" | "tarifa") => patamar(vendas.flatMap((v) => (v[qual] == null ? [] : [{ dia: v.dia, v: v[qual] }])), corte, (a, d) => Math.abs(d - a) >= MUDOU.produto, (v, d) => Math.abs(v - d) < 2), produto = preco ? null : emPontos("margem");
  return {
    antes, agora, efeitos: { produto: duas((agora.produto ?? antes.produto) - antes.produto), clique: duas(base - comClique), conversao: duas(comClique - comConversao), preco: duas(comConversao - comPreco) },
    conversao: desvio <= -2 ? "caiu" : desvio >= 2 ? "subiu" : null, preco, produto, tarifa: emPontos("tarifa"),
  };
}

// ── Preço cheio com o estoque acabando ─────────────────────────────────────

/** Um período curto fora da promoção: quanto cada unidade deixou, contra os 7 dias de antes. */
export type PrecoCheio = { mlb: string; /** Onde ele é anunciado. */ campanha?: string; de: string; ate: string; precoAntes: number; preco: number; dias: number; unidades: number; porUnidade: number; porUnidadeAntes: number; margem: number; margemAntes: number; porDia: number; porDiaAntes: number; /** A venda do clique, quando o Ads estava ligado antes e no preço cheio. */ clique?: { antes: Clique; cheio: Clique } };
/** Lucro já sem o gasto do Ads. */
type Clique = { gasto: number; venda: number; lucro: number };
const CHEIO = { subiu: 1.25, voltou: 1.12, maximo: 7 };

/** Tudo o que um anúncio vendeu entre dois dias, e o que o Ads dele gastou e vendeu. */
function somaDoAnuncio(x: Indice, mlb: string, de: string, ate: string) {
  let dias = 0, receita = 0, lucro = 0, un = 0, gasto = 0, venda = 0;
  for (let d = de; d <= ate; d = somarDias(d, 1)) {
    const dia = x.dias[d], v = dia?.v[mlb], a = dia?.a[mlb];
    if (!dia) continue;
    dias++;
    if (v?.[3]) { receita += v[0]; lucro += v[1]; un += v[2]; }
    if (a) { gasto += a[1]; venda += a[2]; }
  }
  return { dias, receita, lucro, un, clique: { gasto: duas(gasto), venda: duas(venda), lucro: duas(receita > 0 ? venda * (lucro / receita) - gasto : -gasto) } };
}
const todosOsAnuncios = (x: Indice) => new Set(x.ordem.flatMap((d) => Object.keys(x.dias[d].v)));

export function precosCheios(x: Indice): PrecoCheio[] {
  const saida: PrecoCheio[] = [], soma = (mlb: string, de: string, ate: string) => somaDoAnuncio(x, mlb, de, ate);
  for (const mlb of todosOsAnuncios(x)) {
    const vendas = x.ordem.flatMap((dia) => { const v = x.dias[dia].v[mlb]; return v?.[2] && v[3] ? [{ dia, preco: v[0] / v[2] }] : []; });
    for (let i = 3; i < vendas.length; i++) {
      const base = meio(vendas.slice(Math.max(0, i - 6), i).filter((p) => diasEntre(p.dia, vendas[i].dia) <= 12).map((p) => p.preco));
      if (!base || vendas[i].preco < base * CHEIO.subiu) continue;
      let f = i;
      while (f + 1 < vendas.length && vendas[f + 1].preco >= base * CHEIO.voltou && diasEntre(vendas[f].dia, vendas[f + 1].dia) <= 3) f++;
      const de = vendas[i].dia, ate = vendas[f].dia, a = soma(mlb, somarDias(de, -7), somarDias(de, -1)), c = soma(mlb, de, ate);
      i = f;
      // Mais que uma semana já é preço novo, e não estoque acabando.
      if (c.dias > CHEIO.maximo || c.un < 2 || !a.un) continue;
      saida.push({ mlb, ...(x.campanhaDe.has(mlb) ? { campanha: x.campanhaDe.get(mlb) } : {}), de, ate, precoAntes: duas(base), preco: duas(c.receita / c.un), dias: c.dias, unidades: c.un, porUnidade: duas(c.lucro / c.un), porUnidadeAntes: duas(a.lucro / a.un), margem: duas((c.lucro / c.receita) * 100), margemAntes: duas((a.lucro / a.receita) * 100), porDia: duas(c.lucro / c.dias), porDiaAntes: duas(a.lucro / Math.max(a.dias, 1)), ...(a.clique.gasto > 0 && c.clique.gasto > 0 ? { clique: { antes: a.clique, cheio: c.clique } } : {}) });
    }
  }
  return saida.sort((a, b) => b.de.localeCompare(a.de));
}

// ── Promoção em que o ML paga parte ────────────────────────────────────────

/** Venda de um anúncio por dia, no Ads e fora dele. O lucro é antes do Ads. */
export type PorDia = { preco: number; unidades: number; lucro: number };
/**
 * Um período com a tarifa abaixo da normal do anúncio. É assim que o ML paga a parte dele numa
 * promoção: quem compra vê o preço menor, e a loja paga menos tarifa. Contra os 7 dias antes e
 * os 7 depois (null = ainda não deu tempo, ou não houve venda).
 */
export type ComAjuda = { mlb: string; campanha?: string; de: string; ate: string; tarifa: number; normal: number; antes: PorDia; durante: PorDia; depois: PorDia | null };
const AJUDA = { pontos: 3, dias: 3, unidades: 5, antes: 3, vendasDoAnuncio: 15, janela: 7 };

export function comAjudaDoML(x: Indice): ComAjuda[] {
  type Venda = { dia: string; un: number; venda: number; cobrado: number };
  const saida: ComAjuda[] = [], tarifaDe = (l: readonly Venda[]) => (l.reduce((s, v) => s + v.cobrado, 0) / l.reduce((s, v) => s + v.venda, 0)) * 100;
  for (const mlb of todosOsAnuncios(x)) {
    const vendas = x.ordem.flatMap((dia): Venda[] => { const v = x.dias[dia].v[mlb]; return v?.[2] && v[3] && v[4] != null && v[0] > 0 ? [{ dia, un: v[2], venda: v[0], cobrado: v[4] }] : []; });
    if (vendas.reduce((s, v) => s + v.un, 0) < AJUDA.vendasDoAnuncio) continue;
    // A normal é a mais alta que se repete: a ajuda só puxa para baixo.
    const normal = vendas.map((v) => tarifaDe([v])).sort((a, b) => a - b)[Math.floor(vendas.length * 0.8)], menor = (v: Venda) => tarifaDe([v]) <= normal - AJUDA.pontos;
    for (let i = 0; i < vendas.length; i++) {
      if (!menor(vendas[i])) continue;
      let f = i;
      while (f + 1 < vendas.length && menor(vendas[f + 1])) f++;
      const de = vendas[i].dia, ate = vendas[f].dia, s = somaDoAnuncio(x, mlb, de, ate), a = somaDoAnuncio(x, mlb, somarDias(de, -AJUDA.janela), somarDias(de, -1)), d = somaDoAnuncio(x, mlb, somarDias(ate, 1), somarDias(ate, AJUDA.janela)), tarifa = tarifaDe(vendas.slice(i, f + 1));
      i = f;
      // Sem dias guardados antes dela não há com o que comparar: dois dias bons virariam a base.
      if (s.dias < AJUDA.dias || s.un < AJUDA.unidades || a.dias < AJUDA.dias || a.un < AJUDA.antes) continue;
      const porDiaDe = (k: typeof s): PorDia => ({ preco: duas(k.receita / k.un), unidades: duas(k.un / k.dias), lucro: duas(k.lucro / k.dias) });
      saida.push({ mlb, ...(x.campanhaDe.has(mlb) ? { campanha: x.campanhaDe.get(mlb) } : {}), de, ate, tarifa: duas(tarifa), normal: duas(normal), antes: porDiaDe(a), durante: porDiaDe(s), depois: d.dias >= AJUDA.dias && d.un > 0 ? porDiaDe(d) : null });
    }
  }
  return saida.sort((a, b) => b.de.localeCompare(a.de));
}

// ── Tudo junto ─────────────────────────────────────────────────────────────

/** Um mês da loja no Ads, só a venda direta. */
export type Mes = { mes: string; dias: number; gasto: number; venda: number; lucro: number; margem: number | null };

/**
 * A loja inteira soma pelos ANÚNCIOS, e não pelas campanhas: a campanha apagada some da lista
 * do Mercado Livre, e o que ela gastou some junto. O anúncio continua lá.
 */
export function mesDaLoja(x: Indice, mes: string, hoje: string): Mes {
  const dias = x.ordem.filter((d) => d.startsWith(mes) && d < hoje && !x.dias[d].semAds), porAnuncio = new Map<string, Conta>(), porProduto = new Map<string, Conta>(), ads = new Map<string, [number, number]>();
  for (const d of dias) {
    for (const [mlb, v] of Object.entries(x.dias[d].v)) if (v[3]) { somar(porAnuncio, mlb, v); somar(porProduto, v[3], v); }
    for (const [mlb, a] of Object.entries(x.dias[d].a)) { const s = ads.get(mlb) ?? [0, 0]; ads.set(mlb, [s[0] + a[1], s[1] + a[2]]); }
  }
  let gasto = 0, venda = 0, lucro = 0;
  // Venda de produto sem custo cadastrado fica de fora dos dois lados: não há margem a afirmar.
  for (const [mlb, [g, v]] of ads) {
    const m = porAnuncio.get(mlb) ?? porProduto.get(x.produtoDe.get(mlb) ?? "");
    if (v > 0 && !(m && m.receita > 0)) continue;
    gasto += g; venda += v; lucro += (v > 0 ? v * (m!.lucro / m!.receita) : 0) - g;
  }
  return { mes, dias: dias.length, gasto: duas(gasto), venda: duas(venda), lucro: duas(lucro), margem: venda > 0 ? duas((lucro / venda) * 100) : null };
}
export type ResumoDoHistorico = {
  /** O primeiro dia com Ads e o último lido. */
  de: string; ate: string;
  entrega: number | null;
  mudancas: MudancaMedida[];
  subir: Faixa[];
  ritmo: Trecho[];
  /** Em quantos dias de campanha com gasto a verba foi mesmo o limite (90% dela ou mais). */
  verbaNoLimite: { dias: number; total: number };
  campanhas: Record<string, HistoricoDaCampanha>;
  cheios: PrecoCheio[];
  ajudas: ComAjuda[];
  meses: Mes[];
};

export function resumirHistorico(d: { dias: Dias; mudancas: readonly Mudanca[]; agora: Configuracao; hoje: string; nomes?: Readonly<Record<string, string>> }, r: RegrasAds = REGRAS_ADS): ResumoDoHistorico | null {
  const x = indexar(d.dias), comAds = x.ordem.filter((k) => !x.dias[k].semAds && k < d.hoje);
  if (!comAds.length) return null;
  const mudancas = d.mudancas.filter((m) => m.dia >= comAds[0]), medidas = medir(x, mudancas, d.hoje, r), ids = [...new Set([...comAds.flatMap((k) => Object.keys(x.dias[k].c)), ...Object.keys(d.agora)])];
  const limite = { dias: 0, total: 0 }, campanhas: ResumoDoHistorico["campanhas"] = {};
  for (const id of ids) {
    const dela = d.mudancas.filter((m) => m.campanha === id), verbas = dela.filter((m) => m.campo === "verba"), fases = fasesDe(x, id, dela, d.agora[id]?.roas ?? null, d.hoje);
    for (const k of comAds) { const g = x.dias[k].c[id]?.[0] ?? 0, v = g > 0 ? valorNoDia(verbas, d.agora[id]?.verba ?? null, k) : null; if (v) { limite.total++; if (g >= v * r.bateNoLimite) limite.dias++; } }
    const boas = fases.filter((f) => f.j.dias >= FASE_BOA.dias && f.j.unidades >= FASE_BOA.unidades && (f.j.lucro ?? 0) > 0).sort((a, b) => porDia(b.j, b.j.lucro) - porDia(a.j, a.j.lucro));
    const ultimos = (n: number) => janelaDe(x, id, somarDias(d.hoje, -n), somarDias(d.hoje, -1)), semana = ultimos(DIAS_DO_PRODUTO);
    campanhas[id] = { nome: d.agora[id]?.nome ?? d.nomes?.[id] ?? dela.at(-1)?.nome ?? id, fases, melhor: boas[0] ?? null, recente: semana.produto != null ? semana : ultimos(DIAS_DE_REFERENCIA), diagnostico: diagnosticar(x, id, d.hoje, r) };
  }
  const meses = [...new Set(comAds.map((k) => k.slice(0, 7)))].map((mes) => mesDaLoja(x, mes, d.hoje));
  return { de: comAds[0], ate: comAds.at(-1)!, entrega: entregaDoRoas(x, d.mudancas, d.agora, d.hoje), mudancas: [...medidas].reverse(), subir: padraoDeSubir(x, medidas, d.hoje, r), ritmo: ritmoDeSubir(x, medidas, d.hoje, r), verbaNoLimite: limite, campanhas, cheios: precosCheios(x), ajudas: comAjudaDoML(x), meses };
}
