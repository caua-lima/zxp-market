/**
 * A resposta do robô sem IA: junta a decisão da campanha (regras-ads.ts) com o que a
 * pessoa perguntou. Começa sempre pelo sim ou não, e a decisão é sempre a da regra.
 *
 * Puro. A tela mostra o texto e as fichas; com a IA ligada, as fichas são as mesmas.
 */
import { fmtBRL } from "../calc";
import { somarDias } from "../periodos";
import type { AcaoPedida, Entendimento, Medida, ValorPedido } from "./entender";
import type { EstoqueNoCanal } from "./montar-ads";
import { passoDaVerbaDe, diaCurto, diasDeEspera, diasEntre, margemVisivel, oQueFazerComMargem, pctBR, roasBR, unidades, verbaBR, type AcaoAds, type AnaliseDeAds, type CampanhaDoRobo, type DecisaoAds, type GrupoDaDecisao, type Mexida, type RegrasAds } from "./regras-ads";

export type Resposta = {
  /** A resposta em si, começando pelo sim ou não. */
  texto: string;
  /** As fichas das campanhas de que ela fala, já decididas. */
  decisoes?: DecisaoAds[];
  /** Mostra a lista dos 5 dias, com estes grupos abertos. */
  lista?: GrupoDaDecisao[];
  seguintes?: string[];
  /** Fora do que ele sabe (ou sem certeza): oferece perguntar ao dono. */
  perguntarAoDono?: boolean;
};

export type LeituraPronta = { campanhas: readonly CampanhaDoRobo[]; analise: AnaliseDeAds; regras: RegrasAds; hoje: string; de: string; ate: string; /** A loja inteira, com ou sem campanha. */ estoques?: readonly EstoqueNoCanal[] };

/** Até onde vai o histórico que o robô lê (lib/robo/ads.ts). */
export const DIAS_DE_HISTORICO = 20;
export const NAO_SEI = "Isso eu ainda não sei responder. Posso perguntar para o Cauã: ele responde e eu aprendo.";

const n = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;
const janelaDe = (l: LeituraPronta) => `nos últimos ${l.regras.dias} dias (${diaCurto(l.de)} a ${diaCurto(l.ate)})`;

/** O lucro da venda direta de uma campanha. Gastou e não vendeu: o prejuízo é o gasto. null = não dá para saber. */
export const lucroDaCampanha = (c: CampanhaDoRobo): number | null => (c.receitaDireta <= 0 ? -c.gasto : c.lucroDireto);

/** "Margem de 4%, o que eu faço?": o que a regra manda no Ads e numa promoção, sem saber de qual produto. */
export function responderFaixa(e: Extract<Entendimento, { assunto: "faixa" }>, metas: { liquida: number; bruta: number }, nosPedidos = false): string {
  const minimo = `O mínimo é ${metas.liquida}%`, conta = "depois da tarifa, do envio, do custo e do imposto", passa = e.lado !== "abaixo" && margemVisivel(e.margem) >= metas.liquida;
  if (e.promocao) {
    // "Mais de 8%" pode ser 9% ou 12%.
    if (e.lado && !passa && (e.lado === "acima" || e.margem > metas.liquida)) return `Só entre se sobrar ${metas.liquida}% ou mais, ${conta}. Se me disser o produto, eu confiro.`;
    return passa ? `Pode entrar. ${minimo}, ${conta}. Se me disser o produto, eu confiro essa conta e o estoque.` : `Não entre. ${minimo}.`;
  }
  const ads = oQueFazerComMargem(e.margem, undefined, e.lado === "acima");
  return `${nosPedidos ? `Aqui nos Pedidos a margem é a bruta, antes do Ads, e a meta dela é ${metas.bruta}%.\n\n` : ""}No Ads: ${ads[0].toLowerCase()}${ads.slice(1)} Me diga a campanha que eu confiro o resto.\n\nNuma promoção: ${passa ? "pode entrar" : "não entre"}. ${minimo}.`;
}

export function totaisDoAds(campanhas: readonly CampanhaDoRobo[]) {
  const t = { gasto: 0, vendas: 0, receita: 0, lucro: 0, semLucro: 0 };
  for (const c of campanhas) {
    const l = lucroDaCampanha(c);
    t.gasto += c.gasto; t.vendas += c.vendasDiretas; t.receita += c.receitaDireta;
    if (l == null) t.semLucro++; else t.lucro += l;
  }
  return { ...t, margem: t.receita > 0 && !t.semLucro ? (t.lucro / t.receita) * 100 : null };
}

/** "5 para mexer agora, 6 para esperar e 9 para não mexer." */
export function resumoDaAnalise(a: AnaliseDeAds): string {
  const g = a.porGrupo, partes = [
    g.mexer.length ? `${g.mexer.length} para mexer agora` : "nenhuma para mexer agora",
    g.esperar.length ? `${g.esperar.length} para esperar` : "", g.deixar.length ? `${g.deixar.length} para não mexer` : "", g.conferir.length ? `${g.conferir.length} para conferir` : "",
  ].filter(Boolean);
  const texto = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : partes[0];
  return `${texto[0].toUpperCase()}${texto.slice(1)}.`;
}

/** Por que não, quando ela pede uma coisa e a regra manda outra. */
function porQueNao(acao: Exclude<AcaoPedida, "mexer">, r: RegrasAds): string {
  const m = r.margemRuim, b = r.margemBoa;
  return {
    subir_roas: `O ROAS só sobe com margem da venda direta de ${m}% ou menos.`,
    baixar_roas: `O ROAS só baixa com margem acima de ${b}% e estoque, ou em produto novo que quase não aparece.`,
    subir_verba: `A verba só aumenta com margem acima de ${b}% e a campanha batendo no limite do dia.`,
    cortar_verba: `A verba só é cortada quando a margem está em ${m}% ou menos e o ROAS já está em ${roasBR(r.roasMaximo)}, o máximo do Mercado Livre. Fora disso, quem resolve é o ROAS.`,
    pausar: `Campanha não se pausa. Com o estoque acabando, o produto fica no preço cheio e o Ads continua ligado. Margem ruim se resolve subindo o ROAS.`,
    ativar: "",
  }[acao];
}

/** O estoque vem antes da margem: dizer "só sobe com 6% ou menos" para quem está com 2% seria o motivo errado. */
const PELO_ESTOQUE = "O estoque acaba antes de dar para ver o resultado.";
const minuscula = (t: string) => `${t[0].toLowerCase()}${t.slice(1)}`;
const FAZER: Record<Exclude<AcaoPedida, "mexer">, string> = { subir_roas: "subir o ROAS", baixar_roas: "baixar o ROAS", subir_verba: "aumentar a verba", cortar_verba: "cortar a verba", pausar: "pausar", ativar: "ativar" };

/** Com um número na pergunta, é ele que diz se é para subir ou baixar. O mesmo de agora não é mudança. */
function acaoComValor(acao: AcaoPedida | null, v: ValorPedido | undefined, c: CampanhaDoRobo): AcaoPedida | null {
  const agora = v?.de === "roas" ? c.roasAlvo : c.verba;
  if (!v || !(agora > 0) || Math.abs(v.n - agora) < 0.05) return acao;
  return v.de === "roas" ? (v.n > agora ? "subir_roas" : "baixar_roas") : v.n > agora ? "subir_verba" : "cortar_verba";
}

/** O sim ou não para uma campanha. */
export function veredito(pedida: AcaoPedida | null, c: CampanhaDoRobo, d: DecisaoAds, r: RegrasAds, valor?: ValorPedido): string {
  const acao = acaoComValor(pedida, valor, c);
  if (acao === "ativar") return c.status === "pausada" ? "Só depois de falar com o Cauã." : "A campanha já está ativa.";
  if (d.acao === "falar") return "Fale com o Cauã antes.";
  if (acao == null || acao === "mexer") {
    return d.grupo === "mexer" ? (acao ? `Sim. ${d.titulo}.` : `${d.titulo}.`) : d.grupo === "esperar" ? `Ainda não. ${d.titulo}.` : d.grupo === "deixar" ? `${d.titulo}.` : `Confira antes: ${d.titulo[0].toLowerCase()}${d.titulo.slice(1)}.`;
  }
  if (acao === d.acao) {
    const numero = (v: number) => (valor?.de === "verba" ? verbaBR(v) : roasBR(v));
    // "Pode" para 25 quando a regra manda 19,9 seria um sim errado.
    return valor && d.para != null && Math.abs(valor.n - d.para) >= 0.05 ? `Pode, mas para ${numero(d.para)}, e não ${numero(valor.n)}. ${d.titulo}.` : `Pode. ${d.titulo}.`;
  }
  if (d.grupo === "esperar") return `Ainda não. ${d.titulo}.`;
  const nao = { subir_roas: "Não suba o ROAS.", baixar_roas: "Não baixe o ROAS.", subir_verba: "Não aumente a verba.", cortar_verba: "Não corte a verba.", pausar: "Não pause." }[acao];
  return `${nao} ${d.porEstoque && acao !== "pausar" ? PELO_ESTOQUE : porQueNao(acao, r)}${d.grupo === "mexer" ? ` O certo agora é outra coisa: ${minuscula(d.titulo)}.` : ""}`;
}

/** "Quanto gastou?", "como está?": os números dos 5 dias, antes da decisão. */
export function numerosDaCampanha(c: CampanhaDoRobo): string {
  const l = lucroDaCampanha(c), semGasto = c.gasto <= 0 && c.receitaDireta <= 0;
  const deu = semGasto ? "Não gastou nem vendeu." : `Gastou ${fmtBRL(c.gasto)} e ${c.vendasDiretas > 0 ? `vendeu ${unidades(c.vendasDiretas)} pelo clique` : "não vendeu nada pelo clique"}${c.receitaDireta > 0 ? `, somando ${fmtBRL(c.receitaDireta)}` : ""}. ${l == null ? "O lucro não fecha porque falta o custo do produto." : `Deu ${l < 0 ? "prejuízo" : "lucro"} de ${fmtBRL(Math.abs(l))}${c.margemDireta != null ? `, margem de ${pctBR(c.margemDireta)}` : ""}.`}`;
  return `${deu}${c.roasAlvo > 0 ? ` O ROAS objetivo é ${roasBR(c.roasAlvo)}` : ""}${c.verba > 0 ? `${c.roasAlvo > 0 ? " e a" : " A"} verba é ${verbaBR(c.verba)} por dia` : ""}${c.roasAlvo > 0 || c.verba > 0 ? "." : ""}`;
}

/** O motivo em uma frase. Os números que levaram a ele estão na ficha, embaixo. */
const MOTIVO: Record<AcaoAds, string> = {
  subir_roas: "Porque a venda do clique deixa pouco ou dá prejuízo. Com o ROAS mais alto, a campanha gasta menos.",
  baixar_roas: "Porque dá para ela aparecer mais. O ROAS mais baixo faz isso.",
  subir_verba: "Porque a margem está boa e é a verba do dia que está segurando a campanha.",
  cortar_verba: "Porque o ROAS já está no máximo do Mercado Livre. Quem segura o gasto agora é a verba.",
  tirar_promocao: "Porque o estoque acaba antes de chegar mais. Vender barato agora só antecipa a falta.",
  esperar: "Porque os números ainda não servem para decidir.",
  deixar: "Porque nenhuma regra manda mexer nela agora.",
  conferir: "Porque falta conferir uma coisa antes.",
  falar: "Porque isso a regra não resolve sozinha.",
};
/** "Por quê?": o motivo do que a regra mandou, ou de não poder o que ela queria. */
function porqueDaRegra(acao: AcaoPedida | null, d: DecisaoAds, r: RegrasAds): string {
  if (d.titulo.startsWith("Espere o estoque")) return "Porque o estoque acabou, e sem estoque ela nem aparece.";
  if (d.porEstoque && d.acao !== "tirar_promocao" && acao !== "pausar") return `Porque ${minuscula(PELO_ESTOQUE)}`;
  if (!acao || acao === "mexer" || acao === "ativar" || acao === d.acao || d.grupo === "esperar" || d.acao === "falar") return MOTIVO[d.acao];
  return `${d.porEstoque && acao !== "pausar" ? PELO_ESTOQUE : porQueNao(acao, r)}${d.grupo === "mexer" ? ` Agora ela pede outra coisa: ${minuscula(d.titulo)}.` : ""}`;
}

type Mudanca = { c: CampanhaDoRobo; oQue: "ROAS" | "verba"; m: Mexida };
/** As últimas mudanças de cada campanha, da mais nova para a mais velha. */
const mudancasDe = (campanhas: readonly CampanhaDoRobo[]): Mudanca[] =>
  campanhas.flatMap((c) => [{ c, oQue: "ROAS" as const, m: c.mudouRoas }, { c, oQue: "verba" as const, m: c.mudouVerba }].flatMap((x) => (x.m ? [{ ...x, m: x.m }] : []))).sort((a, b) => b.m.dia.localeCompare(a.m.dia));
const falaDaMudanca = ({ oQue, m }: Mudanca) => { const v = oQue === "ROAS" ? roasBR : verbaBR; return `${oQue}${m.de != null && m.para != null ? ` de ${v(m.de)} para ${v(m.para)}` : ""} em ${diaCurto(m.dia)}`; };
const SEM_AUTOR = "O Mercado Livre não conta quem mexeu.";

/** "Já mexi": o que apareceu no Mercado Livre, até quando esperar, e o que não bate com a regra. */
function depoisDeMexer(e: Extract<Entendimento, { assunto: "campanha" }>, fichas: readonly { c: CampanhaDoRobo; d: DecisaoAds }[], l: LeituraPronta): Resposta {
  const decisoes = fichas.map((f) => f.d), r = l.regras;
  // A última mudança dentro da espera: "subi ontem" também conta.
  const v = mudancasDe(fichas.map((f) => f.c)).find((x) => diasEntre(x.m.dia, l.hoje) < diasDeEspera(x.c, r)), dela = v && fichas.find((f) => f.c === v.c)!.d;
  const vi = v ? `Vi a mudança de ${v.m.dia === l.hoje ? "hoje" : diaCurto(v.m.dia)} em ${v.c.nome}${v.m.de != null && v.m.para != null ? `: de ${(v.oQue === "ROAS" ? roasBR : verbaBR)(v.m.de)} para ${(v.oQue === "ROAS" ? roasBR : verbaBR)(v.m.para)}` : ""}.` : "Ainda não vi a mudança no Mercado Livre. Toque em Atualizar daqui a pouco.";
  if (fichas.every((f) => f.c.status === "pausada")) return { texto: `${fichas.length === 1 ? "Vi que ela está pausada" : "Vi que elas estão pausadas"}. Quando o estoque voltar, fale com o Cauã antes de ativar.`, decisoes };
  if (e.engano) return { texto: `${vi} Mudança errada não tem regra: fale com o Cauã agora, antes de mexer de novo.`, decisoes, perguntarAoDono: true };

  // Nenhuma regra muda tanto de uma vez. Se mudou, o número saiu de outro lugar.
  // Cortar para baixo do que ela gasta pode ser um passo grande, e é a regra: só a subida de verba tem teto.
  const maior = v?.oQue === "verba" ? ((v.m.para ?? 0) < (v.m.de ?? 0) ? Infinity : passoDaVerbaDe(v.m.de ?? 0, r)) : v && v.m.de != null && v.m.para != null && v.m.para < v.m.de ? r.descida : r.subidaForte.prejuizo;
  if (v?.m.de != null && v.m.para != null && Math.abs(v.m.para - v.m.de) > maior + 0.05) {
    const passo = v.oQue === "verba" ? verbaBR(maior) : roasBR(maior);
    return { texto: `${vi} É mais do que a regra manda: ${v.oQue === "verba" ? "a verba" : "o ROAS"} ${v.m.para < v.m.de ? "desce" : "sobe"} no máximo ${passo} de uma vez. Fale com o Cauã antes de mexer de novo.`, decisoes, perguntarAoDono: true };
  }
  const uma = fichas.length === 1 ? fichas[0] : null;
  if (!v && e.valor && uma?.d.para != null && (e.valor.de === "verba") === /verba$/.test(uma.d.acao) && Math.abs(e.valor.n - uma.d.para) >= 0.05) {
    const numero = e.valor.de === "verba" ? verbaBR : roasBR;
    return { texto: `${vi} Mas confira o número: a regra manda ${numero(uma.d.para)}, e não ${numero(e.valor.n)}.`, decisoes };
  }
  // A exceção (gasto perto do limite, estoque acabando) vale mesmo dentro da espera.
  if (dela?.grupo === "mexer") return { texto: `${vi} Mesmo assim, tem uma coisa para fazer agora: ${minuscula(dela.titulo)}.`, decisoes };
  const dias = Math.max(...(v ? [v.c] : fichas.map((f) => f.c)).map((c) => diasDeEspera(c, r)));
  return { texto: `${vi} Depois de mexer, espere ${dias} dias e olhe de novo em ${diaCurto(somarDias(v?.m.dia ?? l.hoje, dias))}.`, decisoes };
}

export function responderCampanha(e: Extract<Entendimento, { assunto: "campanha" }>, l: LeituraPronta): Resposta {
  if (!e.alvos.length) return { texto: "Não achei campanha com esse produto. Colocar um produto no Ads é com o Cauã.", perguntarAoDono: true };
  const fichas = e.alvos.map((id) => ({ c: l.campanhas.find((c) => c.id === id), d: l.analise.decisoes.find((d) => d.id === id) })).filter((x): x is { c: CampanhaDoRobo; d: DecisaoAds } => Boolean(x.c && x.d));
  if (!fichas.length) return { texto: NAO_SEI, perguntarAoDono: true };
  const decisoes = fichas.map((f) => f.d);

  // Sobrou palavra que ele não conhece: um "sim" aqui pode ser sim para outra coisa.
  if (!e.certeza) return { texto: `Não entendi a pergunta toda, então não vou dizer sim nem não. O que a regra diz ${fichas.length === 1 ? "dessa campanha" : "dessas campanhas"} agora:`, decisoes, perguntarAoDono: true };

  if (e.jaFez) return depoisDeMexer(e, fichas, l);
  const mudou = (c: CampanhaDoRobo) => { const m = mudancasDe([c]); return m.length ? `Mudou ${m.map(falaDaMudanca).join(" e ")}.` : `Não vi mudança nos últimos ${DIAS_DE_HISTORICO} dias.`; };
  const linhas = fichas.map(({ c, d }) => ({ nome: c.nome, texto: e.mudou ? mudou(c) : e.porque ? porqueDaRegra(e.acao, d, l.regras) : e.numeros ? numerosDaCampanha(c) : veredito(e.acao, c, d, l.regras, e.valor) }));
  // Uma campanha só: a ficha embaixo já traz o nome dela.
  const texto = linhas.length === 1 ? linhas[0].texto : linhas.map((x) => `${x.nome}: ${minuscula(x.texto)}`).join("\n");
  return { texto: e.numeros ? `${janelaDe(l)[0].toUpperCase()}${janelaDe(l).slice(1)}:\n${texto}${e.dia ? `\n\n${soEsteDia(e.dia, l)}` : ""}` : e.mudou === "quem" ? `${SEM_AUTOR} ${texto}` : texto, decisoes };
}

const soEsteDia = (dia: string, l: LeituraPronta) => `Eu olho sempre os ${l.regras.dias} dias juntos. Para ver só ${dia === l.hoje ? "hoje" : diaCurto(dia)}, escolha o dia no alto da aba Ads.`;

/** O número de cada campanha no ranking, e como dizer quem está na frente. */
const MEDIDA: Record<Medida, { de: (c: CampanhaDoRobo) => number | null; fala: (v: number) => string; mais: string; menos: string }> = {
  gasto: { de: (c) => c.gasto, fala: fmtBRL, mais: "Quem mais gastou", menos: "Quem menos gastou" },
  venda: { de: (c) => c.receitaDireta, fala: fmtBRL, mais: "Quem mais vendeu pelo clique", menos: "Quem menos vendeu pelo clique" },
  lucro: { de: lucroDaCampanha, fala: (v) => `${v < 0 ? "−" : ""}${fmtBRL(Math.abs(v))}`, mais: "Quem mais deu lucro na venda direta", menos: "Quem deu o pior resultado na venda direta" },
  margem: { de: (c) => c.margemDireta, fala: pctBR, mais: "As maiores margens da venda direta", menos: "As menores margens da venda direta" },
  roas: { de: (c) => c.roasAlvo || null, fala: roasBR, mais: "Os ROAS objetivos mais altos", menos: "Os ROAS objetivos mais baixos" },
  verba: { de: (c) => c.verba || null, fala: (v) => `${verbaBR(v)} por dia`, mais: "As maiores verbas", menos: "As menores verbas" },
  cliques: { de: (c) => c.cliques, fala: (v) => (v === 1 ? "1 clique" : `${v} cliques`), mais: "Quem teve mais cliques", menos: "Quem teve menos cliques" },
};
const NO_RANKING = 5;

export function responderLista(e: Extract<Entendimento, { assunto: "lista" }>, l: LeituraPronta): Resposta {
  const g = l.analise.porGrupo, quando = janelaDe(l);
  const outroDia = e.periodo ? ` Eu olho sempre os últimos ${l.regras.dias} dias. Para outro período, escolha as datas no alto da aba Ads.` : e.dia ? ` ${soEsteDia(e.dia, l)}` : "";
  const da = (ids: readonly CampanhaDoRobo[]) => ids.map((c) => l.analise.decisoes.find((d) => d.id === c.id)!).filter(Boolean);

  if (e.acao) {
    const antes = e.todas ? "Não faça igual em todas: cada campanha é decidida pela margem dela. " : "";
    if (e.acao === "ativar") return { texto: `${antes}Ativar campanha pausada é só depois de falar com o Cauã.`, decisoes: da(l.campanhas.filter((c) => c.status === "pausada")) };
    const delas = l.analise.decisoes.filter((d) => d.acao === e.acao);
    return delas.length ? { texto: `${antes}${n(delas.length, "campanha", "campanhas")} para ${FAZER[e.acao]} agora.`, decisoes: delas } : { texto: `${antes}Nenhuma campanha para ${FAZER[e.acao]} agora. ${porQueNao(e.acao, l.regras)}` };
  }

  if (e.recorte === "total") {
    const t = totaisDoAds(l.campanhas);
    return {
      texto: `${quando[0].toUpperCase()}${quando.slice(1)}, o Ads gastou ${fmtBRL(t.gasto)} e ${t.vendas > 0 ? `vendeu ${unidades(t.vendas)} pelo clique, somando ${fmtBRL(t.receita)}` : "não vendeu nada pelo clique"}. ${t.semLucro ? "O lucro não fecha porque falta o custo de algum produto." : `Deu ${t.lucro < 0 ? "prejuízo" : "lucro"} de ${fmtBRL(Math.abs(t.lucro))}${t.margem != null ? `, margem de ${pctBR(t.margem)}` : ""}.`}${outroDia}`,
      seguintes: ["O que eu faço agora?", "Quais estão dando prejuízo?"],
    };
  }
  if (e.semVenda) {
    const paradas = l.campanhas.filter((c) => c.gasto > 0 && c.receitaDireta <= 0).sort((a, b) => b.gasto - a.gasto);
    return paradas.length
      ? { texto: `${n(paradas.length, "campanha gastou e não vendeu", "campanhas gastaram e não venderam")} pelo clique ${quando}, somando ${fmtBRL(paradas.reduce((s, c) => s + c.gasto, 0))} de gasto. A que mais gastou vem primeiro.${outroDia}`, decisoes: da(paradas) }
      : { texto: `Toda campanha que gastou vendeu pelo menos uma vez pelo clique ${quando}.${outroDia}`, seguintes: ["Quais estão dando prejuízo?", "O que eu faço agora?"] };
  }
  if (e.recorte === "prejuizo") {
    const ruins = l.campanhas.map((c) => ({ c, v: lucroDaCampanha(c) })).filter((x): x is { c: CampanhaDoRobo; v: number } => x.v != null && x.v < -0.005 && x.c.gasto > 0).sort((a, b) => a.v - b.v);
    if (!ruins.length) return { texto: `Nenhuma campanha deu prejuízo na venda direta ${quando}.${outroDia}`, seguintes: ["O que eu faço agora?"] };
    return {
      texto: `${n(ruins.length, "campanha deu", "campanhas deram")} prejuízo na venda direta ${quando}, somando ${fmtBRL(Math.abs(ruins.reduce((s, x) => s + x.v, 0)))}. A maior perda vem primeiro.${outroDia}`,
      decisoes: da(ruins.map((x) => x.c)),
    };
  }
  if (e.recorte === "lucro") {
    const boas = l.campanhas.map((c) => ({ c, v: lucroDaCampanha(c) })).filter((x): x is { c: CampanhaDoRobo; v: number } => x.v != null && x.v > 0.005).sort((a, b) => b.v - a.v);
    return boas.length
      ? { texto: `${n(boas.length, "campanha deu", "campanhas deram")} lucro na venda direta ${quando}, somando ${fmtBRL(boas.reduce((s, x) => s + x.v, 0))}. O maior lucro vem primeiro.${outroDia}`, decisoes: da(boas.map((x) => x.c)) }
      : { texto: `Nenhuma campanha deu lucro na venda direta ${quando}.${outroDia}`, seguintes: ["O que eu faço agora?"] };
  }
  if (e.recorte === "ranking") {
    const m = MEDIDA[e.por ?? "gasto"], vivas = l.campanhas.filter((c) => c.status !== "pausada" || c.gasto > 0);
    const ordem = vivas.map((c) => ({ c, v: m.de(c) })).filter((x): x is { c: CampanhaDoRobo; v: number } => x.v != null).sort((a, b) => (e.menor ? a.v - b.v : b.v - a.v)).slice(0, NO_RANKING);
    if (!ordem.length) return { texto: `Não tenho esse número das campanhas ${quando}.${outroDia}` };
    const dosDias = e.por === "roas" || e.por === "verba" ? ", agora" : `, ${quando}`;
    return { texto: `${e.menor ? m.menos : m.mais}${dosDias}:\n\n${ordem.map((x, i) => `${i + 1}. ${x.c.nome}: ${m.fala(x.v)}`).join("\n")}${outroDia ? `\n\n${outroDia.trim()}` : ""}`, seguintes: [`O que eu faço com ${ordem[0].c.nome}?`, "O que eu faço agora?"] };
  }
  if (e.recorte === "situacao") {
    const pausadas = l.campanhas.filter((c) => c.status === "pausada"), ativas = l.campanhas.filter((c) => c.status === "ativa").length;
    return { texto: `${n(ativas, "campanha ativa", "campanhas ativas")} e ${pausadas.length ? n(pausadas.length, "pausada", "pausadas") : "nenhuma pausada"}.${pausadas.length ? " Ativar campanha pausada é só depois de falar com o Cauã." : ""}`, decisoes: da(pausadas) };
  }
  if (e.recorte === "mudancas") {
    const de = e.dia ?? l.de, vale = (m: Mexida) => (e.dia && !e.desde ? m.dia === e.dia : m.dia >= de), todas = mudancasDe(l.campanhas).filter((x) => vale(x.m));
    const periodo = !e.dia ? quando : e.desde ? `desde ${diaCurto(e.dia)}` : e.dia === l.hoje ? "hoje" : `em ${diaCurto(e.dia)}`;
    return todas.length
      ? { texto: `${n(todas.length, "mudança", "mudanças")} ${periodo}:\n\n${todas.map((x) => `• ${x.c.nome}: ${falaDaMudanca(x)}`).join("\n")}${e.quem ? `\n\n${SEM_AUTOR}` : ""}`, seguintes: ["Quais eu espero?", "O que eu faço agora?"] }
      : { texto: `Não vi nenhuma mudança de ROAS nem de verba ${periodo}.`, seguintes: ["O que eu faço agora?"] };
  }
  if (e.amanha) {
    const amanha = somarDias(l.hoje, 1), liberam = g.esperar.filter((d) => d.olharDeNovo != null && d.olharDeNovo <= amanha);
    return { texto: `A lista de amanhã sai amanhã: a conta muda todo dia. ${liberam.length ? `${n(liberam.length, "campanha termina", "campanhas terminam")} a espera até lá.` : "Nenhuma campanha termina a espera até lá."}${g.mexer.length ? ` Para hoje ainda ${g.mexer.length === 1 ? "tem 1" : `tem ${g.mexer.length}`}.` : ""}`, decisoes: liberam, seguintes: ["O que eu faço agora?"] };
  }
  if (e.recorte === "boas") {
    const boas = l.campanhas.filter((c) => c.margemDireta != null && margemVisivel(c.margemDireta) > l.regras.margemBoa).sort((a, b) => b.margemDireta! - a.margemDireta!);
    return boas.length
      ? { texto: `${n(boas.length, "campanha está", "campanhas estão")} com margem acima de ${l.regras.margemBoa}% na venda direta ${quando}.${outroDia}`, decisoes: da(boas) }
      : { texto: `Nenhuma campanha passou de ${l.regras.margemBoa}% de margem na venda direta ${quando}.${outroDia}` };
  }
  if (e.recorte === "tudo") return { texto: `${quando[0].toUpperCase()}${quando.slice(1)}: ${resumoDaAnalise(l.analise)[0].toLowerCase()}${resumoDaAnalise(l.analise).slice(1)}${outroDia}`, lista: ["mexer"] };

  const grupo = g[e.recorte];
  if (grupo.length) {
    const texto = {
      mexer: `${n(grupo.length, "campanha para mexer agora", "campanhas para mexer agora")}, da mais urgente para a menos.`, esperar: `${n(grupo.length, "campanha", "campanhas")} para esperar. A data de cada uma está na ficha.`,
      deixar: `${n(grupo.length, "campanha", "campanhas")} para não mexer.`, conferir: `${n(grupo.length, "campanha", "campanhas")} para conferir antes de mexer.`,
    }[e.recorte];
    return { texto: `${texto}${outroDia}`, decisoes: grupo };
  }
  if (e.recorte === "mexer") {
    const proxima = g.esperar.map((d) => d.olharDeNovo).filter((d): d is string => Boolean(d) && d! > l.hoje).sort()[0];
    return { texto: `Nada para mexer agora.${proxima ? ` A próxima campanha libera em ${diaCurto(proxima)}.` : ""}${outroDia}`, lista: [] };
  }
  return { texto: `Nenhuma campanha ${e.recorte === "esperar" ? "para esperar" : e.recorte === "deixar" ? "para deixar como está" : "para conferir"} agora.${outroDia}` };
}
