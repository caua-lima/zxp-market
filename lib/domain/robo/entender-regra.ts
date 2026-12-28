/**
 * Perguntas que têm regra, mas chegam com as mesmas palavras da lista do dia: "por que 5 dias?",
 * "olho a margem do anúncio ou da campanha?", "o CPC tá alto, o que eu faço?".
 *
 * Fica separado de entender.ts porque o erro aqui é o pior de todos: responder com convicção
 * outra coisa. Um 12% de ACOS lido como margem mandava baixar o ROAS. Só vale sem campanha nem
 * produto na pergunta; com o nome, quem responde é a ficha dela.
 *
 * Puro.
 */
import { RE_ROAS, RE_VERBA } from "./vocabulario";

/** O número com % é de outra coisa: ACOS, conversão, tarifa, a parte que o Mercado Livre paga, quanto falta. */
export const PCT_DE_OUTRA_COISA = /\b(t?acos|ctr|convers\w*|tarifas?|taxas?|comiss\w*|imposto|pag(a|am|ando|ou)|bonific\w*|falta(m|va)?|bruta|liquida|tir(o|ar)|desconto)\b/;

const O_ML_RECOMENDOU = /\b(ml|mercado livre|painel)\b.*\b(recomend\w*|suger\w*|sugest\w*|ped(e|iu)|mand(a|ou))\b|\b(recomendac(ao|oes)|sugest(ao|oes))\b.*\b(ml|mercado livre|painel)\b/;
const OUTROS_NUMEROS = /\b(ctr|cpc|convers(ao|oes)|impress(ao|oes))\b/, COMO_ESTA = /\b(alt[oa]s?|baix[oa]s?|car[oa]s?|ca(iu|indo|i)|sub(iu|indo)|aumentou|diminuiu|pior\w*|melhor\w*|bo(m|a)|rui(m|ns)|normal|mex(o|er)|faco|fazer|mud(ou|o)|ideal|decid\w*|olh\w*|import\w*)\b/;
const NINGUEM_CLICA = /\b(nao|nunca) (tem|teve|recebe|da|deu|ganha) (nenhum )?cliques?\b|\bninguem clica\b|\b(sem|nenhum|zero) cliques?\b/;
/** "Quantos dias eu olho?", "posso usar 7 dias?". Quem espera, ou quer mexer de novo, está na outra regra. */
const POR_QUE_OS_DIAS = /\bpor ?que (\w+ ){0,4}\d+ dias\b|\bquantos dias\b.*\b(olh|us|analis|consider|avali)\w*|\b(olh|us|analis|consider|avali)\w* (\w+ ){0,4}(\d+ dias|(o )?mes( inteiro| todo)?|(a )?semana( inteira| toda)?)\b/, ESPERA = /\b(esper\w*|depois|de novo|efeito|demor\w*)\b/;
const QUAL_MARGEM = /\b(margem|vendas?) (total|geral|do anuncio|do produto|indireta|organica|atribuida)s?\b.*\b(ou|conta|contam|entra|entram|vale|valem|soma|somam)\b|\b(olh|us|conta|consider)\w* (\w+ ){0,3}(margem|vendas?) (total|geral|do anuncio|do produto|indireta|organica)s?\b|\b(indireta|organica)s? (\w+ )?(conta|contam|entra|entram|vale|valem|soma|somam)\b/;
const VOLTAR_A_CAMPANHA = /\bvolt(o|ar|a) (com )?(a |as |o )?(minha )?(campanhas?|ads)\b/, CHEGOU_ESTOQUE = /\bestoque\b.*\bcheg(ou|aram)\b|\bcheg(ou|aram)\b.*\bestoque\b/, E_AGORA_FACO = /\b(faco|fazer|e agora|volt\w*|relig\w*|ativ\w*|campanhas?)\b/;
const HORARIO = /\b(de manha|de tarde|de noite|pela manha|a tarde|a noite|horario|que horas)\b/, OLHAR = /\b(mex\w*|olh\w*|analis\w*|confer\w*)\b/, NO_MESMO_DIA = /\bmesmo dia\b|\b(varias|muitas|duas|tres|mais de uma)( campanhas?)?\b.*\b(de uma vez|juntas|por dia|hoje)\b/;
/** Mexeu e não gostou do que viu: na maioria das vezes ainda não deu tempo. */
const NAO_GOSTOU = /\b(pior\w*|parou|ca(iu|i)|diminuiu|menos|nao vend\w*|gast(ou|ando)|prejuizo|sumiu|volt(o|ar))\b/;
const DESCONTADO = /\b(ads|publicidade|imposto|frete|envio|tarifa|taxa|comissao|custo)\b.*\b(entra|entram|conta|contam|desconta\w*|inclui\w*|dentro)\b.*\bmargem\b|\bmargem\b.*\b(com|sem|inclui|desconta|considera|conta)\b.*\b(ads|publicidade|imposto|frete|envio|tarifa|taxa|custo)\b/;

/** "Como eu mudo o ROAS no Mercado Livre?" quer saber onde clica. "Como eu sei quando subir" quer a regra. */
const ONDE_CLICA = /^(mas |e )?(como|onde|aonde)\b( \w+){0,4} (mud|alter|troc|sub|baix|aument|diminu|edit|mex|cort)\w*\b.*\b(roas|verba|orcamento|campanhas?|mercado livre|ml)\b/, QUER_A_REGRA = /\b(sei|saber|decid\w*|analis\w*|quando|quanto|margem|lucro|vend\w*|precos?)\b/;
/** "Você mexe pra mim?" O robô só diz. */
const MEXE_POR_MIM = /\b(voce|vc|robo)\b( \w+){0,3} (mex|mud|alter|faz|fez|sub|baix|paus|aplic|ajust)\w*\b( \w+){0,4} (pra mim|para mim|por mim|sozinh[oa]|automatic\w*|direto)\b|^(o robo|voce|vc) (pode )?(mex|mud|alter)\w* (no roas|na verba|nas? campanhas?|no mercado livre|no ml|o roas|a verba)$/;
/** ROAS ou verba? Cada uma tem a sua hora. */
const AUMENTA_VERBA = /\b(aument|sub)\w* (\w+ )?(verba|orcamento)\b|\bmais (verba|orcamento)\b/, CORTA_VERBA = /\b(cort|diminu|baix|reduz)\w* (\w+ )?(verba|orcamento)\b|\bmenos (verba|orcamento)\b/;
const FICOU_SEM_OLHAR = /\b(esqueci|faltei|nao (mexi|olhei|abri|fiz|vi|deu tempo))\b.*\b(ontem|hoje|dias?|lista|campanhas?)\b/;
/** "Gastou 50 e vendeu 1, tá bom?" Sem o nome da campanha, só a regra. */
const GASTOU_E_VENDEU = /\bgast\w+\b.*\bvend(eu|i|emos|endo)\b|\bvend(eu|i|emos|endo)\b.*\bgast(ou|ei|amos|ando)\b/;
const SO_O_PASSO = /^(mas |e |entao )?(eu )?(posso |devo )?(subo|subir|sobe|aumento|aumentar|baixo|baixar|baixa|diminuo) (o roas |mais )?(em )?(0 5|meio|um|dois|1|2|3)\b/;
const QUEM_DECIDE = /\b(quem|com quem)\b.*\b(aprova|autoriza|decide|resolve|falo|pergunto)\b/;

/** A regra que responde esta frase, ou `null`. `contou`: ela disse que já mexeu. */
export function regraDaFrase(t: string, p: { contou: boolean; temPct: boolean; porque: boolean }): string | null {
  if (O_ML_RECOMENDOU.test(t)) return "autonomia";
  if (/\bt?acos\b/.test(t)) return "acos-e-tacos";
  if (NINGUEM_CLICA.test(t) && !/\bgast\w*\b/.test(t)) return "nao-aparece";
  if (OUTROS_NUMEROS.test(t) && (p.temPct || COMO_ESTA.test(t))) return "outros-numeros";
  if (/\b(tarifas?|taxas?|comissao)\b/.test(t) && p.temPct) return "tarifa";
  if (/\bbruta\b.*\bliquida\b|\bliquida\b.*\bbruta\b/.test(t) || (p.temPct && /\bmargem (bruta|liquida)\b/.test(t)) || DESCONTADO.test(t)) return "metas-de-margem";
  if (/\btem (mesmo )?certeza\b/.test(t)) return "confiar";
  if (ONDE_CLICA.test(t) && !QUER_A_REGRA.test(t)) return "como-mudar";
  if (MEXE_POR_MIM.test(t)) return "quem-mexe";
  if (QUEM_DECIDE.test(t)) return "autonomia";
  if (FICOU_SEM_OLHAR.test(t)) return "rotina";
  if (/\bou\b/.test(t) && RE_ROAS.test(t) && RE_VERBA.test(t)) return AUMENTA_VERBA.test(t) ? "subir-verba" : CORTA_VERBA.test(t) ? "cortar-verba" : "roas-ideal";
  if (GASTOU_E_VENDEU.test(t) && !/\bnao\b|\bnada\b|\bquant[oa]s?\b|\b(quem|qual|quais)\b/.test(t)) return "roas-ideal";
  if (RE_VERBA.test(t)) return null;
  if (SO_O_PASSO.test(t)) return /\b(baix|diminu)\w*/.test(t) ? "baixar-roas" : "subir-roas";
  // "Quando volto a campanha que pausei?" conta que pausou, mas pergunta da volta.
  if (!RE_ROAS.test(t) && VOLTAR_A_CAMPANHA.test(t)) return "reativar";
  if (p.contou) return RE_ROAS.test(t) && NAO_GOSTOU.test(t) ? "esperar" : null;
  if ((POR_QUE_OS_DIAS.test(t) && !ESPERA.test(t)) || QUAL_MARGEM.test(t)) return "o-que-olhar";
  if (!RE_ROAS.test(t) && CHEGOU_ESTOQUE.test(t) && E_AGORA_FACO.test(t)) return "reativar";
  if ((HORARIO.test(t) && OLHAR.test(t)) || (NO_MESMO_DIA.test(t) && OLHAR.test(t))) return "rotina";
  return null;
}
