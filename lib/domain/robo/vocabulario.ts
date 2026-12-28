/**
 * As palavras que o robô conhece. O que não está aqui nem é nome de produto é sinal de que
 * a pergunta é de outra coisa, ou tem um porém que a regra não cobre: aí ele não arrisca.
 */
import { distancia, normalizar, pareceMesmaPalavra, VAZIAS } from "../busca-texto";

/** Palavras da conversa sobre Ads: nunca são o nome do produto. */
export const DO_ASSUNTO = new Set(["campanha", "campanhas", "roas", "verba", "orcamento", "margem", "lucro", "prejuizo", "ads", "anuncio", "anuncios", "publicidade", "clique", "cliques", "venda", "vendas", "vendendo", "vender",
  "vende", "vendeu", "subir", "subo", "sobe", "suba", "baixar", "baixo", "baixa", "aumentar", "aumento", "aumenta", "diminuir", "reduzir", "cortar", "corto", "pausar", "pauso", "pausa", "mexer", "mexo", "ativar", "hoje", "ontem", "agora",
  "produto", "produtos", "preco", "promocao", "promocoes", "estoque", "devo", "deveria", "pode", "acho", "acha", "melhor", "pior", "porque", "esta", "gastando", "gasto", "gastou", "nada", "ainda", "cada", "dias", "dia", "semana", "caua",
  "entrar", "entro", "participar", "aceitar", "oferta", "desconto", "minimo", "menor", "maior", "quanto", "quanta", "reais", "cobrar", "colocar", "coloco", "deixar", "deixo", "caiu", "ruim", "bom", "boa"]);

export const RE_ROAS = /\broas\b/, RE_VERBA = /\b(verbas?|orcamentos?|limite|budget|dinheiro|grana|investimento|invist[oa]|investir)\b/;
export const RE_SOBE = /\b(sub\w*|sob[ea]\w*|aument\w*|levant\w*|coloc\w* mais|bot\w* mais|por mais|inv[ei]st\w* mais)\b/;
export const RE_DESCE = /\b(baix[aeo]\w*|abaix\w*|diminu\w*|reduz\w*|cort\w*|desc(o|er|e|a)|tir\w* (a |o )?(verba|dinheiro|grana)|menos (verba|dinheiro|grana)|inv[ei]st\w* menos)\b/;

/** O resto do vocabulário de quem pergunta de Ads. O que não está aqui nem é produto é assunto que eu não conheço. */
const CONHECIDAS = new Set([...DO_ASSUNTO, "resumo", "ultimos", "dando", "analise", "analisar", "analisa", "sugestao", "sugestoes", "sugere", "primeiro", "comecar", "comeco", "todas", "todos", "lista", "mostra", "mostre", "ver", "vejo", "preciso", "tenho",
  "gastei", "investi", "vendi", "lucrei", "total", "situacao", "indo", "estao", "quero", "fica", "ficou", "caso", "dela", "dele", "nela", "nele", "essa", "esse", "dessa", "desse", "nessa", "nesse", "agencia", "agencias", "full", "canal", "alto", "alta", "muito",
  "pouco", "ate", "esperar", "espero", "espera", "aguardar", "conferir", "falar", "mudar", "mudo", "alterar", "subi", "baixei", "mexi", "mudei", "aumentei", "cortei", "pausei", "perdendo", "negativa", "negativo", "ruins", "boas", "bons", "melhores", "piores",
  "desligar", "desligo", "parar", "paro", "ligar", "ligo", "religar", "reativar", "reativo", "tirar", "tiro", "deixou", "sem", "com", "nos", "nas", "dos", "das", "dar", "deu", "mes", "tambem", "entao", "assim", "algo", "alguma", "algum", "coisa", "primeira", "limite", "objetivo", "alvo", "aqui", "sobre", "me", "diz", "fala", "ainda", "nao", "sim", "ser", "seria", "certo", "voce", "faria", "faco", "fazer",
  "tudo", "bem", "normal", "vai", "vou", "acabar", "acabou", "acaba", "cedo", "rapido", "pausada", "pausado", "pausadas", "ativo", "ativa", "ativas", "volto", "voltar", "chegou", "olho", "olhar", "foi", "foram", "loja", "puxou", "derrubou", "relampago",
  "pra", "pro", "pros", "pras", "num", "numa", "pelo", "pela", "ele", "ela", "eles", "elas", "deles", "delas", "seu", "sua", "tao", "bastante", "demais", "depois", "antes", "mas", "qualquer", "numero", "numeros", "valor", "regra", "quantos", "quantas",
  "vale", "valem", "pena", "urgente", "prioridade", "saber", "ficar", "teve", "tendo", "mesmo", "caindo", "subindo", "baixando", "subiu", "baixou", "aumentou", "diminuiu", "piorou", "melhorou", "motivo", "ultima", "ultimo", "parada", "parado", "novo", "nova",
  "novos", "novas", "entrou", "entraram", "entra", "pedidos", "faturou", "faturamento", "vendemos", "gastamos", "ganhou", "ganhei", "ganhando",
  "direta", "diretas", "indireta", "diferenca", "diferente", "daqui", "mercado", "livre", "acos", "tacos", "ctr", "cpc", "conversao", "impressao", "impressoes", "abaixo", "acima", "desco", "descer", "troco", "trocar", "certeza", "casa", "minha", "nossa",
  "tempo", "dura", "duram", "quem", "ajuda", "entendi", "explica", "explique", "compara", "comparar", "jeito", "aparece", "aparecer", "aparecendo", "nenhum", "nenhuma", "zero", "robo", "mandou", "manda", "disse", "falou", "ideal", "verbas", "sair", "saio", "saiu"]);

/** O que apareceu em pergunta de verdade e a lista não tinha. "Custo" e "sobra" ficam de fora: é outra conta. */
const DO_DIA_A_DIA = new Set(["aos", "gente", "quase", "pouco", "poucos", "poucas", "unidade", "unidades", "peca", "pecas", "reposicao", "cheio", "ponto", "pontos", "exato", "exatos", "todo", "toda", "inteiro", "inteira", "fim", "final", "mim", "vez", "vezes", "horas", "hora", "amanha", "maximo", "maxima", "minima", "proximo", "proxima", "passo", "passos", "mudanca", "mudancas",
  "ponho", "pus", "poe", "botei", "boto", "botar", "fiz", "fizemos", "fizeram", "fez", "feito", "paro", "parou", "parei", "parando", "parece", "mantenho", "dinheiro", "grana", "investimento", "invisto", "invista", "paga", "pagam", "pagando", "pagou", "desde", "menos", "mais", "logo", "sempre", "nunca",
  "significa", "aprendendo", "aprendizado", "aprende", "fase", "selo", "estabilizar", "estabiliza", "quais", "ranking", "top", "faria", "errei", "errado", "engano", "enganei", "querer", "confiar", "confiavel", "concorda", "cuidado", "resultados", "desempenho", "continua", "antigo", "antiga", "anterior", "velho"]);

/** Os verbos de quem cuida de Ads, em qualquer tempo: "espero", "esperando", "esperasse". A lista de cima só tinha as formas que eu lembrei. */
const VERBO = new RegExp(`^(${[
  "esper|aguard|mex|sub|sob|baix|abaix|aument|diminu|reduz|cort|paus|deslig|desligu|lig|ligu|ativ|reativ|volt|mud|alter|troc|troqu|coloc|coloqu|anunci|deix|continu|segur|mant|segu",
  "vend|gast|perd|ganh|lucr|rend|convert|aparec|acab|invest|fatur|cheg|falt|entr|particip|aceit|val|cresc|ca|melhor|pior|pux|derrub|liber|compens|desist|encerr|abandon|larg",
  "analis|olh|confer|mostr|list|mand|fic|fiqu|precis|dev|quer|pod|consig|consegu|ach|acho|sab|fal|pergunt|explic|expliqu|entend|ajud|decid|funcion|come[cç]|termin|acontec|deu|d",
].join("|")})(o|a|as|os|e|es|em|am|i|eu|ou|iu|ei|[aei]r|[aei]ndo|[ai]d[oa]s?|[aei]mos|[aei]ram|ava|avam|ia|iam|[aei]ssem?|[aei]riam?|[aei]rei|[aei]rem|ao)$`);

export const conhecida = (p: string) => VAZIAS.has(p) || CONHECIDAS.has(p) || DO_DIA_A_DIA.has(p) || VERBO.test(p);
/** Palavras de verdade a uma letra de um nome de produto: "tenta" não é Menta, "folga" não é Folha. */
const NAO_E_NOME = new Set(["tenta", "monta", "manta", "mente", "falha", "folga", "bolso", "testado", "testada", "junta", "conta", "ponta"]);
/** A palavra é deste nome? Erro de digitação só vale em palavra que não existe por si. */
export const doNome = (p: string, x: string) => p === x || (!conhecida(p) && !NAO_E_NOME.has(p) && pareceMesmaPalavra(p, x)) || p.replace(/s$/, "") === x.replace(/s$/, "");

/** ROAS, do jeito que o ditado do celular escreve. */
const ROAS_OUVIDO = /^(roaz|rouas|ruas|roais|rohas|roass)$/;
/** Palavras longas do assunto: a uma letra delas quase não existe outra palavra de verdade. */
const LONGAS = ["campanha", "campanhas", "promocao", "promocoes", "estoque", "orcamento", "prejuizo", "publicidade", "aumentar", "aumento", "margem", "anuncio", "anuncios"];

/**
 * Conserta o erro de digitação nas palavras do assunto. Em palavra curta não mexe: "caixa" está
 * a uma letra de "baixa", e "causa" de "pausa".
 */
export function corrigir(pergunta: string): string {
  return pergunta.replace(/[\p{L}]+/gu, (palavra) => {
    const p = normalizar(palavra);
    if (ROAS_OUVIDO.test(p)) return "roas";
    if (p.length < 5 || conhecida(p)) return palavra;
    const simples = p.replace(/([a-z])\1+/g, "$1");
    if (simples !== p && conhecida(simples)) return simples;
    return p.length >= 6 ? LONGAS.find((l) => distancia(p, l, 1) <= 1) ?? palavra : palavra;
  });
}
