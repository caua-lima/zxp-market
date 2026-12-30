/**
 * Por que a margem do dia caiu (ou subiu), e em qual produto. Puro: quem lê é lib/robo/margem.ts.
 *
 * A margem é a do bloco "Vendas do Dia" do Dashboard: lucro depois do Ads ÷ venda, sem os
 * custos do mês. A comparação é com os 7 dias antes, porque um dia só oscila demais.
 *
 * O efeito de cada produto soma exatamente a diferença. Ele puxa para baixo quando deixa
 * menos do que a média da semana, ou quando era um dos bons e vendeu menos:
 *
 *   efeito = (lucro − venda × margem da semana) ÷ venda do dia
 *          − (lucro da semana − venda da semana × margem da semana) ÷ venda da semana
 */
import { fmtBRL } from "../calc";
import { recorteDoProduto } from "../margem-sem-produtos";
import type { FichaDoRobo } from "./ficha";
import { diaCurto, margemVisivel, pctBR } from "./regras-ads";

export type LinhaDaMargem = { nome: string; retorno: number; custo: number; envio: number; imposto: number; taxa: number; ads: number; lucro: number; qty: number };
export type LadoDaMargem = { linhas: readonly LinhaDaMargem[]; pedidos: number; /** Pedidos sem o frete confirmado: a margem real é menor. */ semFrete: number };
export type Causa = "so_ads" | "ads" | "preco" | "custo" | "envio" | "taxa" | "vendeu_mais" | "vendeu_menos" | "novo" | "melhorou";
export type EfeitoDoProduto = {
  nome: string;
  /** Pontos de margem que ele tirou (negativo) ou deu ao dia. */
  pontos: number;
  qty: number;
  retorno: number;
  lucro: number;
  ads: number;
  margem: number | null;
  margemAntes: number | null;
  causa: Causa;
  porque: string;
};
export type MargemDoDia = {
  dia: string;
  hoje: boolean;
  retorno: number;
  lucro: number;
  pedidos: number;
  semFrete: number;
  margem: number | null;
  /** Dos 7 dias antes. */
  antes: number | null;
  diferenca: number | null;
  /** Quanto da venda o Ads levou, em %. */
  ads: { dia: number | null; antes: number | null };
  baixaram: EfeitoDoProduto[];
  subiram: EfeitoDoProduto[];
  produtos: EfeitoDoProduto[];
};

/** Menos que isto, em pontos de margem, é ruído. */
const MINIMO_QUE_CONTA = 0.15;
const zero = (nome: string): LinhaDaMargem => ({ nome, retorno: 0, custo: 0, envio: 0, imposto: 0, taxa: 0, ads: 0, lucro: 0, qty: 0 });

/** Um produto pode ter vários anúncios: aqui ele é um só. */
function porProduto(linhas: readonly LinhaDaMargem[]): Map<string, LinhaDaMargem> {
  const m = new Map<string, LinhaDaMargem>();
  for (const l of linhas) {
    const a = m.get(l.nome) ?? zero(l.nome);
    m.set(l.nome, { nome: l.nome, retorno: a.retorno + l.retorno, custo: a.custo + l.custo, envio: a.envio + l.envio, imposto: a.imposto + l.imposto, taxa: a.taxa + l.taxa, ads: a.ads + l.ads, lucro: a.lucro + l.lucro, qty: a.qty + l.qty });
  }
  return m;
}
const soma = (linhas: readonly LinhaDaMargem[]) => linhas.reduce((s, l) => ({ retorno: s.retorno + l.retorno, lucro: s.lucro + l.lucro, ads: s.ads + l.ads }), { retorno: 0, lucro: 0, ads: 0 });
const pct = (parte: number, todo: number) => (todo > 0 ? (parte / todo) * 100 : null);

/** A causa principal dentro do produto: o que mais cresceu como fatia da venda dele. */
function explicar(d: LinhaDaMargem, a: LinhaDaMargem, totalDia: number, totalAntes: number, pontos: number): { causa: Causa; porque: string } {
  if (d.retorno <= 0 && d.ads > 0) return { causa: "so_ads", porque: `Gastou ${fmtBRL(d.ads)} de Ads e não vendeu.` };
  const md = pct(d.lucro, d.retorno), ma = pct(a.lucro, a.retorno), fatiaDia = pct(d.retorno, totalDia) ?? 0, fatiaAntes = pct(a.retorno, totalAntes) ?? 0;
  if (d.retorno <= 0) return { causa: "vendeu_menos", porque: `Não vendeu, e na semana deixava ${pctBR(ma ?? 0)} de margem com ${pctBR(fatiaAntes)} da venda.` };
  if (a.retorno <= 0) return { causa: "novo", porque: `Não vendeu nos 7 dias antes. Agora deixa ${pctBR(md!)} de margem.` };
  const mudou = md! - ma!;
  if (pontos < 0 ? mudou > -1 : mudou < 1) {
    return fatiaDia >= fatiaAntes
      ? { causa: "vendeu_mais", porque: `Vendeu mais que o normal: ${pctBR(fatiaDia)} da venda, contra ${pctBR(fatiaAntes)} na semana. Ele deixa ${pctBR(md!)} de margem.` }
      : { causa: "vendeu_menos", porque: `Vendeu menos que o normal: ${pctBR(fatiaDia)} da venda, contra ${pctBR(fatiaAntes)} na semana. Ele deixa ${pctBR(md!)} de margem.` };
  }
  if (pontos >= 0) return { causa: "melhorou", porque: `A margem dele foi de ${pctBR(ma!)} para ${pctBR(md!)}.` };

  const precoDia = d.qty > 0 ? d.retorno / d.qty : 0, precoAntes = a.qty > 0 ? a.retorno / a.qty : 0, custoDia = d.qty > 0 ? d.custo / d.qty : 0, custoAntes = a.qty > 0 ? a.custo / a.qty : 0;
  const fatia = (x: number, l: LinhaDaMargem) => (x / l.retorno) * 100;
  const custoSubiu = custoAntes > 0 && custoDia > custoAntes * 1.02;
  const opcoes: { causa: Causa; peso: number; porque: string }[] = [
    { causa: "ads", peso: fatia(d.ads, d) - fatia(a.ads, a), porque: `O Ads levou ${pctBR(fatia(d.ads, d))} da venda dele, contra ${pctBR(fatia(a.ads, a))} na semana.` },
    { causa: "envio", peso: fatia(d.envio, d) - fatia(a.envio, a), porque: `O envio pesou ${pctBR(fatia(d.envio, d))} da venda, contra ${pctBR(fatia(a.envio, a))} na semana.` },
    { causa: "taxa", peso: fatia(d.taxa, d) - fatia(a.taxa, a), porque: `As taxas do Mercado Livre pesaram ${pctBR(fatia(d.taxa, d))} da venda, contra ${pctBR(fatia(a.taxa, a))} na semana.` },
    custoSubiu
      ? { causa: "custo", peso: fatia(d.custo, d) - fatia(a.custo, a), porque: `O custo por unidade foi de ${fmtBRL(custoAntes)} para ${fmtBRL(custoDia)}.` }
      : { causa: "preco", peso: fatia(d.custo, d) - fatia(a.custo, a), porque: `Vendeu a ${fmtBRL(precoDia)} em média, contra ${fmtBRL(precoAntes)} na semana.` },
  ];
  const maior = opcoes.sort((x, y) => y.peso - x.peso)[0];
  return { causa: maior.causa, porque: `${maior.porque} A margem dele foi de ${pctBR(ma!)} para ${pctBR(md!)}.` };
}

export function explicarMargem(dia: string, ehHoje: boolean, d: LadoDaMargem, a: LadoDaMargem): MargemDoDia {
  const doDia = porProduto(d.linhas), daSemana = porProduto(a.linhas), td = soma(d.linhas), ta = soma(a.linhas);
  const margem = pct(td.lucro, td.retorno), antes = pct(ta.lucro, ta.retorno), base = (antes ?? 0) / 100;
  const produtos = margem == null || antes == null ? [] : [...new Set([...doDia.keys(), ...daSemana.keys()])].map((nome): EfeitoDoProduto => {
    const x = doDia.get(nome) ?? zero(nome), y = daSemana.get(nome) ?? zero(nome);
    const pontos = ((x.lucro - x.retorno * base) / td.retorno - (y.lucro - y.retorno * base) / ta.retorno) * 100;
    return { nome, pontos, qty: x.qty, retorno: x.retorno, lucro: x.lucro, ads: x.ads, margem: pct(x.lucro, x.retorno), margemAntes: pct(y.lucro, y.retorno), ...explicar(x, y, td.retorno, ta.retorno, pontos) };
  }).sort((x, y) => x.pontos - y.pontos);
  return {
    dia, hoje: ehHoje, retorno: td.retorno, lucro: td.lucro, pedidos: d.pedidos, semFrete: d.semFrete, margem, antes,
    diferenca: margem != null && antes != null ? margemVisivel(margem) - margemVisivel(antes) : null,
    ads: { dia: pct(td.ads, td.retorno), antes: pct(ta.ads, ta.retorno) },
    baixaram: produtos.filter((p) => p.pontos <= -MINIMO_QUE_CONTA), subiram: produtos.filter((p) => p.pontos >= MINIMO_QUE_CONTA).reverse(), produtos,
  };
}

const pontosBR = (n: number) => `${Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${Math.abs(n) < 2 ? "ponto" : "pontos"}`;
export const tituloDoEfeito = (p: EfeitoDoProduto) => `${p.pontos < 0 ? "Tirou" : "Somou"} ${pontosBR(p.pontos)} da margem do dia`.replace(/^(Somou .*) da margem/, "$1 na margem");

/** A resposta em palavras: caiu ou não, quanto, e quem puxou. */
/** `queda`: perguntou por que caiu. `venda`: quer saber como foi o dia ou quanto vendeu, e a venda vem primeiro. */
export type JeitoDaMargem = "queda" | "venda" | "margem";
export const jeitoDaMargem = (pergunta: string): JeitoDaMargem => { const t = pergunta.toLowerCase(); return /\b(caiu|caindo|baixou|piorou|derrubou|puxou)\b/.test(t) ? "queda" : /margem|lucro|preju[ií]zo/.test(t) ? "margem" : "venda"; };

export function textoDaMargem(m: MargemDoDia, metaLiquida: number, jeito: JeitoDaMargem = "queda"): string {
  const quando = m.hoje ? "A margem de hoje, até agora," : `A margem de ${diaCurto(m.dia)}`;
  if (m.margem == null) return m.hoje ? "Ainda não teve venda hoje, então não tem margem para olhar." : `Não teve venda em ${diaCurto(m.dia)}.`;
  const partes: string[] = [];
  const dinheiro = `${fmtBRL(m.lucro)} de ${m.lucro < 0 ? "prejuízo" : "lucro"}`.replace("R$ -", "R$ ").replace("-R$", "R$"), pedidos = m.pedidos === 1 ? "1 pedido" : `${m.pedidos} pedidos`;
  if (jeito === "venda") partes.push(m.hoje ? `Hoje, até agora, a loja vendeu ${fmtBRL(m.retorno)} em ${pedidos}, com ${dinheiro}.` : `Em ${diaCurto(m.dia)} a loja vendeu ${fmtBRL(m.retorno)} em ${pedidos}, com ${dinheiro}.`);
  const v = margemVisivel(m.margem), estado = `${quando} ${m.hoje ? "está" : "foi"}${m.hoje ? " em" : " de"} ${pctBR(m.margem)}`;
  if (m.diferenca == null || m.antes == null) partes.push(`${estado}.`);
  else if (m.diferenca <= -0.1) partes.push(jeito === "queda" ? `Caiu ${pontosBR(m.diferenca)}. ${estado}, contra ${pctBR(m.antes)} nos 7 dias antes.` : `${estado}, ${pontosBR(m.diferenca)} abaixo dos 7 dias antes.`);
  else if (m.diferenca >= 0.1) partes.push(jeito === "queda" ? `Não caiu: subiu ${pontosBR(m.diferenca)}. ${estado}, contra ${pctBR(m.antes)} nos 7 dias antes.` : `${estado}, ${pontosBR(m.diferenca)} acima dos 7 dias antes.`);
  else partes.push(`${jeito === "queda" ? "Ficou igual. " : ""}${estado}, a mesma dos 7 dias antes.`);
  if (jeito !== "venda") partes.push(`São ${dinheiro} em ${fmtBRL(m.retorno)} de venda, com ${pedidos}.`);
  partes.push(v >= metaLiquida ? `Está acima da meta de ${metaLiquida}%.` : `A meta é ${metaLiquida}%.`);
  if (m.ads.dia != null && m.ads.antes != null && m.ads.dia - m.ads.antes >= 1) partes.push(`O Ads levou ${pctBR(m.ads.dia)} da venda, contra ${pctBR(m.ads.antes)} na semana.`);
  if (m.pedidos < 10) partes.push("Com tão poucos pedidos, uma venda a mais muda bastante a conta.");
  if (m.semFrete > 0) partes.push(`Falta o frete de ${m.semFrete === 1 ? "1 pedido" : `${m.semFrete} pedidos`}, então a margem real é um pouco menor.`);
  return partes.join(" ");
}

/** "Qual a margem da caneca ontem?": a dela primeiro. A da loja fica no fim, para comparar. */
export function textoDoProduto(m: MargemDoDia, nomes: readonly string[]): string | null {
  const delas = m.produtos.filter((p) => nomes.includes(p.nome)), quando = m.hoje ? "hoje, até agora" : `em ${diaCurto(m.dia)}`;
  if (!delas.length || m.margem == null) return null;
  const linhas = delas.map((p) => (p.margem == null || p.retorno <= 0 ? `${p.nome} não vendeu ${quando}.` : `${p.nome} deixou ${pctBR(p.margem)} de margem ${quando}${p.margemAntes == null ? "" : `, contra ${pctBR(p.margemAntes)} nos 7 dias antes`}.`));
  return `${linhas.join("\n")}\n\nA loja toda ${m.hoje ? "está em" : "ficou em"} ${pctBR(m.margem)}.`;
}

/** "Qual produto deu prejuízo ontem?", "quem vendeu mais hoje?" */
export type QuemNoDia = "prejuizo" | "lucro" | "venda";
const NO_RANKING = 5;

/** Quem deu prejuízo, mais lucro ou mais venda no dia. `produtos`: os que ganham ficha, porque pedem alguma coisa. */
export function quemNoDia(m: MargemDoDia, quem: QuemNoDia): { texto: string; produtos?: string[] } {
  const quando = m.hoje ? "hoje, até agora" : `em ${diaCurto(m.dia)}`, reais = (v: number) => fmtBRL(Math.abs(v));
  if (quem === "prejuizo") {
    const perdas = m.produtos.filter((p) => p.lucro < -0.005).sort((a, b) => a.lucro - b.lucro), total = reais(perdas.reduce((s, p) => s + p.lucro, 0));
    if (!perdas.length) return { texto: `Nenhum produto deu prejuízo ${quando}. A margem do dia ${m.hoje ? "está em" : "foi de"} ${pctBR(m.margem ?? 0)}.` };
    const cedo = m.hoje && perdas.some((p) => p.causa === "so_ads") ? " O dia não acabou: quem só gastou Ads ainda pode vender." : "";
    return { texto: `${perdas.length === 1 ? "1 produto deu" : `${perdas.length} produtos deram`} prejuízo ${quando}, somando ${total}.${cedo}${perdas.length > NO_RANKING ? ` Os ${NO_RANKING} que mais perderam:` : ""}`, produtos: perdas.slice(0, NO_RANKING).map((p) => p.nome) };
  }
  const valor = (p: EfeitoDoProduto) => (quem === "lucro" ? p.lucro : p.retorno);
  const ordem = m.produtos.filter((p) => valor(p) > 0.005).sort((a, b) => valor(b) - valor(a)).slice(0, NO_RANKING);
  if (!ordem.length) return { texto: `Nenhum produto ${quem === "lucro" ? "deu lucro" : "vendeu"} ${quando}.` };
  const linha = (p: EfeitoDoProduto) => (quem === "lucro" ? `${reais(p.lucro)}, ${pctBR(p.margem ?? 0)} de margem` : `${reais(p.retorno)}, ${p.qty} un`);
  return { texto: `${quem === "lucro" ? "Quem mais deu lucro" : "Quem mais vendeu"} ${quando}:\n\n${ordem.map((p, i) => `${i + 1}. ${p.nome}: ${linha(p)}`).join("\n")}` };
}

/** Quantos produtos aparecem na resposta: os que mais pesaram. */
const QUANTOS = 3;

/**
 * As fichas de quem puxou a margem. `noAds` dá a decisão do Ads para o produto, porque
 * a causa mais comum é ele, e é a única que se resolve ali mesmo.
 */
export function fichasDaMargem(m: MargemDoDia, e: { /** Só estes, se a pergunta citou algum. */ produtos?: readonly string[]; /** Perguntou quem deu prejuízo: o título é quanto cada um perdeu, e não o peso na margem. */ perdas?: boolean; noAds?: (produto: string) => string | null } = {}): FichaDoRobo[] {
  const daLista = e.produtos?.length ? m.produtos.filter((p) => e.produtos!.includes(p.nome)) : null;
  // Quem perdeu mais vem na frente, que é a ordem em que a lista chega.
  const pedidos = daLista && e.perdas ? daLista.sort((a, b) => e.produtos!.indexOf(a.nome) - e.produtos!.indexOf(b.nome)) : daLista;
  const subiu = (m.diferenca ?? 0) >= 0.1;
  const escolhidos = pedidos ?? (subiu ? [...m.subiram.slice(0, 2), ...m.baixaram.slice(0, 2)] : m.baixaram.slice(0, QUANTOS));
  // Citou o produto: antes do motivo, quanto ele vendeu e deixou.
  const vendeu = (p: EfeitoDoProduto) => (pedidos && p.retorno > 0 ? `Vendeu ${p.qty} un, ${fmtBRL(p.retorno)} no total${e.perdas ? ". " : `, e ${p.lucro < 0 ? "deu prejuízo de" : "deixou"} ${fmtBRL(Math.abs(p.lucro))}. `}` : "");
  const tituloDe = (p: EfeitoDoProduto) => (e.perdas ? `Perdeu ${fmtBRL(Math.abs(p.lucro))}` : Math.abs(p.pontos) < 0.05 ? "Não mexeu na margem do dia" : tituloDoEfeito(p));
  return escolhidos.map((p): FichaDoRobo => {
    const ruim = e.perdas || p.pontos < 0, queima = ruim ? recorteDoProduto(p.nome, m.dia)?.motivo : undefined;
    if (queima) return { id: p.nome, nome: p.nome, titulo: tituloDe(p), porque: `${vendeu(p)}${p.porque}`, regra: "", avisos: [`Este produto está em ${queima}, por decisão do Cauã. Deixe como está.`], grupo: "deixar" };
    const ads = p.causa === "ads" || p.causa === "so_ads" ? e.noAds?.(p.nome) ?? null : null;
    const oQueFazer = !ruim ? "" : {
      ads: ads ? `No Ads: ${ads}` : "", so_ads: ads ? `No Ads: ${ads}` : "",
      preco: `Confira a promoção dele: só vale a que deixa pelo menos 10%.`,
      custo: "Confira se o custo dele no Estoque está certo. Se subiu mesmo, fale com o Cauã sobre o preço.",
      taxa: `Pode ser o fim de uma promoção em que o Mercado Livre pagava parte. Veja se tem outra que deixa pelo menos 10%.`,
      envio: "", vendeu_mais: "", vendeu_menos: "", novo: "", melhorou: "",
    }[p.causa];
    return { id: p.nome, nome: p.nome, titulo: tituloDe(p), porque: `${vendeu(p)}${p.porque}`, regra: "", avisos: oQueFazer ? [oQueFazer] : [], grupo: !ruim ? "deixar" : oQueFazer ? "mexer" : "conferir" };
  });
}

/** O que perguntar depois, pela causa de quem mais puxou. */
export function seguintesDaMargem(m: MargemDoDia): string[] {
  const causas = m.baixaram.slice(0, QUANTOS), preco = causas.find((p) => p.causa === "preco" || p.causa === "taxa");
  return [
    ...(causas.some((p) => p.causa === "ads" || p.causa === "so_ads") ? ["O que eu faço no Ads hoje?"] : []),
    ...(preco ? [`Qual promoção vale para ${preco.nome}?`] : []),
    ...(m.hoje ? ["E a margem de ontem?"] : []),
  ];
}
