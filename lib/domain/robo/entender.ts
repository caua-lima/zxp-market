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
import type { AcaoAds } from "./regras-ads";
import type { RegraEscrita } from "./regras-escritas";

/** O que a pessoa está querendo fazer na campanha. "mexer" = não disse o quê. */
export type AcaoPedida = Extract<AcaoAds, "subir_roas" | "baixar_roas" | "subir_verba" | "cortar_verba" | "pausar"> | "ativar" | "mexer";
export type RecorteDaLista = "tudo" | "mexer" | "esperar" | "deixar" | "conferir" | "prejuizo" | "boas" | "total";

export type Entendimento =
  /** `jaFez`: ela contou que mudou, não está pedindo para mudar. `certeza` falsa = sobrou palavra que eu não conheço. */
  | { assunto: "campanha"; alvos: string[]; acao: AcaoPedida | null; jaFez: boolean; certeza: boolean }
  | { assunto: "lista"; recorte: RecorteDaLista; /** Dia que ela citou, se não for hoje: a lista é sempre dos 5 dias. */ dia: string | null }
  | { assunto: "regra"; id: string }
  | { assunto: "saber"; id: string }
  | { assunto: "margem_do_dia"; dia: string; produto: string }
  /** `todos`: quer a lista de todos os anúncios. */
  | { assunto: "promocao"; preco: number | null; produto: string; canal: "full" | "agencias" | null; todos: boolean }
  | { assunto: "estoque" }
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
  "desligar", "desligo", "parar", "paro", "ligar", "ligo", "religar", "reativar", "reativo", "tirar", "tiro", "deixou", "sem", "com", "nos", "nas", "dos", "das", "dar", "deu", "mes", "tambem", "entao", "assim", "algo", "alguma", "algum", "coisa", "primeira", "limite", "objetivo", "alvo", "aqui", "sobre", "me", "diz", "fala", "ainda", "nao", "sim", "ser", "seria", "certo", "voce", "faria", "faco", "fazer"]);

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

const RE_ROAS = /\broas\b/, RE_VERBA = /\b(verba|orcamento|limite|budget)\b/;
const RE_SOBE = /\b(sub\w*|sob[ea]\w*|aument\w*|levant\w*|coloc\w* mais|bot\w* mais|por mais)\b/;
const RE_DESCE = /\b(baix[aeo]\w*|abaix\w*|diminu\w*|reduz\w*|cort\w*|tir\w* verba|menos verba)\b/;

/** "Já subi o ROAS": contou o que fez. */
export const contouQueFez = (pergunta: string) => /\b(subi|aumentei|baixei|abaixei|diminui|reduzi|cortei|mexi|mudei|alterei|pausei|desliguei|ativei|acabei de|ja (fiz|fizemos|foi))\b/.test(normalizar(pergunta));

/** O que ela quer fazer. "O ROAS está baixo" não é pedido para baixar. */
export function acaoPedida(pergunta: string): AcaoPedida | null {
  const t = normalizar(pergunta).replace(/\b(esta|ta|ficou|muito|tao) baix[oa]s?\b/g, " ").replace(/\bcaiu\b/g, " ");
  if (/\b(reativ\w*|despaus\w*|ativ(ar|o|a)|religar|ligar de novo)\b/.test(t)) return "ativar";
  if (/\b(paus(ar|o|a|e|amos)|deslig\w*|desativ\w*|par(ar|o) (a|o|essa|esse|com)|tirar do ar)\b/.test(t)) return "pausar";
  if (RE_VERBA.test(t)) return RE_DESCE.test(t) ? "cortar_verba" : RE_SOBE.test(t) ? "subir_verba" : null;
  if (RE_ROAS.test(t)) return RE_SOBE.test(t) ? "subir_roas" : RE_DESCE.test(t) ? "baixar_roas" : /\b(mex\w*|mud\w*|alter\w*)\b/.test(t) ? "mexer" : null;
  if (/\b(mex(er|o|a|emos)|mud(ar|o)|alter(ar|o))\b/.test(t)) return "mexer";
  return null;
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
/** As palavras que formam os nomes de produto. */
const nomesDe = (ctx: Conhecidos) => [...new Set([...ctx.produtos, ...ctx.campanhas.flatMap((c) => c.produtos)].flatMap(partes))].filter((p) => p.length >= 3);

/** Palavras que não são do assunto nem nome de produto: sinal de que a pergunta é de outra coisa, ou tem um porém. */
export function palavrasSoltas(pergunta: string, ctx: Conhecidos, nomes = nomesDe(ctx)): string[] {
  return normalizar(pergunta).split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p) && !CONHECIDAS.has(p) && !/^\d+$/.test(p) && !nomes.some((n) => pareceMesmaPalavra(p, n)));
}

export function entender(pergunta: string, ctx: Conhecidos & { hoje: string; aba?: string; regras: readonly RegraEscrita[]; saber: readonly SaberConhecido[] }): Entendimento {
  const t = normalizar(pergunta);
  if (!t) return { assunto: "outro" };

  const guardada = respostaGuardada(pergunta, ctx.saber);
  if (guardada) return { assunto: "saber", id: guardada };

  const alvos = acharCampanhas(pergunta, ctx.campanhas), acao = acaoPedida(pergunta);
  // Só conta como produto a palavra que existe no nome de algum: "puxou" e "numa" não são.
  const nomes = nomesDe(ctx);
  const doProduto = palavrasDaPergunta(t).filter((p) => nomes.some((n) => pareceMesmaPalavra(p, n))).join(" ");
  const falaDeAds = /\b(ads|campanhas?|roas|verba|orcamento|publicidade|cliques?|anuncio pago|ultimos \d+ dias)\b/.test(t);
  const preco = precoNaPergunta(pergunta);
  const soltas = palavrasSoltas(pergunta, ctx, nomes);

  // Promoção: a palavra, ou um preço junto de "posso", "margem", "vender por".
  if (/\b(promoc\w*|ofertas?|relampago|cupons?|cupom|descontos?)\b/.test(t) || (!falaDeAds && (/\b(menor|minimo|qual) preco\b|\bpreco (minimo|menor|para|pra)\b/.test(t) || (doProduto && RE_DESCE.test(t) && /\bpreco\b/.test(t)) || (preco != null && /\b(posso|vender|vendo|margem|sobra|preco|entrar|entro)\b/.test(t))))) {
    // Criar cupom e desconto por quantidade não têm regra escrita: é com o dono.
    if (/\bcupo(m|ns)\b/.test(t) && !/\b(conta|margem|entra)\b/.test(t) || /\b(leve|quantidade|atacado)\b/.test(t)) return { assunto: "outro" };
    const full = /\bfull\b/.test(t), ag = /\bagencias?\b/.test(t), canal = full === ag ? null : full ? "full" : "agencias";
    const todos = !doProduto && preco == null && !/\b(quando|regra|cupom|cupons|pode ter|como funciona)\b/.test(t) && (/\b(quais|qual|tem|alguma|algum|tod[ao]s?|lista\w*|mostr\w*|ver|vejo|olh\w*|analis\w*|hoje|agora|disponive\w*|novas?|boas?|valem?|faco|fazer|devo)\b/.test(t) || t.split(" ").length <= 2);
    if (preco == null && !doProduto && !todos) return { assunto: "regra", id: "promocao" };
    return { assunto: "promocao", preco, produto: doProduto, canal, todos };
  }

  // Pergunta sobre a regra, sem citar campanha: "quando eu subo o ROAS?".
  const daRegra = !alvos.length ? pontuar(pergunta, ctx.regras.map((x) => ({ ...x }))) : [];
  const perguntaDeRegra = /\b(quando|quantos?|regra|como (eu )?(sei|decido|analiso)|o que significa|por que nao|qual (e )?a regra)\b/.test(t);
  if (daRegra.length && daRegra[0].pontos >= 4 && (perguntaDeRegra || daRegra[0].pontos > (daRegra[1]?.pontos ?? 0)) && !/\b(hoje|ontem|caiu|agora)\b/.test(t)) return { assunto: "regra", id: daRegra[0].item.id };

  // Margem do dia: fora da aba Ads, ou quando fala do dia e não de campanha.
  const dia = diaNaPergunta(pergunta, ctx.hoje);
  if (/\b(margem|lucro|resultado|prejuizo)\b/.test(t) && !falaDeAds && (dia.disse || /\b(caiu|baixou|puxou|derrubou|piorou|do dia)\b/.test(t)) && !(ctx.aba === "ads" && alvos.length)) {
    return { assunto: "margem_do_dia", dia: dia.dia, produto: doProduto };
  }

  if (/\b(estoque|repor|reposicao|quant[oa]s unidades|sobra\w*|acaba\w*|dura\w*)\b/.test(t) && !acao && !falaDeAds) return { assunto: "estoque" };
  const soONome = !soltas.length && !t.split(" ").some((p) => p.length >= 3 && !VAZIAS.has(p) && !nomes.some((n) => pareceMesmaPalavra(p, n)) && !/^(full|agencias?)$/.test(p));
  // Na aba Ads, o nome basta. Mas com palavra que eu não conheço ("trocar a foto do…") a pergunta pode ser de
  // outra coisa, e aí só é da campanha se falar de Ads ou de uma mudança que existe lá.
  if (alvos.length && (falaDeAds || acao || soONome || (!soltas.length && (ctx.aba === "ads" || /\b(faco|fazer|devo|analis\w*|esper\w*|como (esta|ta)|por que|porque)\b/.test(t))))) {
    const jaFez = contouQueFez(pergunta);
    return { assunto: "campanha", alvos, acao: jaFez ? null : acao, jaFez, certeza: !soltas.length };
  }

  if (!alvos.length && (falaDeAds ? soltas.length <= 1 : ctx.aba === "ads" && !soltas.length)) {
    const lista = (recorte: RecorteDaLista): Entendimento => ({ assunto: "lista", recorte, dia: dia.disse && dia.dia !== ctx.hoje ? dia.dia : null });
    if (/\b(prejuizo|perdendo|negativ\w*|ruins?|pior(es)?|vermelho)\b/.test(t)) return lista("prejuizo");
    if (/\b(boas?|bons?|melhor(es)?|lucrand\w*|indo bem)\b/.test(t)) return lista("boas");
    if (/\b(quanto (gast\w*|invest\w*|vend\w*|lucr\w*)|total|gasto total|lucro total)\b/.test(t)) return lista("total");
    if (/\b(esper\w*|aguard\w*)\b/.test(t)) return lista("esperar");
    if (/\b(confer\w*|falar com|caua)\b/.test(t)) return lista("conferir");
    if (/\bnao (mexer|mexo|mexe)\b/.test(t)) return lista("deixar");
    if (acao === "mexer" || /\b(faco|fazer|devo|primeiro|comec\w*|resumo|suger\w*|sugest\w*|analis\w*|como (esta|estao|ta|tao)|ultimos|dias|campanhas?)\b/.test(t)) return lista(acao === "mexer" ? "mexer" : "tudo");
  }
  if (daRegra.length && daRegra[0].pontos >= 4) return { assunto: "regra", id: daRegra[0].item.id };
  return { assunto: "outro" };
}
