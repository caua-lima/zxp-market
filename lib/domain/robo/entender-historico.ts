/**
 * As perguntas sobre o que já foi feito: "subir o ROAS funciona?", "qual foi o melhor ROAS da
 * caneca?", "por que a margem dela caiu?", "como foi o Ads em março?".
 *
 * Fica separado de entender.ts porque o risco aqui é um só: roubar uma pergunta que a regra
 * responde. "Quanto tempo eu espero?" é regra; "quanto tempo demora para fazer efeito?" é
 * histórico. Então só entra com a palavra que pede o passado, e com nenhuma que ele não conheça.
 *
 * Puro. Quem responde é historico-respostas.ts.
 */
import { normalizar } from "../busca-texto";
import { MESES } from "../periodos";
import { RE_DESCE, RE_ROAS, RE_SOBE, RE_VERBA } from "./vocabulario";

export type SobreOHistorico = "geral" | "subir" | "baixar" | "verba" | "tempo" | "cheio" | "ajuda" | "preco" | "melhor" | "roas_para" | "porque" | "quem" | "mes" | "mudancas";
export type PerguntaDeHistorico = {
  assunto: "historico"; sobre: SobreOHistorico;
  /** As campanhas citadas. Vazio = a loja inteira. */
  alvos: string[];
  /** "Subir com 3% funciona?" e "que ROAS dá 10%?". */
  margem?: number;
  /** "Com ROAS 20, quanto ela dá?" */
  roas?: number;
  /** "2026-10". Vazio = mês a mês. */
  mes?: string;
  /** Só as que deram certo, ou só as que não deram. Em `quem`: as que melhoraram ou as que pioraram. */
  tom?: "certo" | "nao";
};

/** Palavras que só valem aqui. No resto do robô elas continuam sendo sinal de que a pergunta tem um porém. */
const DO_HISTORICO = new RegExp(`^(historicos?|padr(ao|oes)|efeitos?|resultados?|adiant\\w*|costum\\w*|resolv\\w*|demor\\w*|leva|levam|estrategias?|evolu\\w*|chei[oa]s?|passad[oa]|mensal|meses|houve|atrapalh\\w*|surt\\w*|ating\\w*|alcanc\\w*|bat(er|e|eu)|ensin(ou|aram)|aprend(eu|emos)|teria|errad[oa]s?|${MESES.map(normalizar).join("|")})$`);
export const palavraDoHistorico = (p: string) => DO_HISTORICO.test(p);
/** Com o nome de um produto, estas palavras pedem a campanha dele, mesmo fora da aba Ads. */
export const pedeACampanha = (p: string) => palavraDoHistorico(p) || /^(problemas?|culpa|culpad[oa])$/.test(p);

const NAO_DEU = /\b(d(eu|eram|a) errado|nao (deu|deram|da|dao|funcion\w*|adiant\w*|resolv\w*|ajud\w*|melhor\w*)|pior(ou|aram)|atrapalh\w*)\b/;
/** Deu certo, funciona, faz efeito. */
const EFEITO = /\b(d(eu|eram|a|ao|ar|aria) (mais |muito |bem |tudo )?(certo|errado|resultado)|funcion\w*|adiant\w*|resolv\w*|(deu|da|traz|trouxe|teve|tem|fez|faz|surt\w*) (bom |algum |mais )?(resultado|efeito)|costum\w*)\b/;
const PASSADO = /\b(deu|deram|funcion(ou|aram|ava)|adiantou|resolveu|fez efeito|teve (efeito|resultado))\b/;
const MUDANCA = /\b(mudancas?|alterac\w*|mexidas?|mud(ei|ou|amos|aram)|mex(i|eu|emos|eram)|alter(ei|ou|amos|aram))\b/;
const O_QUE_DEU = /\b(o que|oque|quais|qual|que)\b(?: \w+){0,3} (d(eu|a|ao|eram) (mais |muito )?(certo|errado|resultado)|funcion\w*|costum\w*)\b/;
const APRENDEU = /\b(historico|padroes|padrao)\b|\bo que (voce |o robo )?aprendeu( ate (agora|hoje))?$|\baprendeu (com |d[oa]s? |n[oa]s? )?([oa]s? |ess[ae]s? |minhas )?(historico|mudancas?|campanhas?|ads)\b/;
/** "O que já fiz no Boldo?", "quantas vezes subi o ROAS dele?" */
const FEITAS = /\bo que (eu |a gente |ja |foi ){0,2}(fiz|fizemos|fizeram|feito|mudei|mudou|mexi|mudamos)\b|\bquantas vezes\b.*\b(subi|subiu|baixei|baixou|mexi|mexeu|mudei|mudou|aumentei|cortei)\b/;
/** Já mexeu e está achando que não resolveu: na maioria das vezes ainda não deu tempo. */
const MEXEU = /\b(subi|subimos|aumentei|baixei|mexi|mudei|cortei)\b/;
const DEMORA = /\b(demor\w*|quanto tempo|quantos dias|em quanto tempo|quando|da (pra|para) ver)\b/, APARECE = /\b(efeito|resultados?|melhora(r|m)?|demor\w*)\b/;
/** Quem espera quer a regra; quem está vendo a campanha sumida também. */
const DA_REGRA = /\b(espero|esperar|mexer de novo|mexo de novo|nao aparec\w*|vender|venda|vende)\b/;
/** "Coloquei 20 no ROAS da caneca, tá certo?" pede para conferir, e não o melhor: só conta com "qual" ou "que" na frente. */
const MELHOR_ROAS = /\b(melhor(es)?|ideal|certo|bom) roas\b|\b(qual|que) (\w+ ){0,2}roas (\w+ ){0,3}(ideal|melhor|certo|bom)\b|\bmelhor(es)? (fase|resultado|momento)\b|\broas (que )?(mais )?(deu|deram|rend\w*|vend\w*|lucr\w*|funcion\w*)\b/;
const CAIU = /\b(ca(iu|indo|i)|baixou|pior\w*|rui(m|ns)|prejuizo|negativ\w*|perdendo|parou|menos|sub(iu|indo)|melhorou|melhorando|nao (esta |ta )?(vend\w*|d(a|ando) lucro))\b|\b(margem|lucro)\b.*\bbaix[oa]\b/;
/** "Aumentei o preço e parou de vender": o que mudou na conta dela diz o porquê. */
const MEXI_NO_PRECO = /\b(aument(ei|amos)|sub(i|imos)|baix(ei|amos)|abaix(ei|amos)|mud(ei|amos)|mex(i|emos))\b.*\bprecos?\b/;
const ACONTECEU = /\bo que (aconteceu|houve) (com|na|no)\b/;
/**
 * Dois assuntos com palavras que o resto do robô não conhece, e que por isso só valem dentro deles:
 * a promoção em que o Mercado Livre paga parte (a tarifa cai), e onde o problema é o preço ou o custo.
 */
const PROMOCAO = /\b(promoc\w*|ofertas?|descontos?)\b/, O_ML_PAGA = /\b(ajud(a|ando|ou)|pag(a|am|ando|ou|o)|banc(a|am|ando|ou)|contribui\w*|bonific\w*|tarifas?|taxas?)\b/, RENDE = /\b(vale a pena|rend\w*|compens\w*|vend\w* mais)\b/;
const DA_AJUDA = /^(ml|propri[oa]|partes?|metade|tarifas?|taxas?|pag\w*|banc\w*|contribui\w*|bonific\w*)$/;
const PRECO_OU_CUSTO = /\b(precos?|custos?)\b/, SO_COM_ROAS = /\b(nao (resolv\w*|adianta\w*|cheg\w*|basta\w*|ajud\w*|da conta)|nao (e |eh |o |so )*roas)\b/, ONDE = /\b(onde|quais|qual|quem|em que)\b/, PROBLEMA = /\b(problemas?|culpa)\b/;
const DO_PRECO = /^(custos?|problemas?|culpa|bast\w*|onde|conta|culpad[oa]s?)$/, SEM_MARGEM = /\bnao tem margem (para|pra)\b/, OU_ROAS = /\b(ou|nao) (e |eh |o |so |no )*roas\b|\broas ou\b/;
const SAIR_DA_PROMOCAO = /\b(tir\w*|sa(ir|io|i)|fora)\b.*\bpromoc\w*\b/, ACABANDO = /\b(estoque|acab\w*|no fim|zerando)\b/;

/** O alvo que ela quer: "para 10%", "dar 10%", "chegar em 10%". "Margem de 4%, qual ROAS eu ponho?" conta como está, não aonde quer chegar. */
const ALVO = /(?:^|\s)(?:para|pra|pro|dar|d[áa]|ter|deixar?|bater?|atingir|alcançar|chegar?(?: (?:em|a|nos?|aos?))?)\s+(?:os |uns |a |nos? |em )?(\d{1,2}(?:[.,]\d{1,2})?)\s*%/i;
const COM_ROAS = /\b(com )?(?:o )?roas (?:em |de |a |objetivo )*(\d{1,3}(?:[.,]\d{1,2})?)(?!\s*(?:para|pra|%))/i;
/** "Esse mês tá melhor que o passado?" */
const MES_CONTRA_MES = /\bmes\b.*\b(melhor|pior)\b.*\b(passado|anterior)\b|\b(melhor|pior) (do )?que (o |no )?mes (passado|anterior)\b/;
/** "A promoção do ML ou o desconto próprio?" */
const DO_ML_OU_PROPRIA = /\b(ml|mercado livre)\b.*\bou\b.*\bpropri[oa]\b|\bpropri[oa]\b.*\bou\b.*\b(ml|mercado livre)\b/;
const EVOLUCAO = /\b(melhor(ou|ando|amos|aram)|pior(ou|ando|amos|aram)|evolu\w*)\b/;
const numero = (s: string | undefined) => (s ? Number(s.replace(",", ".")) : undefined);

/** O mês de que ela fala. `undefined` = nenhum; vazio = mês a mês. */
function mesDe(t: string, hoje: string): string | undefined {
  const ano = Number(hoje.slice(0, 4)), agora = Number(hoje.slice(5, 7)), monta = (a: number, m: number) => `${a}-${String(m).padStart(2, "0")}`;
  const nome = MESES.findIndex((m) => new RegExp(`\\b${normalizar(m)}\\b`).test(t)) + 1;
  if (nome) return monta(nome > agora ? ano - 1 : ano, nome);
  if (/\bmes passado\b/.test(t)) return agora === 1 ? monta(ano - 1, 12) : monta(ano, agora - 1);
  if (/\b(mes a mes|por mes|cada mes|meses|mensal|(melhor|pior) mes)\b/.test(t)) return "";
  return /\bmes\b/.test(t) ? monta(ano, agora) : undefined;
}

export type PistasDoHistorico = {
  t: string; pergunta: string; hoje: string; alvos: string[]; doProduto: string; soltas: readonly string[];
  noAds: boolean; falaDeAds: boolean; diaDito: boolean;
  /** A ação da frase, mesmo depois de um "por que". */
  acao: string | null;
  /** A campanha de que se falava. */
  antes: { alvos: string[]; acao: string | null } | null;
};

export function doHistorico(p: PistasDoHistorico): PerguntaDeHistorico | null {
  const { t, alvos } = p, efeito = EFEITO.test(t), daLoja = !alvos.length, soSobra = (re: RegExp) => p.soltas.every((x) => palavraDoHistorico(x) || re.test(x));
  if (!(daLoja && p.doProduto)) {
    // "Quais promoções valem a pena?" quer as de agora. Aqui é se esse tipo costuma render.
    if (PROMOCAO.test(t) && DO_ML_OU_PROPRIA.test(t) && soSobra(DA_AJUDA)) return { assunto: "historico", sobre: "ajuda", alvos };
    if (PROMOCAO.test(t) && O_ML_PAGA.test(t) && (efeito || RENDE.test(t)) && !/\b(qual|quais)\b/.test(t) && soSobra(DA_AJUDA)) return { assunto: "historico", sobre: "ajuda", alvos };
    const falaDoPreco = PRECO_OU_CUSTO.test(t), daConta = daLoja ? ONDE.test(t) && (SEM_MARGEM.test(t) || (SO_COM_ROAS.test(t) ? RE_ROAS.test(t) || falaDoPreco : falaDoPreco && PROBLEMA.test(t))) : falaDoPreco && !p.acao && (PROBLEMA.test(t) || OU_ROAS.test(t));
    if (daConta && !PROMOCAO.test(t) && soSobra(DO_PRECO)) return { assunto: "historico", sobre: "preco", alvos };
    if (!daLoja && !p.diaDito && PROBLEMA.test(t) && /\b(qual|o que|tem|ha|existe|algum)\b/.test(t) && soSobra(DO_PRECO)) return { assunto: "historico", sobre: "porque", alvos };
  }
  // Produto fora do Ads (ou campanhas ainda não lidas): responder pela loja inteira seria responder outra coisa.
  if ((daLoja && p.doProduto) || p.soltas.some((x) => !palavraDoHistorico(x))) return null;
  const e = (sobre: SobreOHistorico, x: Partial<PerguntaDeHistorico> = {}): PerguntaDeHistorico => ({ assunto: "historico", sobre, alvos, ...x });
  const tom = NAO_DEU.test(t) ? { tom: "nao" as const } : /\b(certo|funcion\w*|melhor\w*|adiant\w*|resolv\w*)\b/.test(t) && !/\b(se|ou nao)\b/.test(t) ? { tom: "certo" as const } : {};

  // As mudanças feitas, uma a uma. Com a campanha, valem as duas: o que deu e o que não deu.
  if (MUDANCA.test(t) && (efeito || NAO_DEU.test(t) || /\bmelhor(ou|aram)\b/.test(t))) return e("mudancas", alvos.length ? {} : tom);
  if (alvos.length && PASSADO.test(t) && efeito && (RE_ROAS.test(t) || RE_VERBA.test(t))) return e("mudancas");
  if (alvos.length && !p.diaDito && (/\bhistorico\b/.test(t) || FEITAS.test(t))) return e("mudancas");
  if (daLoja && (/\bhistorico d[aeo]s? (mudanc|alterac)/.test(t) || (/\bquantas vezes\b/.test(t) && FEITAS.test(t)))) return e("mudancas");

  if (daLoja && ((/\bprecos? chei[oa]s?\b/.test(t)) || (SAIR_DA_PROMOCAO.test(t) && ACABANDO.test(t)))) return e("cheio");
  if (alvos.length && efeito && /\bprecos? chei[oa]s?\b/.test(t)) return e("cheio");

  // Que ROAS dá tanto, quanto dá com tal ROAS, e qual já foi o melhor.
  const alvo = numero(p.pergunta.match(ALVO)?.[1]), com = p.pergunta.match(COM_ROAS), comRoas = numero(com?.[2]);
  if (RE_ROAS.test(t) && !RE_VERBA.test(t)) {
    if (alvo != null && /\b(qual|que|quanto|quantos|precis\w*|teria|tem que)\b/.test(t)) return e("roas_para", { margem: alvo });
    if (comRoas && alvos.length && (com![1] ? /\b(margem|lucro|quanto|fica\w*|daria|seria)\b/ : /\bquanto\b/).test(t)) return e("roas_para", { roas: comRoas });
  }
  if (alvos.length && MELHOR_ROAS.test(t)) return e("melhor");

  // "Fazer efeito" é de quem mexeu no ROAS, em qualquer aba. Da promoção e do preço, o histórico não mede o tempo.
  if (daLoja && !PROMOCAO.test(t) && !PRECO_OU_CUSTO.test(t) && (p.noAds || p.falaDeAds || /\befeito\b/.test(t)) && !DA_REGRA.test(t) && ((DEMORA.test(t) && APARECE.test(t)) || (MEXEU.test(t) && NAO_DEU.test(t)))) return e("tempo");

  // Funciona ou não funciona. "Vale a pena subir a caneca?" pede a decisão, e não o histórico.
  if (efeito || (daLoja && /\bvale a pena\b/.test(t))) {
    const pct = numero(p.pergunta.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/)?.[1]), negativa = /[-−]\s?\d{1,2}(?:[.,]\d{1,2})?\s*%|\bnegativ\w*|\bprejuizo\b/.test(p.pergunta.toLowerCase());
    if (RE_VERBA.test(t)) return e("verba");
    // "Acima de 6%" não é 6%: um ponto para o lado já cai na faixa certa.
    const lado = /\b(acima|mais|maior)\b/.test(t) ? 1 : /\b(abaixo|menos|menor)\b/.test(t) ? -1 : 0;
    if (RE_ROAS.test(t)) return e(RE_DESCE.test(t) && !RE_SOBE.test(t) ? "baixar" : "subir", pct != null ? { margem: (negativa ? -pct : pct) + lado } : {});
    // "Isso funciona?", logo depois de uma campanha: é o que a regra acabou de mandar nela.
    if (daLoja && p.antes?.alvos.length && !O_QUE_DEU.test(t)) return { ...e(p.antes.acao === "baixar_roas" ? "baixar" : /verba/.test(p.antes.acao ?? "") ? "verba" : "subir"), alvos: p.antes.alvos };
  }
  if (alvos.length && (p.noAds || p.falaDeAds) && MEXI_NO_PRECO.test(t) && CAIU.test(t.replace(MEXI_NO_PRECO, " "))) return e("porque");
  // "Por que não vendeu hoje?" também: o que mudou nos últimos dias explica o dia parado.
  if (alvos.length && (!p.diaDito || /\bnao (esta |ta )?vend\w*/.test(t)) && (p.noAds || p.falaDeAds) && !p.acao && (ACONTECEU.test(t) || (/^(mas |e )?por ?que\b|\bmotivo\b/.test(t) && CAIU.test(t)))) return e("porque");

  if (daLoja && !p.acao && (p.noAds || p.falaDeAds) && MES_CONTRA_MES.test(t)) return e("mes", { mes: "" });
  // Quem melhorou e quem piorou, campanha por campanha; sem falar em campanha, é a loja mês a mês.
  if (daLoja && !p.acao && !p.diaDito && (p.noAds || p.falaDeAds) && EVOLUCAO.test(t) && !NAO_DEU.test(t.replace(/\bpior(ou|aram)\b/g, ""))) {
    if (/\b(campanhas?|quem|quais|qual)\b/.test(t)) return e("quem", { tom: /\bpior/.test(t) ? "nao" : "certo" });
    if (p.falaDeAds) return e("mes", { mes: "" });
  }

  const mes = mesDe(t, p.hoje);
  if (mes != null && daLoja && !p.acao && !p.diaDito && (p.falaDeAds || (p.noAds && (!/\bmes\b/.test(t) || /\b(melhor|pior) mes\b/.test(t)))) && (!RE_VERBA.test(t) || /\bgast\w*\b/.test(t))) return e("mes", { mes });

  if (!daLoja || !(O_QUE_DEU.test(t) || APRENDEU.test(t))) return null;
  return NAO_DEU.test(t) ? e("mudancas", { tom: "nao" }) : e("geral");
}
