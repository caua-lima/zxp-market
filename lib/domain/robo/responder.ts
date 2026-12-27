/**
 * A resposta do robô sem IA: junta a decisão da campanha (regras-ads.ts) com o que a
 * pessoa perguntou. Começa sempre pelo sim ou não, e a decisão é sempre a da regra.
 *
 * Puro. A tela mostra o texto e as fichas; com a IA ligada, as fichas são as mesmas.
 */
import { fmtBRL } from "../calc";
import { somarDias } from "../periodos";
import type { AcaoPedida, Entendimento } from "./entender";
import { diaCurto, margemVisivel, pctBR, roasBR, type AnaliseDeAds, type CampanhaDoRobo, type DecisaoAds, type GrupoDaDecisao, type RegrasAds } from "./regras-ads";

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

/** O sim ou não para uma campanha. */
export function veredito(acao: AcaoPedida | null, c: CampanhaDoRobo, d: DecisaoAds, r: RegrasAds): string {
  if (acao === "ativar") return c.status === "pausada" ? "Só depois de falar com o Cauã." : "Ela já está ativa.";
  if (d.acao === "falar") return "Fale com o Cauã antes.";
  if (acao == null || acao === "mexer") {
    return d.grupo === "mexer" ? (acao ? `Sim. ${d.titulo}.` : `${d.titulo}.`) : d.grupo === "esperar" ? `Ainda não. ${d.titulo}.` : d.grupo === "deixar" ? `${d.titulo}.` : `Confira antes: ${d.titulo[0].toLowerCase()}${d.titulo.slice(1)}.`;
  }
  if (acao === d.acao) return `Pode. ${d.titulo}.`;
  if (d.grupo === "esperar") return `Ainda não. ${d.titulo}.`;
  const nao = { subir_roas: "Não suba o ROAS.", baixar_roas: "Não baixe o ROAS.", subir_verba: "Não aumente a verba.", cortar_verba: "Não corte a verba.", pausar: "Não pause." }[acao];
  return `${nao} ${porQueNao(acao, r)}${d.grupo === "mexer" ? ` O certo agora é outra coisa: ${d.titulo[0].toLowerCase()}${d.titulo.slice(1)}.` : ""}`;
}

export function responderCampanha(e: Extract<Entendimento, { assunto: "campanha" }>, l: LeituraPronta): Resposta {
  const fichas = e.alvos.map((id) => ({ c: l.campanhas.find((c) => c.id === id), d: l.analise.decisoes.find((d) => d.id === id) })).filter((x): x is { c: CampanhaDoRobo; d: DecisaoAds } => Boolean(x.c && x.d));
  if (!fichas.length) return { texto: NAO_SEI, perguntarAoDono: true };
  const decisoes = fichas.map((f) => f.d);

  if (e.jaFez) {
    const visto = fichas.find(({ c }) => c.mudouRoas?.dia === l.hoje || c.mudouVerba?.dia === l.hoje);
    const m = visto && (visto.c.mudouRoas?.dia === l.hoje ? visto.c.mudouRoas : visto.c.mudouVerba);
    return {
      texto: `${visto ? `Vi a mudança de hoje em ${visto.c.nome}${m?.de != null && m.para != null ? `: de ${roasBR(m.de)} para ${roasBR(m.para)}` : ""}.` : "Ainda não vi a mudança no Mercado Livre. Toque em Atualizar daqui a pouco."} Depois de mexer, espere ${l.regras.espera} dias e olhe de novo em ${diaCurto(somarDias(l.hoje, l.regras.espera))}.`,
      decisoes,
    };
  }
  const linhas = fichas.map(({ c, d }) => ({ nome: c.nome, texto: veredito(e.acao, c, d, l.regras) }));
  // Uma campanha só: a ficha embaixo já traz o nome dela.
  const texto = linhas.length === 1 ? linhas[0].texto : linhas.map((x) => `${x.nome}: ${x.texto[0].toLowerCase()}${x.texto.slice(1)}`).join("\n");
  return { texto, decisoes, ...(e.certeza ? {} : { perguntarAoDono: true }) };
}

export function responderLista(e: Extract<Entendimento, { assunto: "lista" }>, l: LeituraPronta): Resposta {
  const g = l.analise.porGrupo, quando = janelaDe(l);
  const outroDia = e.dia ? ` Eu olho sempre os ${l.regras.dias} dias juntos. Para ver só ${diaCurto(e.dia)}, escolha o dia no alto da aba Ads.` : "";
  const da = (ids: readonly CampanhaDoRobo[]) => ids.map((c) => l.analise.decisoes.find((d) => d.id === c.id)!).filter(Boolean);

  if (e.recorte === "total") {
    const t = totaisDoAds(l.campanhas);
    return {
      texto: `${quando[0].toUpperCase()}${quando.slice(1)}, o Ads gastou ${fmtBRL(t.gasto)} e trouxe ${n(t.vendas, "venda direta", "vendas diretas")}, somando ${fmtBRL(t.receita)}. ${t.semLucro ? "O lucro não fecha porque falta o custo de algum produto." : `Deu ${t.lucro < 0 ? "prejuízo" : "lucro"} de ${fmtBRL(Math.abs(t.lucro))}${t.margem != null ? `, margem de ${pctBR(t.margem)}` : ""}.`}${outroDia}`,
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
