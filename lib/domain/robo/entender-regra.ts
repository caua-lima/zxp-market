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

/** A regra que responde esta frase, ou `null`. `contou`: ela disse que já mexeu. */
export function regraDaFrase(t: string, p: { contou: boolean; temPct: boolean; porque: boolean }): string | null {
  if (O_ML_RECOMENDOU.test(t)) return "autonomia";
  if (/\bt?acos\b/.test(t)) return "acos-e-tacos";
  if (NINGUEM_CLICA.test(t) && !/\bgast\w*\b/.test(t)) return "nao-aparece";
  if (OUTROS_NUMEROS.test(t) && (p.temPct || COMO_ESTA.test(t))) return "outros-numeros";
  if (/\b(tarifas?|taxas?|comissao)\b/.test(t) && p.temPct) return "tarifa";
  if (/\bbruta\b.*\bliquida\b|\bliquida\b.*\bbruta\b/.test(t) || (p.temPct && /\bmargem (bruta|liquida)\b/.test(t)) || DESCONTADO.test(t)) return "metas-de-margem";
  if (/\btem (mesmo )?certeza\b/.test(t)) return "confiar";
  if (RE_VERBA.test(t)) return null;
  // "Quando volto a campanha que pausei?" conta que pausou, mas pergunta da volta.
  if (!RE_ROAS.test(t) && VOLTAR_A_CAMPANHA.test(t)) return "reativar";
  if (p.contou) return RE_ROAS.test(t) && NAO_GOSTOU.test(t) ? "esperar" : null;
  if ((POR_QUE_OS_DIAS.test(t) && !ESPERA.test(t)) || QUAL_MARGEM.test(t)) return "o-que-olhar";
  if (!RE_ROAS.test(t) && CHEGOU_ESTOQUE.test(t) && E_AGORA_FACO.test(t)) return "reativar";
  if ((HORARIO.test(t) && OLHAR.test(t)) || (NO_MESMO_DIA.test(t) && OLHAR.test(t))) return "rotina";
  return null;
}
