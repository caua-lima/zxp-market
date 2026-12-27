/**
 * A resposta do robô sem IA: junta a decisão da campanha (regras-ads.ts) com o que a
 * pessoa perguntou. Começa sempre pelo sim ou não, e a decisão é sempre a da regra.
 *
 * Puro. A tela mostra o texto e as fichas; com a IA ligada, as fichas são as mesmas.
 */
import { fmtBRL } from "../calc";
import { somarDias } from "../periodos";
import type { AcaoPedida, Entendimento, ValorPedido } from "./entender";
import { diaCurto, diasEntre, margemVisivel, pctBR, roasBR, unidades, verbaBR, type AnaliseDeAds, type CampanhaDoRobo, type DecisaoAds, type GrupoDaDecisao, type RegrasAds } from "./regras-ads";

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

export type LeituraPronta = { campanhas: readonly CampanhaDoRobo[]; analise: AnaliseDeAds; regras: RegrasAds; hoje: string; de: string; ate: string };

export const NAO_SEI = "Isso eu ainda não sei responder. Posso perguntar para o Cauã: ele responde e eu aprendo.";

const n = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;
const janelaDe = (l: LeituraPronta) => `nos últimos ${l.regras.dias} dias (${diaCurto(l.de)} a ${diaCurto(l.ate)})`;

/** O lucro da venda direta de uma campanha. Gastou e não vendeu: o prejuízo é o gasto. null = não dá para saber. */
export const lucroDaCampanha = (c: CampanhaDoRobo): number | null => (c.receitaDireta <= 0 ? -c.gasto : c.lucroDireto);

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
    cortar_verba: `A verba só é cortada quando o ROAS foi mudado há menos de ${r.espera} dias, a margem está em ${m}% ou menos e o gasto está perto do limite.`,
    pausar: `Só se pausa por estoque: menos de ${r.estoqueParaPausar} dias de venda e nada chegando antes. Por resultado ruim, nunca.`,
    ativar: "",
  }[acao];
}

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
  if (acao === "ativar") return c.status === "pausada" ? "Só depois de falar com o Cauã." : "Ela já está ativa.";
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
  return `${nao} ${porQueNao(acao, r)}${d.grupo === "mexer" ? ` O certo agora é outra coisa: ${minuscula(d.titulo)}.` : ""}`;
}

/** "Quanto gastou?", "como está?": os números dos 5 dias, antes da decisão. */
export function numerosDaCampanha(c: CampanhaDoRobo): string {
  const l = lucroDaCampanha(c), semGasto = c.gasto <= 0 && c.receitaDireta <= 0;
  const deu = semGasto ? "Não gastou nem vendeu." : `Gastou ${fmtBRL(c.gasto)} e ${c.vendasDiretas > 0 ? `vendeu ${unidades(c.vendasDiretas)} pelo clique` : "não vendeu nada pelo clique"}${c.receitaDireta > 0 ? `, somando ${fmtBRL(c.receitaDireta)}` : ""}. ${l == null ? "O lucro não fecha porque falta o custo do produto." : `Deu ${l < 0 ? "prejuízo" : "lucro"} de ${fmtBRL(Math.abs(l))}${c.margemDireta != null ? `, margem de ${pctBR(c.margemDireta)}` : ""}.`}`;
  return `${deu}${c.roasAlvo > 0 ? ` O ROAS objetivo é ${roasBR(c.roasAlvo)}` : ""}${c.verba > 0 ? `${c.roasAlvo > 0 ? " e a" : " A"} verba é ${verbaBR(c.verba)} por dia` : ""}${c.roasAlvo > 0 || c.verba > 0 ? "." : ""}`;
}

export function responderCampanha(e: Extract<Entendimento, { assunto: "campanha" }>, l: LeituraPronta): Resposta {
  if (!e.alvos.length) return { texto: "Não achei campanha com esse produto. Colocar um produto no Ads é com o Cauã.", perguntarAoDono: true };
  const fichas = e.alvos.map((id) => ({ c: l.campanhas.find((c) => c.id === id), d: l.analise.decisoes.find((d) => d.id === id) })).filter((x): x is { c: CampanhaDoRobo; d: DecisaoAds } => Boolean(x.c && x.d));
  if (!fichas.length) return { texto: NAO_SEI, perguntarAoDono: true };
  const decisoes = fichas.map((f) => f.d);

  // Sobrou palavra que ele não conhece: um "sim" aqui pode ser sim para outra coisa.
  if (!e.certeza) return { texto: `Não entendi a pergunta toda, então não vou dizer sim nem não. O que a regra diz ${fichas.length === 1 ? "dessa campanha" : "dessas campanhas"} agora:`, decisoes, perguntarAoDono: true };

  if (e.jaFez) {
    // A última mudança dentro da espera: "subi ontem" também conta.
    const vistas = fichas.flatMap(({ c, d }) => [{ m: c.mudouRoas, fala: roasBR }, { m: c.mudouVerba, fala: verbaBR }].flatMap(({ m, fala }) => (m && diasEntre(m.dia, l.hoje) < l.regras.espera ? [{ c, d, m, fala }] : []))).sort((a, b) => b.m.dia.localeCompare(a.m.dia)), v = vistas[0];
    const vi = v ? `Vi a mudança de ${v.m.dia === l.hoje ? "hoje" : diaCurto(v.m.dia)} em ${v.c.nome}${v.m.de != null && v.m.para != null ? `: de ${v.fala(v.m.de)} para ${v.fala(v.m.para)}` : ""}.` : "Ainda não vi a mudança no Mercado Livre. Toque em Atualizar daqui a pouco.";
    // A exceção (cortar a verba, estoque acabando) vale mesmo dentro da espera.
    if (v?.d.grupo === "mexer") return { texto: `${vi} Mesmo assim, tem uma coisa para fazer agora: ${minuscula(v.d.titulo)}.`, decisoes };
    return { texto: `${vi} Depois de mexer, espere ${l.regras.espera} dias e olhe de novo em ${diaCurto(somarDias(v?.m.dia ?? l.hoje, l.regras.espera))}.`, decisoes };
  }
  const linhas = fichas.map(({ c, d }) => ({ nome: c.nome, texto: e.numeros ? numerosDaCampanha(c) : veredito(e.acao, c, d, l.regras, e.valor) }));
  // Uma campanha só: a ficha embaixo já traz o nome dela.
  const texto = linhas.length === 1 ? linhas[0].texto : linhas.map((x) => `${x.nome}: ${minuscula(x.texto)}`).join("\n");
  return { texto: e.numeros ? `${janelaDe(l)[0].toUpperCase()}${janelaDe(l).slice(1)}:\n${texto}` : texto, decisoes };
}

export function responderLista(e: Extract<Entendimento, { assunto: "lista" }>, l: LeituraPronta): Resposta {
  const g = l.analise.porGrupo, quando = janelaDe(l);
  const outroDia = e.periodo ? ` Eu olho sempre os últimos ${l.regras.dias} dias. Para outro período, escolha as datas no alto da aba Ads.` : e.dia ? ` Eu olho sempre os ${l.regras.dias} dias juntos. Para ver só ${diaCurto(e.dia)}, escolha o dia no alto da aba Ads.` : "";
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
  if (e.recorte === "prejuizo") {
    const ruins = l.campanhas.map((c) => ({ c, v: lucroDaCampanha(c) })).filter((x): x is { c: CampanhaDoRobo; v: number } => x.v != null && x.v < -0.005 && x.c.gasto > 0).sort((a, b) => a.v - b.v);
    if (!ruins.length) return { texto: `Nenhuma campanha deu prejuízo na venda direta ${quando}.${outroDia}`, seguintes: ["O que eu faço agora?"] };
    return {
      texto: `${n(ruins.length, "campanha deu", "campanhas deram")} prejuízo na venda direta ${quando}, somando ${fmtBRL(Math.abs(ruins.reduce((s, x) => s + x.v, 0)))}. A maior perda vem primeiro.${outroDia}`,
      decisoes: da(ruins.map((x) => x.c)),
    };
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
