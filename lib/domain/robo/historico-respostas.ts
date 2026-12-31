/**
 * AS RESPOSTAS SOBRE O QUE JÁ FOI FEITO NO ADS. entender-historico.ts diz o que foi perguntado,
 * historico.ts faz a conta e aqui sai a frase: começa pelo sim ou não, mostra o número e
 * termina com o que fazer.
 *
 * O que fazer é sempre o que a regra do dono manda (a ficha da campanha vai junto). O histórico
 * explica e avisa; não troca a decisão.
 *
 * Puro.
 */
import { fmtBRL } from "../calc";
import { limitesDoMes } from "../periodos";
import type { PerguntaDeHistorico } from "./entender-historico";
import { faixaDe, porDia, roasPara, type Faixa, type Janela, type Mes, type MudancaMedida, type ResumoDoHistorico } from "./historico";
import { contaDoRoas, demoraParaAparecer, efeitoDaFaixa, falaDaConta, falaDaFaixa, falaDasAjudas, falaDoCliqueNoCheio, falaDoMotivo, falaDosCheios, licoesDoHistorico, NOME_DA_FAIXA, nomeDoMes, oQueMudou, PALAVRA_DO_TOM, reais, resultadoDa, resumoDasAjudas, resumoDosCheios, tarifaDaFase, tomDaFaixa, type Tom } from "./historico-falas";
import { MARGEM_DA_PROMOCAO } from "./promocoes";
import { diaCurto, oQueFazerComMargem, pctBR, REGRAS_ADS, roasBR, unidades, type RegrasAds } from "./regras-ads";
import type { LeituraPronta, Resposta } from "./responder";

export const SEM_HISTORICO = "Não consegui ler o histórico das campanhas agora. Tente de novo em um minuto.";
/** Tirar da promoção com o estoque no fim: a regra dita em 28/12/2026. */
export const REGRA_DO_PRECO_CHEIO = "A regra: quando o estoque acaba antes de a reposição chegar, tire o anúncio da promoção, deixe no preço cheio e com o Ads ligado.";

const vezes = (q: number) => (q === 1 ? "1 vez" : `${q} vezes`), itens = (l: readonly string[]) => l.map((x) => `• ${x}`).join("\n");
const minuscula = (t: string) => `${t[0].toLowerCase()}${t.slice(1)}`, maiuscula = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}`;
const umaCasa = (v: number) => Math.round(v * 10) / 10, diasNoMes = (mes: string) => Number(limitesDoMes(`${mes}-01`).ate.slice(8, 10));

/** Quantas deram certo, quantas não, e quantas não dão para dizer (pouca venda, cedo demais, ou o preço mudou junto). */
export function placarDe(l: readonly MudancaMedida[]) {
  const quantas = (v: MudancaMedida["veredito"]) => l.filter((m) => m.veredito === v).length, certo = quantas("certo"), nao = quantas("nao"), meio = quantas("meio");
  return { certo, nao, meio, medidas: certo + nao + meio, resto: l.length - certo - nao - meio };
}
type Placar = ReturnType<typeof placarDe>;
function falaDoPlacar(p: Placar): string {
  if (!p.medidas) return "não dá para dizer se deu certo";
  const partes = [p.certo ? `deu certo em ${p.certo}` : "", p.nao ? `não deu ${p.certo ? "" : "certo "}em ${p.nao}` : "", p.meio ? `ficou no meio em ${p.meio}` : ""].filter(Boolean);
  if (!p.resto && (p.certo === p.medidas || p.nao === p.medidas)) return `${p.certo ? "" : "não "}deu certo${p.medidas === 1 ? "" : p.certo ? " em todas" : " em nenhuma"}`;
  const dito = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : partes[0];
  return `${dito}${p.resto ? `. ${p.resto === 1 ? "Uma não dá" : `${p.resto} não dão`} para dizer` : ""}`;
}
export const subidas = (h: Pick<ResumoDoHistorico, "mudancas">, campo: MudancaMedida["campo"], para: "cima" | "baixo") => h.mudancas.filter((m) => m.campo === campo && (para === "cima" ? m.para > m.de : m.para < m.de));

type Dados = { e: PerguntaDeHistorico; h: ResumoDoHistorico; l: LeituraPronta | null; r: RegrasAds };
const roasDeAgora = ({ h, l }: Dados, id: string) => l?.campanhas.find((c) => c.id === id)?.roasAlvo || h.campanhas[id]?.fases.at(-1)?.roas || 0;

// ── de uma campanha ────────────────────────────────────────────────────────

function melhorDela({ h, r }: Dados, id: string): string {
  const c = h.campanhas[id], agora = c?.fases.at(-1), m = c?.melhor;
  if (!agora) return "Ainda não tem dias de Ads guardados dela.";
  if (!m) return `Nenhum ROAS dela deu lucro com venda bastante para servir de exemplo. Hoje está em ${roasBR(agora.roas)}.`;
  const conta = contaDoRoas(h, id, m.roas, r);
  return `O melhor foi o ROAS ${roasBR(m.roas)}, de ${diaCurto(m.de)} a ${diaCurto(m.ate)}: margem de ${pctBR(m.j.margem!)} e lucro de ${reais(porDia(m.j, m.j.lucro))} por dia. ${agora.roas === m.roas ? "É o ROAS de agora." : `Hoje está em ${roasBR(agora.roas)}.`}${tarifaDaFase(c)}${conta ? ` Com o que o produto deixa hoje, ROAS ${roasBR(m.roas)} tende a dar ${pctBR(conta.margem)}.` : ""}`;
}

const TERIA_QUE_SER = "o ROAS dela teria que ser", SEM_CONTA = "Não dá para fazer a conta dela: faltou venda nos últimos 15 dias.";
function roasParaEla(d: Dados, id: string): string {
  const { e, h, r } = d, atual = roasDeAgora(d, id), conta = contaDoRoas(h, id, e.roas ?? (atual || r.roasMaximo), r);
  if (!conta || !h.entrega) return SEM_CONTA;
  if (e.roas) {
    const hoje = atual && atual !== e.roas ? contaDoRoas(h, id, atual, r) : null;
    return `Com ROAS ${roasBR(e.roas)} ela tende a dar ${pctBR(conta.margem)}.${hoje ? ` Com o de hoje, ${roasBR(atual)}, tende a dar ${pctBR(hoje.margem)}.` : ""}`;
  }
  const alvo = e.margem ?? r.margemBoa, roas = roasPara(conta.produto, alvo, h.entrega), deixa = `o produto deixa ${pctBR(conta.produto)} antes do Ads`;
  if (roas == null) return `Nenhum ROAS chega a ${pctBR(alvo)}: ${deixa}. É preço ou custo.`;
  if (roas > r.roasMaximo) return `Só com ROAS não chega a ${pctBR(alvo)}: ${deixa}, e teria que ser ROAS ${roasBR(umaCasa(roas))}. É preço ou custo.`;
  if (atual && roas <= atual) return `Já está bom: com o ROAS de hoje, ${roasBR(atual)}, ela tende a dar ${pctBR(conta.margem)}. Para ${pctBR(alvo)} bastaria ${roasBR(umaCasa(roas))}.`;
  return `Para ${pctBR(alvo)}, ${TERIA_QUE_SER} ${roasBR(umaCasa(roas))}.${atual ? ` Hoje está em ${roasBR(atual)}, que tende a dar ${pctBR(conta.margem)}.` : ""}`;
}

/** Com menos vendas que isto em 5 dias, uma compra a mais ou a menos muda a margem inteira. */
export const POUCA_VENDA = 8;
function porqueDela({ h, r }: Dados, id: string): string {
  const c = h.campanhas[id], d = c?.diagnostico;
  if (!d) return "Ela vendeu ou gastou pouco demais nos últimos 20 dias para eu apontar o motivo.";
  const margem = (j: Janela) => (j.margem == null ? "ela não vendeu pelo clique" : `a margem foi de ${pctBR(j.margem)}`);
  const motivo = falaDoMotivo(c) ?? (d.agora.unidades < POUCA_VENDA ? `Não achei um motivo claro. ${d.agora.unidades === 1 ? "Foi só" : "Foram só"} ${unidades(d.agora.unidades)} em ${r.dias} dias: com tão pouca venda, a margem sobe e desce por sorte.` : "Não achei um motivo claro: o preço, a conversão e o valor do clique estão parecidos com os de antes.");
  return `Nos últimos ${r.dias} dias, até ontem, ${margem(d.agora)}. Nos 15 dias antes, ${margem(d.antes)}.\n\n${motivo}${/preço|custo/.test(motivo) && falaDoMotivo(c) ? " Preço e custo são com o Cauã." : ""}${/Costuma ser o fim/.test(motivo) ? ` Veja se tem outra promoção que deixa pelo menos ${MARGEM_DA_PROMOCAO}%.` : ""}`;
}

function subirNela({ h, l, r }: Dados, id: string): string {
  const dela = subidas(h, "roas", "cima").filter((m) => m.campanha === id), agora = l?.campanhas.find((c) => c.id === id), faixa = agora ? faixaDe({ margem: agora.margemDireta, venda: agora.receitaDireta }, r) : null, f = h.subir.find((x) => x.id === faixa);
  return `${dela.length ? `O ROAS dela já subiu ${vezes(dela.length)}: ${falaDoPlacar(placarDe(dela))}.` : `O ROAS dela não subiu nenhuma vez desde ${diaCurto(h.de)}.`}${f?.medidas ? ` Na loja toda, com a margem que ela tem agora: ${minuscula(falaDaFaixa(f))}` : ""}`;
}

const MAXIMO_DE_LINHAS = 5;
const linhaDaMudanca = (m: MudancaMedida, comNome: boolean) => { const x = resultadoDa(m); return `${diaCurto(m.dia)}${comNome ? `, ${m.nome}` : ""}: ${oQueMudou(m)}. ${x.palavra}.${x.texto ? ` ${x.texto}` : ""}`; };
const NA_ABA = "A lista inteira está na aba Ads, em Alterações de campanha.";
function mudancasDela({ h }: Dados, id: string): string {
  const dela = h.mudancas.filter((m) => m.campanha === id);
  if (!dela.length) return `Não teve mudança de ROAS nem de verba nela desde ${diaCurto(h.de)}.`;
  return `Ela mudou ${vezes(dela.length)} desde ${diaCurto(h.de)}: ${falaDoPlacar(placarDe(dela))}.\n\n${itens(dela.slice(0, MAXIMO_DE_LINHAS).map((m) => linhaDaMudanca(m, false)))}${dela.length > MAXIMO_DE_LINHAS ? `\n\n${NA_ABA}` : ""}`;
}

function cheioDela({ h }: Dados, id: string): string {
  const dela = h.cheios.filter((c) => c.campanha === id);
  if (!dela.length) return "Não achei vez em que ela ficou poucos dias no preço cheio.";
  return `Ficou no preço cheio por poucos dias ${vezes(dela.length)}:\n\n${itens(dela.slice(0, MAXIMO_DE_LINHAS).map((c) => `${diaCurto(c.de)}${c.ate !== c.de ? ` a ${diaCurto(c.ate)}` : ""}: de ${fmtBRL(c.precoAntes)} para ${fmtBRL(c.preco)}, ${unidades(c.unidades)}. Cada uma deixou ${reais(c.porUnidade)}, e antes deixava ${reais(c.porUnidadeAntes)}.`))}`;
}

const REGRA_DA_AJUDA = `A regra não muda: só entre na que deixa pelo menos ${MARGEM_DA_PROMOCAO}% de margem. Na conta que eu faço, a tarifa menor já entra.`;
function ajudaNela({ h }: Dados, id: string): string {
  const dela = h.ajudas.filter((a) => a.campanha === id);
  if (!dela.length) return `Não achei promoção dela em que o Mercado Livre pagou parte desde ${diaCurto(h.de)}.`;
  return `Teve promoção assim ${vezes(dela.length)}:\n\n${itens(dela.slice(0, MAXIMO_DE_LINHAS).map((a) => `${diaCurto(a.de)} a ${diaCurto(a.ate)}, a ${fmtBRL(a.durante.preco)}: tarifa de ${pctBR(a.tarifa)}, e a normal é ${pctBR(a.normal)}. O lucro por dia foi de ${reais(a.antes.lucro)} para ${reais(a.durante.lucro)}, antes do Ads.`))}\n\n${REGRA_DA_AJUDA}`;
}

// ── da loja ────────────────────────────────────────────────────────────────

const ABERTURA: Record<Tom, string> = { bom: "Sim, costuma funcionar.", meio: "Às vezes: é meio a meio.", ruim: "Não funciona.", pouco: "Ainda não dá para dizer." };
const linhaDaFaixa = (f: Faixa) => `${maiuscula(NOME_DA_FAIXA[f.id])}: ${minuscula(PALAVRA_DO_TOM[tomDaFaixa(f)])}${f.medidas ? `, deu certo em ${f.certo} de ${vezes(f.medidas)}` : ""}.`;

function subir({ e, h, r }: Dados): string {
  if (e.margem != null) {
    const f = h.subir.find((x) => x.id === faixaDe({ margem: e.margem!, venda: 1 }, r));
    return `${f ? `${ABERTURA[tomDaFaixa(f)]} ${falaDaFaixa(f)} ${efeitoDaFaixa(f)}\n\n` : ""}O que a regra manda: ${minuscula(oQueFazerComMargem(e.margem, r))}`;
  }
  const faixas = h.subir.filter((f) => f.id !== "sem_venda" && f.vezes > 0);
  if (!faixas.length) return `Ainda não dá para dizer: o ROAS não subiu nenhuma vez desde ${diaCurto(h.de)}.`;
  return `Depende da margem da venda direta antes de subir:\n\n${itens(faixas.map(linhaDaFaixa))}\n\nA regra continua a mesma: com ${r.margemRuim}% ou menos, sobe o ROAS e espera ${r.espera} dias. Acima disso, não sobe.`;
}

function baixar({ h, r }: Dados): string {
  const p = placarDe(subidas(h, "roas", "baixo")), regra = `A regra: com margem de ${r.margemComFolga}% ou mais e ${r.vendasParaSoltar} vendas ou mais em ${r.dias} dias, baixa ${roasBR(r.descida)} e olha de novo em ${r.esperaBoa} dias. Se a margem cair para ${r.margemRuim}% ou menos, volta.`;
  if (!p.medidas) return `Ainda não dá para dizer: desde ${diaCurto(h.de)} ${p.resto ? "não teve baixa de ROAS com venda bastante para medir" : "o ROAS não foi baixado nenhuma vez"}.\n\n${regra}`;
  return `${ABERTURA[tomDaFaixa(p)]} Baixar o ROAS: ${falaDoPlacar(p)}.\n\n${regra}`;
}

function verba({ h, r }: Dados): string {
  const linha = (nome: string, para: "cima" | "baixo") => { const l = subidas(h, "verba", para); return `${nome}: ${l.length ? `${vezes(l.length)}, ${falaDoPlacar(placarDe(l))}` : "ainda não foi feito"}.`; };
  const { dias, total } = h.verbaNoLimite, pct = total ? Math.round((dias / total) * 100) : 0;
  return `${total && pct < 20 ? "Quase nunca faz diferença." : "Depende de a campanha bater no limite do dia."}\n\n${itens([linha("Aumentar", "cima"), linha("Cortar", "baixo")])}${total ? `\n\nA verba só muda alguma coisa quando a campanha chega perto do limite, e isso aconteceu em ${pct}% dos dias.` : ""} Por isso a regra mexe no ROAS primeiro, e na verba só com ela perto do limite (${Math.round(r.pertoDoLimite * 100)}% ou mais).`;
}

function tempo({ h, r }: Dados): string {
  const t = demoraParaAparecer(h.ritmo), regra = `Depois de mexer no ROAS, espere ${r.espera} dias antes de mexer de novo, ou ${r.esperaBoa} se a margem está acima de ${r.margemBoa}%.`;
  if (!t) return `Ainda não dá para dizer pelo histórico. ${regra}`;
  return `A melhora costuma aparecer do ${t.depois.de}º dia em diante. A margem, antes e depois de subir o ROAS:\n\n${itens([t.comeco, t.depois].map((x) => `Do ${x.de}º ao ${x.ate}º dia: de ${pctBR(x.antes)} para ${pctBR(x.margem)}.`))}\n\nNo começo quase nada muda, então não volte atrás. ${regra}`;
}

function cheio({ h }: Dados): string {
  const c = resumoDosCheios(h);
  if (!c) return `Ainda não tem caso no histórico.\n\n${REGRA_DO_PRECO_CHEIO}`;
  const clique = falaDoCliqueNoCheio(c);
  return `${c.porUnidade > c.porUnidadeAntes ? "Sim, quando o estoque está acabando. Se vender, a margem é alta. Se não vender, o estoque dura até chegar mais." : "Nem sempre."}\n\n${falaDosCheios(c)}${clique ? ` ${clique}` : ""}\n\n${REGRA_DO_PRECO_CHEIO}`;
}

function ajuda({ h }: Dados): string {
  const a = resumoDasAjudas(h);
  return a ? `${ABERTURA[tomDaFaixa({ certo: a.subiu, medidas: a.vezes })]} ${falaDasAjudas(a)}\n\n${REGRA_DA_AJUDA}` : `Ainda não tem caso no histórico. ${REGRA_DA_AJUDA}`;
}

/** As campanhas em que nenhum ROAS que a loja usa leva à margem boa: ali o problema é quanto o produto deixa. */
function preco(d: Dados): string {
  const { h, l, r } = d, ids = l ? l.campanhas.filter((c) => c.status === "ativa").map((c) => c.id) : Object.keys(h.campanhas).filter((id) => h.campanhas[id].recente.gasto > 0);
  const contas = ids.flatMap((id) => { const roas = roasDeAgora(d, id), c = roas ? contaDoRoas(h, id, roas, r) : null; return c ? [{ id, c, precisa: r.margemBoa + 100 / (h.entrega! * roas) }] : []; });
  if (!contas.length) return "Ainda falta venda pelo Ads para fazer essa conta.";
  const presas = contas.filter((x) => !x.c.chega && x.c.margem < r.margemBoa).sort((a, b) => a.c.produto - b.c.produto);
  if (!presas.length) return `Em nenhuma. Em todas as campanhas que dá para medir, o ROAS ainda consegue levar a ${r.margemBoa}%.`;
  const subiu = (id: string) => { const t = h.campanhas[id]?.diagnostico?.tarifa; return t && t.para > t.de ? ` A tarifa do ML foi de ${pctBR(t.de)} para ${pctBR(t.para)} em ${diaCurto(t.desde)}.` : ""; };
  return `Em ${presas.length} de ${contas.length} campanhas, só com ROAS não chega a ${r.margemBoa}%, porque o produto deixa pouco antes do Ads:\n\n${itens(presas.map((x) => `${l?.campanhas.find((c) => c.id === x.id)?.nome ?? h.campanhas[x.id].nome}: deixa ${pctBR(x.c.produto)}, e com o ROAS de hoje precisaria deixar ${pctBR(x.precisa)}.${subiu(x.id)}`))}\n\nNessas, o que resolve é o preço, o custo ou uma promoção em que o Mercado Livre paga parte. Preço e custo são com o Cauã.`;
}

/** De uma campanha: o ROAS resolve, ou é preço e custo? */
function precoNela(d: Dados, id: string): string {
  const { h, r } = d, roas = roasDeAgora(d, id), c = roas ? contaDoRoas(h, id, roas, r) : null;
  if (!c) return SEM_CONTA;
  const t = h.campanhas[id]?.diagnostico?.tarifa, tarifa = t && t.para > t.de ? ` A tarifa do ML foi de ${pctBR(t.de)} para ${pctBR(t.para)} em ${diaCurto(t.desde)}: veja se tem outra promoção em que ele paga parte.` : "";
  if (c.margem >= r.margemBoa) return `Não. Com o ROAS de hoje, ${roasBR(c.roas)}, ela já tende a dar ${pctBR(c.margem)}.`;
  if (c.chega) return `Não: o ROAS ainda resolve. ${falaDaConta(c, r)}`;
  return `Sim. Só com ROAS ela não chega a ${r.margemBoa}%: o produto deixa ${pctBR(c.produto)} antes do Ads, e com o ROAS de hoje precisaria deixar ${pctBR(r.margemBoa + 100 / (h.entrega! * c.roas))}.${tarifa} Preço e custo são com o Cauã.`;
}

const contaDoMes = (m: Mes) => `o Ads gastou ${fmtBRL(m.gasto)} e vendeu ${fmtBRL(m.venda)} pelo clique. Deu ${m.lucro < 0 ? "prejuízo" : "lucro"} de ${fmtBRL(Math.abs(m.lucro))}${m.margem != null ? `, margem de ${pctBR(m.margem)}` : ""}.`;
function mes({ e, h }: Dados): string {
  // Mês que não fechou, ou que começou no meio: dizer quantos dias entram, para ninguém comparar errado.
  const parcial = (m: Mes) => m.dias < diasNoMes(m.mes);
  if (!e.mes) return h.meses.length ? `O Ads mês a mês, só a venda direta:\n\n${itens(h.meses.map((m) => `${maiuscula(nomeDoMes(m.mes))}${parcial(m) ? ` (${m.dias} ${m.dias === 1 ? "dia" : "dias"})` : ""}: ${m.margem == null ? "sem venda" : `${pctBR(m.margem)} de margem`}, ${m.lucro < 0 ? "prejuízo" : "lucro"} de ${fmtBRL(Math.abs(m.lucro))}.`))}` : "Ainda não tenho nenhum mês do Ads guardado.";
  const i = h.meses.findIndex((m) => m.mes === e.mes), m = h.meses[i], antes = h.meses[i - 1];
  if (!m) return `Não tenho o Ads de ${nomeDoMes(e.mes)}: o que eu guardo começa em ${diaCurto(h.de)}.`;
  return `Em ${nomeDoMes(m.mes)}${parcial(m) ? ` (${m.dias} dias)` : ""}, ${contaDoMes(m)}${antes?.margem != null && m.margem != null && antes.dias >= 5 ? ` Em ${nomeDoMes(antes.mes)} a margem tinha sido ${pctBR(antes.margem)}.` : ""}`;
}

function mudancas({ e, h }: Dados): string {
  const p = placarDe(h.mudancas), querem = e.tom ?? null, delas = querem ? h.mudancas.filter((m) => m.veredito === querem) : h.mudancas;
  if (!p.medidas) return "Ainda não tem mudança com 5 dias completos e venda bastante para dizer.";
  if (!querem) return `Das ${h.mudancas.length} mudanças desde ${diaCurto(h.de)}: ${falaDoPlacar(p)}.\n\n${itens(delas.slice(0, MAXIMO_DE_LINHAS).map((m) => linhaDaMudanca(m, true)))}\n\n${NA_ABA}`;
  if (!delas.length) return querem === "certo" ? `Nenhuma, das ${p.medidas} que dão para medir.` : `Nenhuma deu errado, das ${p.medidas} que dão para medir.`;
  return `${delas.length} de ${p.medidas} ${querem === "certo" ? "deram certo" : "não deram certo"}. As mais novas:\n\n${itens(delas.slice(0, MAXIMO_DE_LINHAS).map((m) => linhaDaMudanca(m, true)))}\n\n${NA_ABA}`;
}

/** Mudança que já dá para chamar de melhora ou piora: em reais de lucro por dia e em pontos de margem. */
const MUDOU = { lucro: 0.3, margem: 0.5 }, NA_FRENTE = 4;
/** Quem melhorou e quem piorou: os últimos 5 dias contra os 15 de antes. A margem e o lucro por dia têm que ir para o mesmo lado. */
function quem({ e, h, r }: Dados): { texto: string; alvos: string[] } {
  const piorou = e.tom === "nao", margem = (j: Janela) => (j.margem == null ? "sem venda" : pctBR(j.margem)), pontos = (j: Janela) => j.margem ?? -Infinity;
  const l = Object.entries(h.campanhas).flatMap(([id, c]) => { const d = c.diagnostico; return d ? [{ id, nome: c.nome, d, dif: porDia(d.agora, d.agora.lucro) - porDia(d.antes, d.antes.lucro) }] : []; })
    .filter((x) => { const lado = piorou ? -1 : 1; return x.dif * lado > MUDOU.lucro && (pontos(x.d.agora) - pontos(x.d.antes)) * lado > MUDOU.margem; }).sort((a, b) => (piorou ? a.dif - b.dif : b.dif - a.dif)).slice(0, NA_FRENTE);
  const periodo = `nos últimos ${r.dias} dias, contra os 15 de antes`;
  if (!l.length) return { texto: `Nenhuma campanha ${piorou ? "piorou" : "melhorou"} de verdade ${periodo}.`, alvos: [] };
  return { texto: `Quem mais ${piorou ? "piorou" : "melhorou"} ${periodo}:\n\n${itens(l.map((x) => `${x.nome}: ${x.d.agora.margem == null ? `parou de vender pelo clique (a margem era ${margem(x.d.antes)})` : `margem de ${margem(x.d.antes)} para ${margem(x.d.agora)}`}, ${fmtBRL(Math.abs(x.dif))} a ${piorou ? "menos" : "mais"} por dia.`))}`, alvos: l.map((x) => x.id) };
}

function geral({ h, r }: Dados): string {
  const l = licoesDoHistorico(h, r);
  if (!l.length) return `Ainda tem mudança de menos para eu tirar uma conclusão. Guardo tudo desde ${diaCurto(h.de)}.`;
  return `Olhei as ${h.mudancas.length} mudanças de ROAS e de verba desde ${diaCurto(h.de)}:\n\n${itens(l.map((x) => `${x.titulo}: ${x.curto}`))}\n\nDeu certo é a margem subir sem o lucro por dia cair, comparando ${r.dias} dias antes com ${r.dias} depois. Quando o preço mudou junto, eu não conto.`;
}

// ── a resposta ─────────────────────────────────────────────────────────────

/** "Suba aos poucos" só faz sentido quando a resposta foi um ROAS mais alto. */
const estimativa = (texto: string) => `É uma estimativa pelo que o produto deixa hoje.${texto.includes(TERIA_QUE_SER) ? " Não pule direto para esse número: suba aos poucos, como a ficha manda." : ""}`;
const DA_CAMPANHA: Partial<Record<PerguntaDeHistorico["sobre"], (d: Dados, id: string) => string>> = { melhor: melhorDela, roas_para: roasParaEla, porque: porqueDela, subir: subirNela, mudancas: mudancasDela, cheio: cheioDela, ajuda: ajudaNela, preco: precoNela };
const DA_LOJA: Partial<Record<PerguntaDeHistorico["sobre"], (d: Dados) => string | { texto: string; alvos: string[] }>> = { geral, subir, baixar, verba, tempo, cheio, ajuda, preco, mes, mudancas, quem };
const SEGUINTES: Partial<Record<PerguntaDeHistorico["sobre"], string[]>> = {
  geral: ["Subir o ROAS funciona?", "Onde é preço, e não ROAS?", "Como foi o Ads mês a mês?"], subir: ["Quanto tempo demora para fazer efeito?", "Quais mudanças deram certo?"], baixar: ["Subir o ROAS funciona?"], verba: ["Subir o ROAS funciona?"],
  tempo: ["Subir o ROAS funciona?"], cheio: ["O que deu certo até hoje?"], ajuda: ["Quais promoções valem a pena?", "O que deu certo até hoje?"], preco: ["Quais promoções valem a pena?", "Subir o ROAS funciona?"], mes: ["O que deu certo até hoje?"], mudancas: ["O que deu certo até hoje?", "Subir o ROAS funciona?"], quem: ["O que eu faço agora?"],
};

/** A tabela de quem não disse a campanha: quanto o produto precisa deixar para cada ROAS. */
function roasParaQualquer({ e, h, r }: Dados): string {
  const alvo = e.margem ?? r.margemBoa;
  if (!h.entrega) return "Ainda falta venda pelo Ads para fazer essa conta.";
  return `Depende de quanto o produto deixa antes do Ads. Para sobrar ${pctBR(alvo)}:\n\n${itens([15, 18, 20, 25].map((p) => { const x = roasPara(p, alvo, h.entrega!); return `Produto que deixa ${p}%: ${x == null || x > r.roasMaximo ? "só com ROAS não chega" : `ROAS ${roasBR(umaCasa(x))}`}.`; }))}\n\nDiga a campanha que eu faço a conta dela.`;
}

export function responderHistorico(e: PerguntaDeHistorico, h: ResumoDoHistorico | null, l: LeituraPronta | null, r: RegrasAds = l?.regras ?? REGRAS_ADS): Resposta {
  if (!h) return { texto: SEM_HISTORICO };
  const d: Dados = { e, h, l, r }, dela = DA_CAMPANHA[e.sobre];
  const fichas = (ids: readonly string[]) => (l ? ids.flatMap((id) => l.analise.decisoes.find((x) => x.id === id) ?? []) : []);
  if (!e.alvos.length || !dela) {
    const saida = (DA_LOJA[e.sobre] ?? roasParaQualquer)(d), { texto, alvos } = typeof saida === "string" ? { texto: saida, alvos: e.alvos } : saida, decisoes = fichas(alvos);
    return { texto, ...(decisoes.length ? { decisoes } : {}), ...(SEGUINTES[e.sobre] ? { seguintes: SEGUINTES[e.sobre] } : {}) };
  }
  const nome = (id: string) => l?.campanhas.find((c) => c.id === id)?.nome ?? h.campanhas[id]?.nome ?? id, decisoes = fichas(e.alvos);
  const falas = e.alvos.map((id) => ({ id, texto: dela(d, id) })), uma = falas.length === 1 ? falas[0] : null;
  const texto = uma ? `${decisoes.length ? "" : `${nome(uma.id)}. `}${uma.texto}` : falas.map((f) => `${nome(f.id)}: ${minuscula(f.texto)}`).join("\n\n");
  const outra = uma && (e.sobre === "melhor" ? [`Por que a margem de ${nome(uma.id)} mudou no Ads?`] : e.sobre === "roas_para" ? [`Qual o melhor ROAS de ${nome(uma.id)}?`] : [`Qual o melhor ROAS de ${nome(uma.id)}?`, "O que deu certo até hoje?"]);
  return { texto: e.sobre === "roas_para" ? `${texto}\n\n${estimativa(texto)}` : texto, ...(decisoes.length ? { decisoes } : {}), ...(outra ? { seguintes: outra } : {}) };
}
