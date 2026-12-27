/**
 * Entende a pergunta feita ao robô: do que ela fala, de qual campanha e o que a pessoa
 * quer fazer. Puro e sem IA, então responde na hora e funciona sem chave.
 *
 * Quando não tem certeza, diz "não sei": pergunta mal entendida e respondida com
 * confiança é o pior erro possível aqui. Com a IA ligada, é ela que lê a pergunta, e
 * isto só escolhe quais dados mandar junto.
 */
import { normalizar, pareceMesmaPalavra, pontuar, VAZIAS } from "../busca-texto";
import { somarDias } from "../periodos";
import { REGRAS_ADS, type AcaoAds } from "./regras-ads";
import type { RegraEscrita } from "./regras-escritas";

/** O que a pessoa está querendo fazer na campanha. "mexer" = não disse o quê. */
export type AcaoPedida = Extract<AcaoAds, "subir_roas" | "baixar_roas" | "subir_verba" | "cortar_verba" | "pausar"> | "ativar" | "mexer";
export type RecorteDaLista = "tudo" | "mexer" | "esperar" | "deixar" | "conferir" | "prejuizo" | "boas" | "total";

/** O número que ela propõe: "subo o ROAS para 20?". */
export type ValorPedido = { de: "roas" | "verba"; n: number };

export type Entendimento =
  /**
   * `alvos` vazio: o produto existe e não está em campanha nenhuma. `jaFez`: ela contou que mudou, não está pedindo.
   * `certeza` falsa: sobrou palavra que eu não conheço. `numeros`: quer saber quanto deu, não o que fazer.
   */
  | { assunto: "campanha"; alvos: string[]; acao: AcaoPedida | null; jaFez: boolean; certeza: boolean; valor?: ValorPedido; numeros?: true }
  /** `dia` e `periodo`: ela citou outro período, e a lista é sempre dos 5 dias. `acao`: só as que pedem isso. `todas`: quer fazer em todas. */
  | { assunto: "lista"; recorte: RecorteDaLista; dia: string | null; periodo?: true; acao?: Exclude<AcaoPedida, "mexer">; todas?: true }
  | { assunto: "regra"; id: string }
  | { assunto: "saber"; id: string }
  | { assunto: "margem_do_dia"; dia: string; produto: string }
  /** "4% de margem, o que eu faço?": ela dá o número, sem dizer de qual campanha. */
  | { assunto: "faixa"; margem: number }
  /** `todos`: quer a lista de todos os anúncios. `sair`: quer tirar da promoção em que ele está. */
  | { assunto: "promocao"; preco: number | null; produto: string; canal: "full" | "agencias" | null; todos: boolean; sair?: true }
  | { assunto: "estoque" }
  | { assunto: "conversa"; qual: "oi" | "obrigado" }
  /** Só faz sentido com o que veio antes: "por quê?". */
  | { assunto: "incompleta" }
  | { assunto: "outro" };

export type CampanhaConhecida = { id: string; nome: string; produtos: readonly string[]; canal: "full" | "agencias" | null };
export type SaberConhecido = { id: string; pergunta: string };

const CANAL = /\b(full|agencias?)\b/g;
/** Palavras da conversa sobre Ads: nunca são o nome do produto. */
const DO_ASSUNTO = new Set(["campanha", "campanhas", "roas", "verba", "orcamento", "margem", "lucro", "prejuizo", "ads", "anuncio", "anuncios", "publicidade", "clique", "cliques", "venda", "vendas", "vendendo", "vender",
  "vende", "vendeu", "subir", "subo", "sobe", "suba", "baixar", "baixo", "baixa", "aumentar", "aumento", "aumenta", "diminuir", "reduzir", "cortar", "corto", "pausar", "pauso", "pausa", "mexer", "mexo", "ativar", "hoje", "ontem", "agora",
  "produto", "produtos", "preco", "promocao", "promocoes", "estoque", "devo", "deveria", "pode", "acho", "acha", "melhor", "pior", "porque", "esta", "gastando", "gasto", "gastou", "nada", "ainda", "cada", "dias", "dia", "semana", "caua",
  "entrar", "entro", "participar", "aceitar", "oferta", "desconto", "minimo", "menor", "maior", "quanto", "quanta", "reais", "cobrar", "colocar", "coloco", "deixar", "deixo", "caiu", "ruim", "bom", "boa"]);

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

const partes = (s: string) => normalizar(s).replace(CANAL, " ").split(" ").filter(Boolean);
const palavrasDaPergunta = (t: string) => t.split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p) && !DO_ASSUNTO.has(p) && !/^(full|agencias?|\d+)$/.test(p));

/**
 * As campanhas citadas. Ganha quem tem mais palavras da pergunta em UM nome só (o da
 * campanha ou o de um produto dela): "menta limão" não traz "Menta Stronger", nem a
 * campanha que tem Menta Stronger e Limão Caipira dentro. O que sobra da pergunta procura
 * outra campanha, para "o Menta Limão ou o Boldo?".
 */
export function acharCampanhas(pergunta: string, campanhas: readonly CampanhaConhecida[]): string[] {
  const t = normalizar(pergunta), semCanal = ` ${t.replace(CANAL, " ").replace(/\s+/g, " ").trim()} `;
  const fichas = campanhas.map((c) => ({ c, nomes: [c.nome, ...c.produtos].map(partes) }));
  type Ficha = (typeof fichas)[number];
  const casa = (p: string, nome: string[]) => nome.some((x) => x.length >= 3 && pareceMesmaPalavra(p, x));
  /** As palavras da pergunta que o melhor nome desta campanha explica. */
  const explica = (f: Ficha, palavras: string[]) => f.nomes.map((n) => palavras.filter((p) => casa(p, n))).sort((a, b) => b.length - a.length)[0] ?? [];

  // Sigla ("M&C", "MS, LC, TT"): curta demais para casar por palavra, então tem que vir inteira.
  let achadas = fichas.filter(({ nomes: [n] }) => n.some((x) => x.length < 3) && semCanal.includes(` ${n.join(" ")} `));
  // Palavra que está em quase toda campanha ("erva", "mate") ajuda a desempatar, mas sozinha não escolhe nenhuma.
  const emQuantas = (p: string) => fichas.filter((f) => f.nomes.some((x) => casa(p, x))).length, demais = Math.max(campanhas.length * 0.6, 2);
  let restam = palavrasDaPergunta(t).filter((p) => emQuantas(p) > 0);

  for (let volta = 0; restam.some((p) => emQuantas(p) <= demais) && volta < 4; volta++) {
    const pontos = fichas.map((f) => ({ f, casou: explica(f, restam) })).filter((x) => x.casou.some((p) => emQuantas(p) <= demais)), max = Math.max(0, ...pontos.map((x) => x.casou.length));
    if (!max) break;
    const vencedoras = pontos.filter((x) => x.casou.length === max), gastas = new Set(vencedoras.flatMap((x) => x.casou));
    achadas = [...achadas, ...vencedoras.map((x) => x.f).filter((f) => !achadas.includes(f))];
    restam = restam.filter((p) => !gastas.has(p));
  }

  const querFull = /\bfull\b/.test(t), querAg = /\bagencias?\b/.test(t);
  if (querFull !== querAg) {
    const doCanal = achadas.filter((f) => f.c.canal === (querFull ? "full" : "agencias"));
    if (doCanal.length) achadas = doCanal;
  }
  return achadas.map((f) => f.c.id);
}

const RE_ROAS = /\broas\b/, RE_VERBA = /\b(verbas?|orcamentos?|limite|budget)\b/;
const RE_SOBE = /\b(sub\w*|sob[ea]\w*|aument\w*|levant\w*|coloc\w* mais|bot\w* mais|por mais)\b/;
const RE_DESCE = /\b(baix[aeo]\w*|abaix\w*|diminu\w*|reduz\w*|cort\w*|desc(o|er|e|a)|tir\w* verba|menos verba)\b/;

/** "Já subi o ROAS": contou o que fez. */
export const contouQueFez = (pergunta: string) => /\b(subi|aumentei|baixei|abaixei|diminui|reduzi|cortei|mexi|mudei|alterei|pausei|desliguei|ativei|acabei de|ja (fiz|fizemos|foi))\b/.test(normalizar(pergunta));

/** O que ela quer fazer. "O ROAS está baixo" e "margem abaixo de 6" não são pedido para baixar, e "não mexo?" não é para mexer. */
export function acaoPedida(pergunta: string): AcaoPedida | null {
  const t = normalizar(pergunta).replace(/\b(esta|ta|ficou|muito|tao) baix[oa]s?\b/g, " ").replace(/\babaixo d\w+/g, " ").replace(/\bcaiu\b/g, " ");
  // "Por que é para pausar?" quer o motivo, não a permissão.
  if (/^(mas |e )?por ?que\b/.test(t)) return null;
  if (/\bnao (\w+ ){0,2}(mex|sub|aument|baix|paus|cort|deslig|ativ|reduz|diminu)\w*/.test(t)) return null;
  if (/\b(reativ\w*|despaus\w*|ativ(ar|o|a)|religar|ligar de novo|volt(o|ar|a) (com )?(a |o |as )?(campanhas?|ads|anuncio))\b/.test(t)) return "ativar";
  if (/\b(paus(ar|o|a|e|amos)|deslig\w*|desativ\w*|par(ar|o) (a|o|essa|esse|com)|tirar do ar)\b/.test(t)) return "pausar";
  if (RE_VERBA.test(t)) return RE_DESCE.test(t) ? "cortar_verba" : RE_SOBE.test(t) ? "subir_verba" : null;
  if (RE_ROAS.test(t)) return RE_SOBE.test(t) ? "subir_roas" : RE_DESCE.test(t) ? "baixar_roas" : /\b(mex\w*|mud\w*|alter\w*|troc\w*|coloc\w*|bot(o|ar)|ponho)\b/.test(t) ? "mexer" : null;
  if (/\b(mex(er|o|a|emos)|mud(ar|o)|alter(ar|o))\b/.test(t)) return "mexer";
  return null;
}

/** "Para 20", "até 19,9". O último da frase: em "de 18 para 20" é o 20. "Subo em 1" é quanto subir, não aonde chegar. */
export function valorPedido(pergunta: string): ValorPedido | null {
  const t = normalizar(pergunta), de = RE_VERBA.test(t) ? "verba" : RE_ROAS.test(t) ? "roas" : null;
  if (!de) return null;
  const aumento = RE_SOBE.test(t) || RE_DESCE.test(t);
  const achado = [...pergunta.matchAll(/(?:^|\s)(para|pra|pro|at[eé]|a|em)\s+(?:r\$\s*)?(\d{1,4}(?:[.,]\d{1,2})?)(?![\d/]|\s*(?:%|dias?\b|un\b|unidades?\b|horas?\b|vezes\b))/gi)].filter((m) => !(aumento && m[1].toLowerCase() === "em")).at(-1);
  const n = achado ? Number(achado[2].replace(",", ".")) : 0;
  return n > 0 ? { de, n } : null;
}

/** "45,90", "R$ 1.045", "por 39 reais". Sem unidade nem centavos, um número solto não é preço. */
export function precoNaPergunta(pergunta: string): number | null {
  const m = pergunta.match(/r\$\s*(\d[\d.]*(?:,\d{1,2})?|\d+(?:\.\d{1,2})?)/i) ?? pergunta.match(/\b(\d{1,4}(?:\.\d{3})*,\d{2})\b/) ?? pergunta.match(/\b(\d{1,4})\s*reais\b/i) ?? pergunta.match(/\b(?:por|a|de)\s+(\d{2,4}(?:[.,]\d{1,2})?)\b(?!\s*(?:%|dias?|un|unidades?|\/))/i);
  if (!m) return null;
  const n = Number(/,\d{1,2}$/.test(m[1]) ? m[1].replace(/\./g, "").replace(",", ".") : /\.\d{1,2}$/.test(m[1]) ? m[1] : m[1].replace(/\./g, ""));
  return n > 0 ? n : null;
}

const SEMANA = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
/** O dia de que ela fala. Sem dia na frase, é hoje. */
export function diaNaPergunta(pergunta: string, hoje: string): { dia: string; disse: boolean } {
  const t = normalizar(pergunta.replace(/\//g, " barra "));
  if (/\banteontem\b/.test(t)) return { dia: somarDias(hoje, -2), disse: true };
  if (/\bontem\b/.test(t)) return { dia: somarDias(hoje, -1), disse: true };
  if (/\bhoje\b/.test(t)) return { dia: hoje, disse: true };
  const data = pergunta.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/) ?? t.match(/\bdia (\d{1,2})()\b/);
  if (data) {
    const d = Number(data[1]), mes = Number(data[2]) || Number(hoje.slice(5, 7));
    let ano = data[3] ? Number(data[3].length === 2 ? `20${data[3]}` : data[3]) : Number(hoje.slice(0, 4));
    const monta = () => `${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (d >= 1 && d <= 31 && mes >= 1 && mes <= 12) {
      if (!data[3] && monta() > hoje) ano -= data[2] ? 1 : 0;
      if (monta() <= hoje) return { dia: monta(), disse: true };
    }
  }
  const s = SEMANA.findIndex((n) => new RegExp(`\\b${n}\\b`).test(t));
  if (s >= 0) {
    const atras = (new Date(`${hoje}T00:00:00Z`).getUTCDay() - s + 7) % 7;
    return { dia: somarDias(hoje, -(atras || 7)), disse: true };
  }
  return { dia: hoje, disse: false };
}

/** Quanto duas perguntas dizem a mesma coisa, de 0 a 1, pelas palavras que importam. */
export function semelhanca(a: string, b: string): number {
  const palavras = (s: string) => [...new Set(normalizar(s).split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p)))];
  const x = palavras(a), y = palavras(b);
  if (!x.length || !y.length) return 0;
  const comuns = x.filter((p) => y.some((q) => pareceMesmaPalavra(p, q))).length;
  return comuns / (x.length + y.length - comuns);
}

/** Enfeite de pergunta: tirar ou trocar não muda o que ela quer saber. */
const ENFEITE = new Set(["pode", "podemos", "devo", "deveria", "preciso", "precisa", "queria", "gostaria", "sera", "vou", "vamos", "entao", "caua", "robo", "bom", "boa", "dia", "tarde", "favor", "saber", "ola", "pro", "pros", "pras", "pelo", "pela", "num", "numa", "reais"]);
const INTERROGA: readonly [string, RegExp][] = [["quando", /\bquando\b/], ["quanto", /\bquant[oa]s?\b/], ["onde", /\bonde\b/], ["quem", /\bquem\b/], ["porque", /\bpor ?que\b/], ["como", /\bcomo\b/]];

/**
 * A mesma pergunta, com outras palavras em volta? Aqui errar é responder com certeza uma
 * coisa que o dono não disse. Então têm que bater TODAS as palavras que importam, os
 * números ("a R$ 19,90" não é "a R$ 29,90"), o "não" e o "quando/quanto/como".
 */
export function mesmaPergunta(a: string, b: string): boolean {
  const x = normalizar(a), y = normalizar(b);
  const numeros = (s: string) => (s.match(/\d+/g) ?? []).join(" "), nega = (t: string) => /\b(nao|nunca|sem)\b/.test(t), interroga = (t: string) => INTERROGA.filter(([, re]) => re.test(t)).map(([k]) => k).join(" ");
  const palavras = (t: string) => t.split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p) && !ENFEITE.has(p) && !/^\d+$/.test(p) && !/^(quando|quant[oa]s?|onde|quem|porque|como|nao|nunca)$/.test(p));
  const px = palavras(x), py = palavras(y);
  return px.length > 0 && numeros(x) === numeros(y) && nega(x) === nega(y) && interroga(x) === interroga(y)
    && px.every((p) => py.some((q) => pareceMesmaPalavra(p, q))) && py.every((q) => px.some((p) => pareceMesmaPalavra(p, q)));
}

/** O dono já respondeu isto? Só quando é a mesma pergunta. */
export const respostaGuardada = (pergunta: string, saber: readonly SaberConhecido[]): string | null => saber.find((s) => mesmaPergunta(pergunta, s.pergunta))?.id ?? null;

/** O que ele já respondeu de parecido, para mostrar sem afirmar que serve. */
export const parecidas = (pergunta: string, saber: readonly SaberConhecido[]): string[] =>
  saber.map((s) => ({ id: s.id, nota: semelhanca(pergunta, s.pergunta) })).filter((x) => x.nota >= 0.45).sort((a, b) => b.nota - a.nota).slice(0, 2).map((x) => x.id);

type Conhecidos = { campanhas: readonly CampanhaConhecida[]; /** Nomes dos produtos do Estoque. */ produtos: readonly string[] };
type Contexto = Conhecidos & { hoje: string; aba?: string; regras: readonly RegraEscrita[]; saber: readonly SaberConhecido[]; /** Do que era a pergunta de antes. */ antes?: Entendimento | null };
/** As palavras que formam os nomes de produto. */
const nomesDe = (ctx: Conhecidos) => [...new Set([...ctx.produtos, ...ctx.campanhas.flatMap((c) => c.produtos)].flatMap(partes))].filter((p) => p.length >= 3);

/** Palavras que não são do assunto nem nome de produto: sinal de que a pergunta é de outra coisa, ou tem um porém. */
export function palavrasSoltas(pergunta: string, ctx: Conhecidos, nomes = nomesDe(ctx)): string[] {
  return normalizar(semSaudacao(pergunta)).split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p) && !CONHECIDAS.has(p) && !/^\d+$/.test(p) && !nomes.some((n) => pareceMesmaPalavra(p, n)));
}
/** As palavras da pergunta que são de algum produto. "puxou" e "numa" não são. */
export const produtoNaPergunta = (pergunta: string, ctx: Conhecidos, nomes = nomesDe(ctx)): string =>
  palavrasDaPergunta(normalizar(pergunta)).filter((p) => nomes.some((n) => pareceMesmaPalavra(p, n))).join(" ");

const SAUDACAO = /^[\s,.!?]*(?:(?:oi+e?|ol[áa]|opa|e a[íi]|bom dia|boa tarde|boa noite|cau[ãa]|rob[ôo])(?=$|[\s,.!?])|tudo (?:bem|bom|certo)(?=\s*(?:$|[,.!?])))[\s,.!?]*/i;
/** Sem o "boa tarde" da frente, que não é pedido das campanhas boas. */
export function semSaudacao(pergunta: string): string {
  let p = pergunta;
  while (SAUDACAO.test(p)) p = p.replace(SAUDACAO, "");
  return p;
}
const AGRADECEU = /^(?:(?:muito )?(?:obrigad[oa]|brigad[oa]|valeu|vlw|ok|okay|ta (?:bom|certo|ok)|certo|beleza|blz|entendi|perfeito|show|otimo|legal|combinado|fechado|pronto|feito|ja fiz|sim)(?: |$))+$/;
/** Palavras que, sozinhas, só fazem sentido com a resposta de antes: "por quê?", "e agora?", "tem certeza?". */
const DEPENDE = new Set(["agora", "entao", "assim", "porque", "certeza", "mesmo", "disso", "nisso", "quanto", "quanta", "quantos", "motivo", "explica", "explique", "explicar", "melhor", "nao", "sim", "depois", "antes", "certo", "serio", "tudo", "bem", "entendi"]);

const PEDE_NUMEROS = /\bcompar\w*|\bqual (?:esta |ta |e )?(?:melhor|pior)\b|\b(?:margem|lucro|gasto|numeros) d[oae]s?\b|\bquant[oa]s?\b.*\b(gast|vend|lucr|rend|cliqu|invest|trouxe|deixou|perd)\w*|\bqual (?:(?:e|esta|ta|foi|o|a) )*(roas|verba|margem|gasto|lucro|orcamento|resultado)\b|\bcomo (?:esta|ta|vai|foi|anda)\b/;
/** Criar, juntar, apagar, trocar anúncio de campanha: não tem regra escrita, é com o dono. */
const ESTRUTURA = /\b(cri(o|ar|e|amos)|junt(o|ar)|separ(o|ar)|mov(o|er)|troc(o|ar)|inclu(o|ir)|adicion(o|ar)|tir(o|ar)|coloc(o|ar)|bot(o|ar)|remov(o|er)|exclu(o|ir)|apag(o|ar)|delet(o|ar)|anunciar)\b.*\b(campanhas?|ads|publicidade)\b|\b(nova|outra) campanha\b|\bcampanha (nova|separada|propria)\b/;
const PERIODO = /\b(mes|mensal|semana|semanal|ano|anual|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/;
const DEFINICAO = /^(o )?que (e|sao|significa\w*|quer dizer)\b|\b(significa\w*|quer dizer|diferencas?|diferente)\b/;
const O_QUE_FACO = /^(e |entao )?(o )?que (eu |a gente )?(faco|fazer|devo fazer|preciso fazer|tenho que fazer|vou fazer|tem para fazer|tem pra fazer)( hoje| agora| primeiro)*$/;

export function entender(perguntaInteira: string, ctx: Contexto): Entendimento {
  const pergunta = semSaudacao(perguntaInteira), t = normalizar(pergunta);
  if (!t) return normalizar(perguntaInteira) ? { assunto: "conversa", qual: "oi" } : { assunto: "outro" };
  if (AGRADECEU.test(t)) return { assunto: "conversa", qual: "obrigado" };

  const guardada = respostaGuardada(pergunta, ctx.saber);
  if (guardada) return { assunto: "saber", id: guardada };

  const nomes = nomesDe(ctx), noAds = ctx.aba === "ads", preco = precoNaPergunta(pergunta), dia = diaNaPergunta(pergunta, ctx.hoje);
  const alvos = acharCampanhas(pergunta, ctx.campanhas), acao = acaoPedida(pergunta), doProduto = produtoNaPergunta(pergunta, ctx, nomes), soltas = palavrasSoltas(pergunta, ctx, nomes);
  const falaDeAds = /\b(ads|campanhas?|roas|verbas?|orcamentos?|publicidade|cliques?|anuncio pago|ultimos \d+ dias)\b/.test(t);
  const full = /\bfull\b/.test(t), ag = /\bagencias?\b/.test(t), canal = full === ag ? null : full ? "full" as const : "agencias" as const;

  const seguinte = ctx.antes && continuar(ctx.antes, { t, pergunta, alvos, acao, doProduto, soltas, preco, dia, canal, campanhas: ctx.campanhas });
  if (seguinte) return seguinte;

  // Promoção: a palavra, um preço junto de "posso", "margem", "vender por", ou o nome do produto e um preço.
  const entraNaCampanha = /\b(entr(o|ar|a)|particip\w*|aceit\w*)\b.*\bcampanha\b/.test(t) && !/\b(roas|verba|ads)\b/.test(t);
  if (entraNaCampanha || /\b(promoc\w*|ofertas?|relampago|cupons?|cupom|descontos?)\b/.test(t) || (!falaDeAds && (/\b(menor|minimo|qual) preco\b|\bpreco (minimo|menor|para|pra)\b/.test(t) || (doProduto && (preco != null || (RE_DESCE.test(t) && /\bpreco\b/.test(t)))) || (preco != null && /\b(posso|vender|vendo|margem|sobra|preco|entrar|entro)\b/.test(t))))) {
    // Criar cupom e desconto por quantidade não têm regra escrita: é com o dono.
    if (/\bcupo(m|ns)\b/.test(t) && !/\b(conta|margem|entra)\b/.test(t) || /\b(leve|quantidade|atacado)\b/.test(t)) return { assunto: "outro" };
    const todos = !doProduto && preco == null && !/\b(quando|regra|cupom|cupons|pode ter|como funciona)\b/.test(t) && (/\b(quais|qual|tem|alguma|algum|tod[ao]s?|lista\w*|mostr\w*|ver|vejo|olh\w*|analis\w*|hoje|agora|disponive\w*|novas?|boas?|valem?|faco|fazer|devo)\b/.test(t) || t.split(" ").length <= 2);
    if (preco == null && !doProduto && !todos) return { assunto: "regra", id: "promocao" };
    return { assunto: "promocao", preco, produto: doProduto, canal, todos, ...(preco == null && doProduto && /\b(sair|saio|tir(o|ar)|cancel\w*|encerr\w*|remov\w*)\b/.test(t) ? { sair: true as const } : {}) };
  }
  // Preço fora de promoção (subir, "está bom?") e montagem de campanha: o dono não ditou regra, e a da campanha não serve no lugar.
  if (/\bprecos?\b/.test(t) && !falaDeAds) return { assunto: "outro" };
  if (!acao && !RE_ROAS.test(t) && !RE_VERBA.test(t) && ESTRUTURA.test(t)) return { assunto: "outro" };
  if (!alvos.length && RE_ROAS.test(t) && /\b(comec\w*|inici\w*|nov[oa]s?)\b/.test(t.replace(/\bde novo\b/g, " ")) && !/\b(aparec\w*|cliques?|quando)\b/.test(t)) return { assunto: "outro" };

  // O que é cada coisa.
  const definicao = DEFINICAO.test(t) ? pontuar(pergunta, ctx.regras.filter((x) => x.definicao).map((x) => ({ ...x })))[0] : undefined;
  if (definicao && definicao.pontos >= 2) return { assunto: "regra", id: definicao.item.id };

  const dias = Number(t.match(/\bultimos (\d+) dias\b/)?.[1] ?? REGRAS_ADS.dias), outroPeriodo = PERIODO.test(t) || dias !== REGRAS_ADS.dias;
  if (outroPeriodo && !falaDeAds && /\b(margem|lucro|resultado|prejuizo|vend\w*|fatur\w*)\b/.test(t)) return { assunto: "regra", id: "margem-do-mes" };

  const pct = pergunta.match(/(^|\s)([-−]?\d{1,3}(?:[.,]\d{1,2})?)\s*%/);
  if (pct && !alvos.length && !doProduto && !soltas.length && !RE_VERBA.test(t) && (/\bmargem\b/.test(t) || !RE_ROAS.test(t))) return { assunto: "faixa", margem: Number(pct[2].replace("−", "-").replace(",", ".")) };

  const lista = (recorte: RecorteDaLista): Extract<Entendimento, { assunto: "lista" }> => ({ assunto: "lista", recorte, dia: dia.disse && !PERIODO.test(t) && (recorte === "total" || dia.dia !== ctx.hoje) ? dia.dia : null, ...(outroPeriodo ? { periodo: true as const } : {}) });
  const soAMargem = /^(qual (e )?)?((a|minha|nossa) )*(margem|lucro)( agora| atual)?$/.test(t);
  if (!alvos.length && !doProduto && (falaDeAds || noAds || acao === "pausar" || /\bpor onde\b/.test(t)) && soltas.length <= 1 && !/\b(regra|quando)\b/.test(t)) {
    if (soAMargem || /\bquanto (\w+ )?(gast|invest|vend|lucr)\w*/.test(t)) return lista("total");
    // "Qual eu olho primeiro?", "quais eu pauso?", "subo o ROAS de todas?"
    if (/\b(qual|quais|onde|que)\b.*\b(primeiro|comec\w*)\b|\b(urgent\w*|prioridade)\b/.test(t)) return lista("mexer");
    const todas = /\b(tod[ao]s|tudo)\b/.test(t);
    if (acao && acao !== "mexer" && (todas || /\b(quais|qual|que campanhas?|alguma|tem)\b/.test(t))) return { ...lista("mexer"), acao, ...(todas && !/\b(quais|qual)\b/.test(t) ? { todas: true as const } : {}) };
  }

  // "Quanto tempo dura o estoque do boldo?" não é a espera depois de mexer.
  if (doProduto && /\bestoque\b/.test(t) && !acao && !falaDeAds) return { assunto: "estoque" };

  // Pergunta sobre a regra, sem citar campanha: "quando eu subo o ROAS?".
  const daRegra = !alvos.length ? pontuar(pergunta, ctx.regras.filter((x) => !x.definicao).map((x) => ({ ...x }))) : [];
  const perguntaDeRegra = /\b(quando|quantos?|regra|como (eu )?(sei|decido|analiso)|o que significa|por que nao|qual (e )?a regra)\b/.test(t);
  if (daRegra.length && daRegra[0].pontos >= 4 && (perguntaDeRegra || daRegra[0].pontos > (daRegra[1]?.pontos ?? 0)) && (daRegra[0].item.id === "vendas-de-ontem" || !/\b(hoje|ontem|caiu|agora|puxou|derrubou|piorou|baixou)\b/.test(t))) return { assunto: "regra", id: daRegra[0].item.id };

  // Margem do dia: fora da aba Ads, ou quando fala do dia e não de campanha. "Quanto vendeu hoje?" também mora nela.
  const daMargem = soAMargem || /\b(margem|lucro|resultado|prejuizo)\b/.test(t) && (dia.disse || /\b(caiu|baixou|puxou|derrubou|piorou|do dia)\b/.test(t));
  const daLoja = !acao && (dia.disse || /\bdo dia\b/.test(t)) && (noAds ? /\b(loja|pedidos?|fatur\w*|vendemos)\b/ : /\b(vend\w*|fatur\w*|lucr\w*|pedidos?|loja|resumo|bo[am]|ruim|como (foi|esta|ta|vai))\b/).test(t);
  if (!falaDeAds && (daMargem || daLoja) && !(noAds && alvos.length)) return { assunto: "margem_do_dia", dia: dia.dia, produto: doProduto };

  if (/\b(estoque|repor|reposicao|quant[oa]s unidades|sobrou|sobraram|acaba\w*|dura\w*|em casa)\b|\bquant[oa]s?( \w+){0,2} (tem|tenho|temos|resta\w*)\b/.test(t) && !acao && !falaDeAds) return { assunto: "estoque" };

  // O nome da campanha basta. Mas com palavra que eu não conheço ("mudar o título do…") a pergunta pode ser de
  // outra coisa, e aí só é da campanha se falar de Ads ou de uma mudança que só existe lá.
  const daCampanha = !soltas.length || falaDeAds || (acao && acao !== "mexer");
  if (daCampanha && (alvos.length || (!soltas.length && doProduto && ctx.campanhas.length && soUmProduto(pergunta, ctx)))) {
    const jaFez = contouQueFez(pergunta), valor = jaFez ? null : valorPedido(pergunta);
    return { assunto: "campanha", alvos, acao: jaFez ? null : acao, jaFez, certeza: !soltas.length, ...(valor ? { valor } : {}), ...(!acao && !jaFez && !valor && PEDE_NUMEROS.test(t) ? { numeros: true as const } : {}) };
  }

  // "Explica melhor" não é pedido das campanhas melhores.
  const depende = !t.split(" ").some((p) => p.length >= 3 && !VAZIAS.has(p) && !DEPENDE.has(p));
  if (depende && !O_QUE_FACO.test(t)) return { assunto: "incompleta" };
  if (!alvos.length && (O_QUE_FACO.test(t) || (falaDeAds ? soltas.length <= 1 : noAds && !soltas.length))) {
    if (/\b(prejuizo|perdendo|negativ\w*|rui(m|ns)|pior(es)?|vermelho)\b/.test(t)) return lista("prejuizo");
    if (!dia.disse && /\b(bo(m|ns|as?)|melhor(es)?|lucrand\w*|indo bem)\b/.test(t)) return lista("boas");
    if (/\b(total|quanto (\w+ )?(gast|invest|vend|lucr)\w*)\b/.test(t)) return lista("total");
    if (/\b(esper\w*|aguard\w*)\b/.test(t)) return lista("esperar");
    if (/\b(confer\w*|falar com)\b/.test(t)) return lista("conferir");
    if (/\bnao (mexer|mexo|mexe)\b/.test(t)) return lista("deixar");
    if (acao === "mexer" || /\b(faco|fazer|devo|primeiro|comec\w*|resumo|suger\w*|sugest\w*|analis\w*|como (esta|estao|ta|tao|foi|vai)|tudo bem|ultimos|dias|campanhas?)\b|^(o )?ads$/.test(t)) return lista(acao === "mexer" ? "mexer" : "tudo");
    if (dia.disse && /\b(foi|bo[am]|resultado)\b/.test(t)) return lista("tudo");
    if (dia.disse && /\bvend\w*/.test(t)) return lista("total");
  }
  if (daRegra.length && daRegra[0].pontos >= 4) return { assunto: "regra", id: daRegra[0].item.id };
  return { assunto: "outro" };
}

/** O nome citado é de um produto (ou de um produto e seus canais), e não uma palavra que está em todos. */
function soUmProduto(pergunta: string, ctx: Conhecidos): boolean {
  const n = acharCampanhas(pergunta, ctx.produtos.map((x) => ({ id: x, nome: x, produtos: [], canal: null }))).length;
  return n > 0 && n <= 4;
}

type Pistas = { t: string; pergunta: string; alvos: string[]; acao: AcaoPedida | null; doProduto: string; soltas: string[]; preco: number | null; dia: { dia: string; disse: boolean }; canal: "full" | "agencias" | null; campanhas: readonly CampanhaConhecida[] };

/**
 * "E o Boldo?", "e a 17,90?", "e ontem?", "posso pausar então?": é a pergunta de antes com
 * uma coisa trocada. `null` = a pergunta se explica sozinha.
 */
function continuar(antes: Entendimento, p: Pistas): Entendimento | null {
  // Uma ação sem dizer de quem, logo depois de falar de uma campanha: é dela.
  if (antes.assunto === "campanha" && antes.alvos.length && !p.alvos.length && !p.doProduto && !p.soltas.length && !/\b(quais|qual|quando|tod[ao]s|campanhas|regra)\b/.test(p.t)) {
    const jaFez = contouQueFez(p.pergunta), valor = jaFez ? null : valorPedido(p.pergunta);
    if (jaFez || p.acao || valor || /^e (a|o) (verba|orcamento|roas)$/.test(p.t)) return { assunto: "campanha", alvos: antes.alvos, acao: jaFez ? null : p.acao, jaFez, certeza: true, ...(valor ? { valor } : {}) };
  }
  if (!/^(e|mas e|entao e)\b/.test(p.t) || /\b(promoc\w*|ofertas?|campanhas?|ads|roas|verba|orcamento|margem|lucro|prejuizo|estoque|precos?|regra)\b/.test(p.t)) return null;
  switch (antes.assunto) {
    case "promocao":
      if (!p.doProduto && p.preco == null && !p.canal) return null;
      return { assunto: "promocao", produto: p.doProduto || antes.produto, preco: p.preco ?? (p.doProduto ? null : antes.preco), canal: p.canal ?? (p.doProduto ? null : antes.canal), todos: false };
    case "margem_do_dia":
      if (!p.doProduto && !p.dia.disse) return null;
      return { assunto: "margem_do_dia", dia: p.dia.disse ? p.dia.dia : antes.dia, produto: p.doProduto || antes.produto };
    case "estoque": return p.doProduto ? { assunto: "estoque" } : null;
    case "campanha": {
      const mesma = (alvos: string[]): Entendimento => ({ assunto: "campanha", alvos, acao: p.acao ?? antes.acao, jaFez: false, certeza: !p.soltas.length, ...(antes.numeros && !p.acao ? { numeros: true as const } : {}) });
      if (p.alvos.length) return mesma(p.alvos);
      // "E na agência?": as campanhas dos mesmos produtos no outro canal.
      const deles = p.canal && !p.doProduto ? p.campanhas.filter((c) => antes.alvos.includes(c.id)).flatMap((c) => c.produtos) : [];
      const irmas = p.campanhas.filter((c) => c.canal === p.canal && !antes.alvos.includes(c.id) && c.produtos.some((x) => deles.includes(x))).map((c) => c.id);
      return irmas.length ? mesma(irmas) : null;
    }
    default: return null;
  }
}
