/**
 * O QUE O HISTÓRICO DIZ, em português simples: as frases do painel "O que funcionou", da
 * ficha de cada campanha e das respostas do robô saem todas daqui, da mesma conta.
 *
 * Quem decide continua sendo a regra do dono (regras-ads.ts). O histórico entra do lado,
 * com o número, e avisa quando aquele movimento não costuma dar certo.
 *
 * Puro.
 */
import { fmtBRL } from "../calc";
import { MESES } from "../periodos";
import { margemNormal, porDia, roasPara, soOClique, type Faixa, type FaixaId, type HistoricoDaCampanha, type MudancaMedida, type Patamar, type ResumoDoHistorico, type Trecho } from "./historico";
import { diaCurto, pctBR, REGRAS_ADS, roasBR, verbaBR, type RegrasAds } from "./regras-ads";

export const nomeDoMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1];
/** R$ com o sinal na frente, para o prejuízo não passar despercebido. */
export const reais = (v: number) => `${v < -0.004 ? "−" : ""}${fmtBRL(Math.abs(v))}`;
const vezes = (n: number, t: number) => `${n} de ${t} ${t === 1 ? "vez" : "vezes"}`;
const soma = (l: readonly number[]) => l.reduce((a, b) => a + b, 0);

// ── Subir o ROAS, por faixa de margem ──────────────────────────────────────

export const NOME_DA_FAIXA: Record<FaixaId, string> = { prejuizo: "−5% ou pior", zero: "de −5% a 0%", pouca: `de 0% a ${REGRAS_ADS.margemRuim}%`, boa: `acima de ${REGRAS_ADS.margemRuim}%`, sem_venda: "sem venda" };
/** Com menos casos que isto não há padrão, só anedota. */
const CASOS = 4;
export type Tom = "bom" | "meio" | "ruim" | "pouco";
export const tomDaFaixa = (f: Pick<Faixa, "certo" | "medidas">): Tom => (f.medidas < CASOS ? "pouco" : f.certo / f.medidas >= 0.6 ? "bom" : f.certo / f.medidas <= 0.2 ? "ruim" : "meio");
export const PALAVRA_DO_TOM: Record<Tom, string> = { bom: "Funciona", meio: "Meio a meio", ruim: "Não funciona", pouco: "Poucos casos" };

/** "Com margem de 0% a 6%, subir o ROAS deu certo em 9 de 21 vezes." */
export function falaDaFaixa(f: Faixa): string {
  const quando = f.id === "sem_venda" ? "Sem nenhuma venda" : `Com margem ${NOME_DA_FAIXA[f.id]}`;
  if (!f.medidas) return f.vezes ? `${quando}, o ROAS subiu ${f.vezes === 1 ? "1 vez" : `${f.vezes} vezes`}, mas não dá para dizer se deu certo.` : `${quando}, você ainda não subiu o ROAS.`;
  return `${quando}, subir o ROAS ${f.certo ? `deu certo em ${vezes(f.certo, f.medidas)}` : `não deu certo em nenhuma das ${f.medidas} vezes`}.`;
}
/** O que aconteceu com a margem e o lucro, e o que acontece sem mexer. */
export function efeitoDaFaixa(f: Faixa): string {
  if (f.antes.margem == null || f.depois.margem == null) return "";
  const la = porDia(f.antes, f.antes.lucro), ld = porDia(f.depois, f.depois.lucro), p = f.parada;
  return `A margem foi de ${pctBR(f.antes.margem)} para ${pctBR(f.depois.margem)}, e o lucro de cada campanha de ${reais(la)} para ${reais(ld)} por dia.${p && p.vezes >= CASOS && p.antes.margem != null && p.depois.margem != null ? ` Sem mexer, a margem foi de ${pctBR(p.antes.margem)} para ${pctBR(p.depois.margem)}.` : ""}`;
}

// ── Uma mudança ────────────────────────────────────────────────────────────

export const valorDaMudanca = (m: Pick<MudancaMedida, "campo">, v: number) => (m.campo === "roas" ? roasBR(v) : verbaBR(v));
export const oQueMudou = (m: Pick<MudancaMedida, "campo" | "de" | "para">) => `${m.campo === "roas" ? "ROAS" : "Verba"} de ${valorDaMudanca(m, m.de)} para ${valorDaMudanca(m, m.para)}`;

/** O que mudou no produto no meio da medição, e que não veio da mudança. A margem que aparece é a de verdade; o veredito é o de sem isso. */
function falaDoMeio(m: MudancaMedida): string {
  if (m.preco) return ` O preço ${m.preco > 0 ? "subiu" : "caiu"} ${Math.round(Math.abs(m.preco))}% nos mesmos dias, então não dá para saber o que foi de cada um.`;
  if (!m.clique) return "";
  const ta = m.antes.tarifa, td = m.depois.tarifa, piorou = m.depois.produto! < m.antes.produto!;
  const oQue = ta != null && td != null && Math.abs(td - ta) >= 3 && (td > ta) === piorou ? `a tarifa do ML foi de ${pctBR(ta)} para ${pctBR(td)} da venda` : `o produto passou a deixar ${piorou ? "menos" : "mais"} antes do Ads: de ${pctBR(m.antes.produto!)} para ${pctBR(m.depois.produto!)}`;
  return ` No meio, ${oQue}.${m.clique.margem == null ? "" : ` Sem isso, a margem teria ido para ${pctBR(m.clique.margem)}.`}`;
}

export type Resultado = { tom: Tom; palavra: string; texto: string };
export function resultadoDa(m: MudancaMedida): Resultado {
  const vale = soOClique(m), la = porDia(m.antes, m.antes.lucro), ld = porDia(vale, vale.lucro), margem = (v: number | null) => (v == null ? "sem venda" : pctBR(v));
  const conta = m.antes.gasto > 0 && m.depois.dias ? `Margem: ${margem(m.antes.margem)} → ${margem(m.depois.margem)}. Lucro por dia: ${reais(la)} → ${reais(porDia(m.depois, m.depois.lucro))}.${falaDoMeio(m)}${m.junto ? " Mexeu nela de novo antes dos 5 dias." : ""}` : "";
  switch (m.veredito) {
    case "certo": return { tom: "bom", palavra: "Deu certo", texto: conta };
    case "nao": return { tom: "ruim", palavra: "Não deu certo", texto: conta };
    case "meio": return { tom: "meio", palavra: ld < la ? "Margem subiu, lucro caiu" : "Lucro subiu, margem não", texto: conta };
    case "poucas": return { tom: "pouco", palavra: "Vendeu pouco para dizer", texto: conta };
    case "preco": return { tom: "pouco", palavra: "O preço mudou junto", texto: conta };
    case "cedo": return { tom: "pouco", palavra: `Medindo até ${diaCurto(m.fecha)}`, texto: conta };
    default: return { tom: "pouco", palavra: "Sem comparação", texto: m.antes.gasto > 0 ? "" : "A campanha não gastava antes desta mudança." };
  }
}

// ── A conta do ROAS de cada campanha ───────────────────────────────────────

/** Que margem este ROAS tende a dar, e que ROAS daria os 10%. null = falta venda para a conta. */
export type ContaDoRoas = { produto: number; roas: number; margem: number; paraBoa: number | null; /** Os 10% cabem num ROAS que a loja usa. */ chega: boolean };
export function contaDoRoas(h: Pick<ResumoDoHistorico, "entrega" | "campanhas">, campanha: string, roas: number, r: RegrasAds = REGRAS_ADS): ContaDoRoas | null {
  const produto = h.campanhas[campanha]?.recente.produto;
  if (!h.entrega || produto == null || roas <= 0) return null;
  const paraBoa = roasPara(produto, r.margemBoa, h.entrega);
  return { produto, roas, margem: margemNormal(produto, roas, h.entrega), paraBoa, chega: paraBoa != null && paraBoa <= r.roasMaximo };
}
export function falaDaConta(c: ContaDoRoas, r: RegrasAds = REGRAS_ADS): string {
  const meta = `${r.margemBoa}%`;
  return `Com ROAS ${roasBR(c.roas)} ela tende a dar ${pctBR(c.margem)}. ${c.margem >= r.margemBoa ? "" : c.chega ? `Para ${meta}, o ROAS teria que ser ${roasBR(Math.round(c.paraBoa! * 10) / 10)}.` : `Só com ROAS não chega a ${meta}: o produto deixa ${pctBR(c.produto)} antes do Ads. É preço ou custo.`}`.trim();
}

/** A tarifa é onde o ML paga a parte dele numa promoção: ela cai quando a promoção começa e volta quando acaba. */
const falaDaTarifa = (t: Patamar) => `a tarifa do ML foi de ${pctBR(t.de)} para ${pctBR(t.para)} da venda em ${diaCurto(t.desde)}. Costuma ser o ${t.para > t.de ? "fim" : "começo"} de uma promoção em que ele paga parte.`;

/** A melhor fase dela foi com o ML cobrando menos? Sem dizer isso, parece que bastaria voltar para aquele ROAS. */
export function tarifaDaFase(c: HistoricoDaCampanha): string {
  const antes = c.melhor?.j.tarifa, hoje = c.recente.tarifa;
  return antes != null && hoje != null && hoje - antes >= 3 ? ` Naqueles dias a tarifa do ML era ${pctBR(antes)}, e hoje é ${pctBR(hoje)}.` : "";
}

/** Por que a margem dos últimos 5 dias mudou, contra os 15 de antes. Só fala quando há um motivo claro. */
export function falaDoMotivo(c: HistoricoDaCampanha | undefined): string | null {
  const d = c?.diagnostico;
  if (!d) return null;
  const t = d.tarifa, tambem = (subiu: boolean) => (t && t.para > t.de === subiu ? ` Além disso, ${falaDaTarifa(t)}` : "");
  const ca = (d.antes.unidades / d.antes.cliques) * 100, cd = (d.agora.unidades / d.agora.cliques) * 100, conversao = `${pctBR(ca)} dos cliques viravam venda, e agora ${pctBR(cd)}`;
  const preco = d.preco ? `o preço foi de ${fmtBRL(d.preco.de)} para ${fmtBRL(d.preco.para)} em ${diaCurto(d.preco.desde)}` : "";
  if (d.conversao === "caiu") return `Está vendendo menos por clique: ${conversao}.${d.preco && d.preco.para > d.preco.de ? ` Isso veio junto com o preço: ${preco}.` : ""}${tambem(true)}`;
  if (d.conversao === "subiu") return `Está vendendo mais por clique: ${conversao}.${d.preco && d.preco.para < d.preco.de ? ` Isso veio junto com o preço: ${preco}.` : ""}${tambem(false)}`;
  if (t) {
    const antes = d.antes.produto!, agora = d.agora.produto, andou = agora != null && (t.para > t.de ? agora < antes - 1 : agora > antes + 1);
    return `${falaDaTarifa(t).replace(/^a/, "A")}${andou ? ` O produto deixa ${t.para > t.de ? "menos" : "mais"} antes do Ads: de ${pctBR(antes)} para ${pctBR(agora)}.` : ""}`;
  }
  // A tarifa conhecida e parada não é o motivo: não mandar olhar à toa.
  if (d.produto && d.produto.para < d.produto.de) return `Com o mesmo preço, o produto deixa menos desde ${diaCurto(d.produto.desde)}: de ${pctBR(d.produto.de)} para ${pctBR(d.produto.para)} antes do Ads. Confira o custo${d.antes.tarifa != null && d.agora.tarifa != null ? "" : ", a tarifa"} e o frete.`;
  if (d.efeitos.produto <= -3) return `O produto está deixando menos antes do Ads: de ${pctBR(d.antes.produto!)} para ${pctBR(d.agora.produto ?? d.antes.produto!)}.${d.preco ? ` ${preco[0].toUpperCase()}${preco.slice(1)}.` : ""}`;
  if (d.efeitos.clique <= -3) return `O clique ficou mais caro: de ${fmtBRL(d.antes.gasto / d.antes.cliques)} para ${fmtBRL(d.agora.gasto / d.agora.cliques)}.`;
  return null;
}

type TrechoMedido = Trecho & { antes: number; margem: number };
const medido = (t: Trecho | undefined): t is TrechoMedido => t?.antes != null && t.margem != null && t.vezes >= CASOS;
/** O começo parado e a melhora depois, comparando as mesmas vezes. null = o histórico não mostra isso. */
export function demoraParaAparecer([comeco, depois]: readonly Trecho[]): { comeco: TrechoMedido; depois: TrechoMedido } | null {
  return medido(comeco) && medido(depois) && comeco.margem < comeco.antes + 1 && depois.margem > depois.antes + 1 ? { comeco, depois } : null;
}

// ── As conclusões ──────────────────────────────────────────────────────────

export type Licao = { id: string; tom: Tom; titulo: string; texto: string; /** O número que prova, em uma linha: a resposta do robô. */ curto: string };

export function licoesDoHistorico(h: ResumoDoHistorico, r: RegrasAds = REGRAS_ADS): Licao[] {
  const saida: Licao[] = [], faixa = (id: FaixaId) => h.subir.find((f) => f.id === id)!;
  const grande = faixa("prejuizo"), boa = faixa("boa"), meio = [faixa("zero"), faixa("pouca")], certo = soma(meio.map((f) => f.certo)), medidas = soma(meio.map((f) => f.medidas));
  if (grande.medidas >= CASOS) saida.push({ id: "prejuizo", tom: tomDaFaixa(grande), titulo: tomDaFaixa(grande) === "bom" ? "Com prejuízo grande, subir o ROAS funciona" : "Com prejuízo grande, subir o ROAS nem sempre resolve", texto: `${falaDaFaixa(grande)} ${efeitoDaFaixa(grande)}`, curto: `${vezes(grande.certo, grande.medidas)}.` });
  if (medidas >= CASOS) {
    const tom = tomDaFaixa({ certo, medidas });
    saida.push({ id: "meio", tom, titulo: tom === "meio" ? "Perto do zero, subir o ROAS é meio a meio" : tom === "bom" ? "Perto do zero, subir o ROAS também funciona" : "Perto do zero, subir o ROAS quase não ajuda", texto: `Com margem de −5% a ${r.margemRuim}%, deu certo em ${vezes(certo, medidas)}. Nessa faixa, olhe também o preço e o custo.`, curto: `${vezes(certo, medidas)}.` });
  }
  if (boa.medidas >= CASOS) saida.push({ id: "boa", tom: tomDaFaixa(boa), titulo: tomDaFaixa(boa) === "ruim" ? `Acima de ${r.margemRuim}%, não suba o ROAS` : `Acima de ${r.margemRuim}%, subir o ROAS`, texto: `${falaDaFaixa(boa)} ${efeitoDaFaixa(boa)}`, curto: boa.certo ? `deu certo em ${vezes(boa.certo, boa.medidas)}.` : `não deu certo em nenhuma das ${boa.medidas} vezes.` });
  const t = demoraParaAparecer(h.ritmo);
  if (t) {
    const nos = `Nos ${t.comeco.ate} primeiros dias a margem foi de ${pctBR(t.comeco.antes)} para ${pctBR(t.comeco.margem)}`, foi = `de ${pctBR(t.depois.antes)} para ${pctBR(t.depois.margem)}`;
    saida.push({ id: "tempo", tom: "meio", titulo: `Os ${t.comeco.ate} primeiros dias não dizem nada`, texto: `${nos}. Do ${t.depois.de}º ao ${t.depois.ate}º dia, ${foi}. Por isso a regra é esperar ${r.espera} dias depois de subir o ROAS.`, curto: `depois de subir o ROAS, a melhora só aparece do ${t.depois.de}º dia em diante (${foi}).` });
  }
  if (h.entrega) {
    const usados = Object.values(h.campanhas).flatMap((c) => (c.fases.length ? [c.fases.at(-1)!.roas] : [])).sort((a, b) => a - b), roas = usados[usados.length >> 1];
    if (roas) { const clique = 100 / (h.entrega * roas); saida.push({ id: "produto", tom: "meio", titulo: "Quem manda na margem é o produto", texto: `A venda do clique entrega ${Math.round(h.entrega * 100)}% do ROAS objetivo. Com ROAS ${roasBR(roas)}, o Ads leva ${pctBR(clique)} da venda: para sobrar ${r.margemBoa}%, o produto precisa deixar ${pctBR(clique + r.margemBoa)} antes do Ads.`, curto: `com ROAS ${roasBR(roas)}, para sobrar ${r.margemBoa}% ele precisa deixar ${pctBR(clique + r.margemBoa)} antes do Ads.` }); }
  }
  const cheios = resumoDosCheios(h);
  if (cheios && cheios.vezes >= CASOS) saida.push({ id: "cheio", tom: "bom", titulo: "Com o estoque acabando, o preço cheio rende mais", texto: `${falaDosCheios(cheios)} ${falaDoCliqueNoCheio(cheios)}`.trim(), curto: `cada unidade deixou ${fmtBRL(cheios.porUnidade)}, e não ${fmtBRL(cheios.porUnidadeAntes)}.` });
  const ajudas = resumoDasAjudas(h);
  if (ajudas && ajudas.vezes >= CASOS) {
    const tom = tomDaFaixa({ certo: ajudas.subiu, medidas: ajudas.vezes });
    saida.push({ id: "ajuda", tom, titulo: tom === "bom" ? "Promoção em que o ML paga parte costuma render mais" : tom === "ruim" ? "Promoção em que o ML paga parte não rendeu mais" : "Promoção em que o ML paga parte nem sempre rende mais", texto: falaDasAjudas(ajudas), curto: `o lucro por dia subiu em ${vezes(ajudas.subiu, ajudas.vezes)}.` });
  }
  if (h.verbaNoLimite.total >= 100) {
    const pct = (h.verbaNoLimite.dias / h.verbaNoLimite.total) * 100;
    if (pct < 20) saida.push({ id: "verba", tom: "pouco", titulo: "A verba quase nunca é o que segura", texto: `Só em ${Math.round(pct)}% dos dias uma campanha chegou perto do limite. Mudar a verba fora desses dias não faz diferença.`, curto: `uma campanha só chegou perto do limite em ${Math.round(pct)}% dos dias.` });
  }
  return saida;
}

export type ResumoDosCheios = { vezes: number; unidades: number; porUnidade: number; porUnidadeAntes: number; /** Margem da venda do clique nas vezes em que o Ads ficou ligado. */ clique: { vezes: number; antes: number; cheio: number } | null };
/** Cada unidade vale o mesmo peso: um dia bom com 20 vendas ensina mais que outro com 2. */
export function resumoDosCheios(h: Pick<ResumoDoHistorico, "cheios">): ResumoDosCheios | null {
  const un = soma(h.cheios.map((c) => c.unidades));
  if (!un) return null;
  const ligados = h.cheios.flatMap((c) => c.clique ?? []), margem = (qual: "antes" | "cheio") => (soma(ligados.map((c) => c[qual].lucro)) / soma(ligados.map((c) => c[qual].venda))) * 100, antes = margem("antes"), cheio = margem("cheio");
  return {
    vezes: h.cheios.length, unidades: un, porUnidade: soma(h.cheios.map((c) => c.porUnidade * c.unidades)) / un, porUnidadeAntes: soma(h.cheios.map((c) => c.porUnidadeAntes * c.unidades)) / un,
    clique: Number.isFinite(antes) && Number.isFinite(cheio) ? { vezes: ligados.length, antes, cheio } : null,
  };
}
/** `subiu`: em quantas o lucro por dia foi maior que nos 7 dias antes. Lucro de um dia, na média das vezes, antes do Ads. */
export type ResumoDasAjudas = { vezes: number; subiu: number; antes: number; durante: number; /** Só das que já acabaram. */ depois: number | null };
export function resumoDasAjudas({ ajudas }: Pick<ResumoDoHistorico, "ajudas">): ResumoDasAjudas | null {
  if (!ajudas.length) return null;
  const media = (l: readonly number[]) => soma(l) / l.length, depois = ajudas.flatMap((a) => (a.depois ? [a.depois.lucro] : []));
  return { vezes: ajudas.length, subiu: ajudas.filter((a) => a.durante.lucro > a.antes.lucro + 0.3).length, antes: media(ajudas.map((a) => a.antes.lucro)), durante: media(ajudas.map((a) => a.durante.lucro)), depois: depois.length ? media(depois) : null };
}
export const falaDasAjudas = (a: ResumoDasAjudas) => `Nas ${a.vezes} vezes em que a tarifa caiu por uma promoção assim, o lucro por dia de cada anúncio subiu em ${a.subiu}: de ${reais(a.antes)} para ${reais(a.durante)}, antes do Ads.${a.depois == null ? "" : ` Quando ela acabou, foi para ${reais(a.depois)}.`}`;
export const falaDosCheios = (c: ResumoDosCheios) => `Em ${c.vezes === 1 ? "1 vez" : `${c.vezes} vezes`} que o preço voltou ao cheio por poucos dias, cada unidade deixou ${fmtBRL(c.porUnidade)} no lugar de ${fmtBRL(c.porUnidadeAntes)}.`;
/** O preço cheio com o Ads ligado. É conversa de dono: a regra ainda manda pausar. */
export const falaDoCliqueNoCheio = (c: ResumoDosCheios) => (c.clique && c.clique.vezes >= CASOS ? `Em ${c.clique.vezes} delas o Ads ficou ligado, e a venda do clique deu ${pctBR(c.clique.cheio)} de margem, contra ${pctBR(c.clique.antes)} antes.` : "");
