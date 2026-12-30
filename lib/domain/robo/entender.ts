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
import { doHistorico, type PerguntaDeHistorico } from "./entender-historico";
import { DA_ROTINA, daRotina, type PerguntaDaRotina } from "./entender-rotina";
import { PCT_DE_OUTRA_COISA, regraDaFrase } from "./entender-regra";
import { regraDaLoja, REGRAS_DA_LOJA } from "./regras-da-loja";
import type { QuemNoDia } from "./margem-do-dia";
import { REGRAS_ADS, type AcaoAds } from "./regras-ads";
import type { RegraEscrita } from "./regras-escritas";
import { conhecida, corrigir, DO_ASSUNTO, doNome, RE_DESCE, RE_ROAS, RE_SOBE, RE_VERBA } from "./vocabulario";

/** O que a pessoa está querendo fazer na campanha. "mexer" = não disse o quê. */
export type AcaoPedida = Extract<AcaoAds, "subir_roas" | "baixar_roas" | "subir_verba" | "cortar_verba"> | "pausar" | "ativar" | "mexer";
export type RecorteDaLista = "tudo" | "mexer" | "esperar" | "deixar" | "conferir" | "prejuizo" | "lucro" | "boas" | "total" | "situacao" | "mudancas" | "ranking";
/** "Qual campanha mais gasta?": o número que ordena. */
export type Medida = "gasto" | "venda" | "lucro" | "margem" | "roas" | "verba" | "cliques";

/** O número que ela propõe: "subo o ROAS para 20?". */
export type ValorPedido = { de: "roas" | "verba"; n: number };

export type Entendimento =
  /**
   * `alvos` vazio: o produto existe e não está em campanha nenhuma. `jaFez`: ela contou que mudou, não está pedindo.
   * `certeza` falsa: sobrou palavra que eu não conheço. `numeros`: quer saber quanto deu, não o que fazer.
   * `porque`: quer o motivo do que a regra mandou. `mudou`: quer saber da última mudança. `engano`: mexeu errado.
   */
  | { assunto: "campanha"; alvos: string[]; acao: AcaoPedida | null; jaFez: boolean; certeza: boolean; valor?: ValorPedido; numeros?: true; /** Pediu os números de um dia só. */ dia?: string; porque?: true; mudou?: "quando" | "quem"; engano?: true }
  /**
   * `dia` e `periodo`: ela citou outro período, e a lista é sempre dos 5 dias. `acao`: só as que pedem isso. `todas`: quer fazer em todas.
   * `por` e `menor`: a ordem do ranking. `amanha`: quer saber de amanhã. `reler`: acabou de mexer, então a leitura de antes não serve.
   */
  | { assunto: "lista"; recorte: RecorteDaLista; dia: string | null; periodo?: true; acao?: Exclude<AcaoPedida, "mexer">; todas?: true; por?: Medida; menor?: true; amanha?: true; reler?: true; /** Só as que gastaram e não venderam. */ semVenda?: true; /** O `dia` é o começo: "o que mudou desde ontem?". */ desde?: true; quem?: true }
  | { assunto: "regra"; id: string }
  | { assunto: "saber"; id: string }
  | { assunto: "margem_do_dia"; dia: string; produto: string; /** Quem deu prejuízo, mais lucro ou mais venda naquele dia. */ quem?: QuemNoDia }
  /** "4% de margem, o que eu faço?": ela dá o número, sem dizer de qual campanha. */
  /** `lado`: "acima de 10%" não é 10%. `promocao`: a margem é a que uma promoção deixa, e o Ads não entra na resposta. */
  | { assunto: "faixa"; margem: number; lado?: "acima" | "abaixo"; promocao?: true }
  /** O que acaba antes de chegar mais. `tirar`: só o que é para tirar da promoção. `chega`: quer o dia em que chega mais. Sem `produto`, a loja toda. */
  | { assunto: "acabando"; produto: string; tirar?: true; chega?: true }
  /** `todos`: quer a lista de todos os anúncios. `sair`: quer tirar da promoção em que ele está. */
  | { assunto: "promocao"; preco: number | null; produto: string; canal: "full" | "agencias" | null; todos: boolean; sair?: true; /** Quer saber até quanto dá para baixar. */ minimo?: true }
  | { assunto: "estoque" }
  /** Por onde começar o dia, clientes, Full, meta, reputação e tarefas: entender-rotina.ts. */
  | PerguntaDaRotina
  /** O que as mudanças já feitas ensinaram: entender-historico.ts. */
  | PerguntaDeHistorico
  /** `errou`: ela não concorda com a resposta. */
  | { assunto: "conversa"; qual: "oi" | "obrigado" | "errou" }
  /** Só faz sentido com o que veio antes: "por quê?". */
  | { assunto: "incompleta" }
  | { assunto: "outro" };

export type CampanhaConhecida = { id: string; nome: string; produtos: readonly string[]; canal: "full" | "agencias" | null };
export type SaberConhecido = { id: string; pergunta: string };

const CANAL = /\b(full|agencias?)\b/g;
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
  const casa = (p: string, nome: string[]) => nome.some((x) => x.length >= 3 && doNome(p, x));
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

const CURTAS = new Set("a e o os as um eu me se te de do da em no na ao ou so ja la ai ta eh ne ha oi ok vc pq tb td q p n s ml rs vi ir".split(" "));
/** Tem uma sigla solta ("CP, TG"): pode ser o nome de uma campanha, e só dá para saber com elas na mão. */
export const temSigla = (pergunta: string): boolean => normalizar(pergunta).split(" ").some((p) => p.length > 0 && p.length < 3 && !/^\d+$/.test(p) && !CURTAS.has(p));

/**
 * As campanhas citadas, sabendo o nome de todos os produtos do Estoque. "Prato Fundo Azul"
 * não tem campanha, e só o "prato" traria a do Prato Raso: ela não responde por ele.
 */
export function campanhasCitadas(pergunta: string, ctx: Conhecidos): string[] {
  const achadas = acharCampanhas(pergunta, ctx.campanhas);
  if (!achadas.length) return achadas;
  const t = normalizar(pergunta), palavras = [...new Set(palavrasDaPergunta(t))], casa = (p: string, nome: readonly string[]) => nome.some((x) => x.length >= 3 && doNome(p, x));
  const cita = (nome: string) => palavras.filter((p) => casa(p, partes(nome))), dentro = (a: readonly string[], b: readonly string[]) => a.every((p) => b.includes(p));
  const citadas = new Map(ctx.campanhas.map((c) => [c.id, [c.nome, ...c.produtos].map(cita)])), nomes = [...new Set(ctx.produtos.map((p) => partes(p).join(" ")))].map((n) => n.split(" "));
  /** Palavra que separa um produto dos outros: "fundo", e não a marca que está em todos. */
  const separa = (p: string) => nomes.filter((n) => casa(p, n)).length <= 2;
  /** Produtos citados que nenhuma campanha explica por inteiro. */
  const semCampanha = ctx.produtos.map(cita).filter((p) => p.length > 1 && ![...citadas.values()].some((ns) => ns.some((n) => dentro(p, n))));
  return achadas.filter((id) => {
    const c = ctx.campanhas.find((x) => x.id === id)!, delas = citadas.get(id)!, nome = partes(c.nome), longas = nome.filter((x) => x.length >= 3);
    // A sigla veio inteira, ou a campanha está vazia e só tem o nome para ser reconhecida.
    if (longas.length ? !c.produtos.length && longas.every((x) => palavras.some((p) => doNome(p, x))) : ` ${t} `.includes(` ${nome.join(" ")} `)) return true;
    return !semCampanha.some((p) => delas.every((n) => n.length < p.length && dentro(n, p)) && p.some((x) => separa(x) && !delas.some((n) => n.includes(x))));
  });
}

/** Mexeu e se arrependeu. */
const ENGANO = /\b(errei|enganei|engano|sem querer|(mexi|fiz|coloquei|subi|baixei|botei) errado)\b|\b(coloquei|botei|pus|mudei|subi|baixei)\b.*\b(em vez|ao inves) d[eo]\b/;

/** "Já subi o ROAS": contou o que fez. */
export const contouQueFez = (pergunta: string): boolean => { const t = normalizar(pergunta); return ENGANO.test(t) || /\b(subi|aumentei|baixei|abaixei|diminui|reduzi|cortei|mexi|mudei|alterei|troquei|coloquei|botei|pus|pausei|desliguei|ativei|acabei de|ja (fiz|fizemos|foi))\b/.test(t); };

/** O que ela quer fazer. "O ROAS está baixo" e "margem abaixo de 6" não são pedido para baixar, e "não mexo?" não é para mexer. */
export function acaoPedida(pergunta: string): AcaoPedida | null {
  const t = normalizar(pergunta).replace(/\b(esta|ta|ficou|muito|tao) baix[oa]s?\b/g, " ").replace(/\babaixo d\w+/g, " ").replace(/\bcaiu\b/g, " ");
  // "Por que é para pausar?" quer o motivo, não a permissão.
  if (/^(mas |e )?por ?que\b/.test(t)) return null;
  // "Não vendeu hoje, pauso?" não nega o pausar: entre o "não" e a ação só cabe palavra de apoio.
  if (/\bnao ((posso|pode|devo|deveria|e|era|seria|para|pra|preciso|precisa|vou|quero|queria|melhor|eu|ir|da|hora|de|mais|ainda) ){0,3}(mex|sub|aument|baix|paus|cort|deslig|ativ|reduz|diminu)\w*/.test(t)) return null;
  return acaoCitada(t);
}

/** A ação que está na frase, sem olhar se é pedido, negação ou "por que". */
function acaoCitada(t: string): AcaoPedida | null {
  if (/\b(reativ\w*|despaus\w*|ativ(ar|o|a)|religar|ligar de novo|volt(o|ar|a) (com )?(a |o |as )?(campanhas?|ads|anuncio))\b/.test(t)) return "ativar";
  if (/\b(paus(ar|o|a|e|amos|ando|asse|aria)|deslig\w*|desativ\w*|par(ar|o) (a|o|essa|esse|com)|tirar do ar|desist\w*|abandon\w*|larg(ar|o)|encerr(ar|o)|tir(ar|o) (\w+ ){1,4}d[oa] (ads|publicidade))\b/.test(t)) return "pausar";
  if (RE_VERBA.test(t)) return RE_DESCE.test(t) ? "cortar_verba" : RE_SOBE.test(t) ? "subir_verba" : null;
  if (RE_ROAS.test(t)) return RE_SOBE.test(t) ? "subir_roas" : RE_DESCE.test(t) ? "baixar_roas" : /\b(mex\w*|mud\w*|alter\w*|troc\w*|coloc\w*|bot(o|ar)|ponho|volt(o|ar))\b/.test(t) ? "mexer" : null;
  if (/\b(mex(er|o|a|e|emos|endo|esse)|mud(ar|o)|alter(ar|o))\b/.test(t)) return "mexer";
  return null;
}

/** "Para 20", "até 19,9". O último da frase: em "de 18 para 20" é o 20. "Subo em 1" é quanto subir, não aonde chegar. */
export function valorPedido(pergunta: string): ValorPedido | null {
  const t = normalizar(pergunta), de = RE_VERBA.test(t) ? "verba" : RE_ROAS.test(t) ? "roas" : null;
  if (!de) return null;
  const aumento = RE_SOBE.test(t) || RE_DESCE.test(t);
  const achado = [...pergunta.matchAll(/(?:^|\s)(para|pra|pro|at[eé]|a|em|colo(?:c|qu)\p{L}*|bot\p{L}+|p[oõ]nho|pus|p[oô]r|deix\p{L}+)\s+(?:r\$\s*)?(\d{1,4}(?:[.,]\d{1,2})?)(?![\d/]|\s*(?:%|dias?\b|un\b|unidades?\b|horas?\b|vezes\b))/giu)].filter((m) => !(aumento && m[1].toLowerCase() === "em")).at(-1);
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

/** Tudo aqui é do Mercado Livre: dizer o nome ou só "ML" não muda a pergunta. */
const semOMl = (t: string) => t.replace(/\bmercado livre\b/g, " ").replace(/\s+/g, " ").trim();
/** "Posso mandar para o Full?" e "vai para o Full?" perguntam a mesma coisa. */
const IDA = /^(vai|vao|vou|indo|(mand|envi|lev|coloc|bot|pass|transfer)(o|a|ar|amos)|transfiro|ponho)$/;

/** As palavras que importam numa pergunta, sem repetir. */
const queImportam = (s: string) => [...new Set(semOMl(normalizar(s)).split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p) && !ENFEITE.has(p)).map((p) => (IDA.test(p) ? "mandar" : p)))];
/** Quanto duas perguntas dizem a mesma coisa, de 0 a 1, pelas palavras que importam. */
export function semelhanca(a: string, b: string): number {
  const x = queImportam(a), y = queImportam(b);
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
  const x = semOMl(normalizar(a)), y = semOMl(normalizar(b));
  const numeros = (s: string) => (s.match(/\d+/g) ?? []).join(" "), nega = (t: string) => /\b(nao|nunca|sem)\b/.test(t), interroga = (t: string) => INTERROGA.filter(([, re]) => re.test(t)).map(([k]) => k).join(" ");
  const palavras = (t: string) => t.split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p) && !ENFEITE.has(p) && !/^\d+$/.test(p) && !/^(quando|quant[oa]s?|onde|quem|porque|como|nao|nunca)$/.test(p));
  const px = palavras(x), py = palavras(y);
  return px.length > 0 && numeros(x) === numeros(y) && nega(x) === nega(y) && interroga(x) === interroga(y)
    && px.every((p) => py.some((q) => pareceMesmaPalavra(p, q))) && py.every((q) => px.some((p) => pareceMesmaPalavra(p, q)));
}

/** O dono já respondeu isto? Só quando é a mesma pergunta. */
export const respostaGuardada = (pergunta: string, saber: readonly SaberConhecido[]): string | null => saber.find((s) => mesmaPergunta(pergunta, s.pergunta))?.id ?? null;

/** Daqui para cima a palavra do dono vem antes de uma regra que só casou por uma palavra. */
export const QUASE_IGUAL = 0.6;
/**
 * Quanto a pergunta parece uma que o dono já respondeu. A dele inteira dentro da que ela fez
 * também conta ("vale a pena montar kit?" e "Posso fazer kit?"), se tiver uma palavra só dela:
 * "Posso mexer na campanha?" está dentro de quase tudo. Uma palavra só é parecida, e não quase igual.
 */
function notaDoSaber(pergunta: string, ensinada: string): number {
  const nota = semelhanca(pergunta, ensinada), x = queImportam(pergunta), y = queImportam(ensinada);
  const dentro = y.length > 0 && y.some((p) => p !== "mandar" && !conhecida(p)) && y.every((p) => x.some((q) => pareceMesmaPalavra(q, p)));
  return dentro ? Math.max(nota, y.length > 1 ? QUASE_IGUAL : 0.5) : nota;
}
/** O que ele já respondeu de parecido, para mostrar sem afirmar que serve. */
export const parecidas = (pergunta: string, saber: readonly SaberConhecido[], minimo = 0.45): string[] =>
  saber.map((s) => ({ id: s.id, nota: notaDoSaber(pergunta, s.pergunta) })).filter((x) => x.nota >= minimo).sort((a, b) => b.nota - a.nota).slice(0, 2).map((x) => x.id);

/**
 * O que o dono já disse citando este produto, para a pergunta que vem de outro jeito: "o garfo
 * saiu de linha?" acha a lista dos que saíram. O nome tem que estar lá inteiro, e palavra que é
 * de vários produtos não vale sozinha.
 */
export function citamOProduto<T extends SaberConhecido & { resposta: string }>(produto: string, saber: readonly T[], produtos: readonly string[]): T[] {
  // Sem as palavras curtas, porque "meia de silicone" chega aqui como "meia silicone". E um nome por vez: em "Prato Azul, Tigela" não existe "azul tigela".
  const limpo = (x: string) => partes(x).filter((p) => p.length >= 3).join(" "), nome = limpo(produto), tem = (texto: string) => ` ${texto} `.includes(` ${nome} `);
  if (!nome || (!nome.includes(" ") && new Set(produtos.map(limpo).filter(tem)).size > 1)) return [];
  return saber.filter((s) => `${s.pergunta}\n${s.resposta}`.split(/[,;.:!?()\n]| e | ou /i).some((trecho) => tem(limpo(trecho))));
}
/** Dos que citam o produto, os que falam de mais alguma coisa da pergunta: a resposta sobre o Full não serve para a da foto. */
export function falamDisso<T extends SaberConhecido & { resposta: string }>(pergunta: string, produto: string, saber: readonly T[], produtos: readonly string[]): T[] {
  const dele = normalizar(produto).split(" "), resto = normalizar(semSaudacao(pergunta)).split(" ").filter((p) => p.length >= 4 && !VAZIAS.has(p) && !ENFEITE.has(p) && !dele.includes(p));
  return citamOProduto(produto, saber, produtos).filter((s) => { const texto = normalizar(`${s.pergunta} ${s.resposta}`).split(" "); return resto.some((p) => texto.some((x) => pareceMesmaPalavra(p, x))); });
}

type Conhecidos = { campanhas: readonly CampanhaConhecida[]; /** Nomes dos produtos do Estoque. */ produtos: readonly string[] };
type Contexto = Conhecidos & { hoje: string; aba?: string; regras: readonly RegraEscrita[]; saber: readonly SaberConhecido[]; /** Do que era a pergunta de antes. */ antes?: Entendimento | null };
/** As palavras que formam os nomes de produto. */
const nomesDe = (ctx: Conhecidos) => [...new Set([...ctx.produtos, ...ctx.campanhas.flatMap((c) => c.produtos)].flatMap(partes))].filter((p) => p.length >= 3);

/** Palavras que não são do assunto nem nome de produto: sinal de que a pergunta é de outra coisa, ou tem um porém. */
export function palavrasSoltas(pergunta: string, ctx: Conhecidos, nomes = nomesDe(ctx)): string[] {
  return normalizar(semSaudacao(pergunta)).split(" ").filter((p) => p.length >= 3 && !conhecida(p) && !/^\d+$/.test(p) && !nomes.some((n) => doNome(p, n)));
}
/** Palavras que o resto do robô não conhece, mas que esta resposta explica: aqui elas não são um porém. */
const EXPLICADAS: Readonly<Record<string, RegExp>> = {
  "regra tarifa": /^(tarifas?|taxas?|comiss(ao|oes)|cobr\w*)$/, "regra autonomia": /^(sozinh[oa]s?|recomend\w*|suger\w*|sugest\w*|painel)$/, "regra promocao": /^(cupo(m|ns)|contas?)$/, promocao: /^(partes?|metade|sobra\w*)$/, "regra como-mudar": /^(edit\w*|alter\w*|troc\w*|mercado|livre)$/, "regra quem-mexe": /^(sozinh[oa]|automatic\w*|aplic\w*|ajust\w*|direto|faz|fez)$/, "regra cortar-verba": /^melhor$/, "regra subir-verba": /^melhor$/,
  "regra outros-numeros": /^(car[oa]s?|decid\w*|import\w*)$/, "regra metas-de-margem": /^(metas?|bruta|liquida|impostos?|frete|envio|tarifas?|taxas?|comissao|custos?|desconta\w*|inclui\w*|dentro)$/, "regra reativar": /^relig\w*$/,
  "regra acos-e-tacos": /^(t?acos)$/, "regra rotina": /^(manha|tarde|noite|horario|varias|muitas|juntas|esqueci|faltei|abri|olhei|tempo)$/, faixa: /^(sobra\w*|pass(a|ou|ando)|superior)$/, "regra roas-ideal": /^(pass(a|ou|ando)|cheg(a|ou)|superior|inferior)$/, "regra subir-roas": /^(pass(a|ou)|cheg(a|ou)|inferior)$/, lista: /^lugar$/, "regra o-que-olhar": /^(contam?|us(a|o|ar|amos)|organicas?|gera(l|is)|consider\w*|avali\w*|soma\w*)$/, 
  "regra margem-do-mes": /^(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|mensal|anual)$/,
};
export const explicada = (p: string, e: Entendimento): boolean => (e.assunto === "regra" && REGRAS_DA_LOJA.has(e.id)) || (e.assunto === "rotina" || (e.assunto === "regra" && REGRAS_DA_ROTINA.has(e.id)) ? DA_ROTINA.test(p) : false) || (EXPLICADAS[e.assunto === "regra" ? `regra ${e.id}` : e.assunto]?.test(p) ?? false);
const REGRAS_DA_ROTINA = new Set(["reposicao-full", "reclamacao", "responder-cliente"]);
/** As palavras da pergunta que são de algum produto. "puxou" e "numa" não são. */
export const produtoNaPergunta = (pergunta: string, ctx: Conhecidos, nomes = nomesDe(ctx)): string =>
  palavrasDaPergunta(normalizar(pergunta)).filter((p) => nomes.some((n) => doNome(p, n))).join(" ");

const SAUDACAO = /^[\s,.!?]*(?:(?:oi+e?|ol[áa]|opa|e a[íi]|bom dia|boa tarde|boa noite|cau[ãa]|rob[ôo])(?=$|[\s,.!?])|tudo (?:bem|bom|certo)(?=\s*(?:$|[,.!?])))[\s,.!?]*/i;
/** Sem o "boa tarde" da frente, que não é pedido das campanhas boas, e com o erro de digitação corrigido. */
export function semSaudacao(pergunta: string): string {
  let p = corrigir(pergunta);
  while (SAUDACAO.test(p)) p = p.replace(SAUDACAO, "");
  return p;
}
const AGRADECEU = /^(?:(?:muito )?(?:obrigad[oa]|brigad[oa]|valeu|vlw|ok|okay|ta (?:bom|certo|ok)|certo|beleza|blz|entendi|perfeito|show|otimo|legal|combinado|fechado|pronto|feito|ja fiz|sim)(?: |$))+$/;
/** Palavras que, sozinhas, só fazem sentido com a resposta de antes: "por quê?", "e agora?", "tem certeza?". */
const DEPENDE = new Set(["agora", "entao", "assim", "porque", "certeza", "mesmo", "disso", "nisso", "quanto", "quanta", "quantos", "motivo", "explica", "explique", "explicar", "melhor", "nao", "sim", "depois", "antes", "certo", "serio", "tudo", "bem", "entendi"]);

const PEDE_NUMEROS = /\bcompens\w*|\bse pag(a|ando|ou)\b|\bvale a pena\b|\b(dando|da|deu) (de )?(lucro|prejuizo|dinheiro)\b|\bcompar\w*|\bqual (?:esta |ta |e )?(?:melhor|pior)\b|\b(?:margem|lucro|gasto|numeros) d[oae]s?\b|\bquant[oa]s?\b.*\b(gast|vend|lucr|rend|cliqu|invest|trouxe|deixou|perd)\w*|\bqual (?:(?:e|esta|ta|foi|o|a) )*(roas|verba|margem|gasto|lucro|orcamento|resultado)\b|\bcomo (?:esta|ta|vai|foi|anda)\b|\b(?:roas|verba|orcamento|margem|gasto|lucro)\b.*\b(?:em|e|esta|ta) quanto$/;
/** "Subo quanto?" quer o passo, e não os números da campanha. */
const QUANTO_MEXER = /\b(sub|baix|aument|diminu|cort)\w* (pra |para |em )?quanto\b|\bquanto (eu )?(devo |posso |tenho que )?(subo|subir|baixo|baixar|aumento|aumentar|corto|cortar)\b/;
/** Criar, juntar, apagar, trocar anúncio de campanha: não tem regra escrita, é com o dono. */
const ESTRUTURA = /\b(cri(o|ar|e|amos)|junt(o|ar)|separ(o|ar)|mov(o|er)|troc(o|ar)|inclu(o|ir)|adicion(o|ar)|tir(o|ar)|coloc(o|ar)|bot(o|ar)|remov(o|er)|exclu(o|ir)|apag(o|ar)|delet(o|ar)|anunciar)\b.*\b(campanhas?|ads|publicidade)\b|\b(nova|outra) campanha\b|\bcampanha (nova|separada|propria)\b|\bestrategia\b/;
/** O anúncio em si parado no Mercado Livre: não é a campanha pausada, e não tem regra. */
const ANUNCIO_PARADO = /\banuncios?\b.*\b(pausad\w*|inativ\w*|suspens\w*|bloque\w*|reprov\w*|denunci\w*|remov\w*|fora do ar|saiu do ar)\b/;
/** Só tem palavra conhecida e mesmo assim não é de Ads: em que página o anúncio está, mandar produto para outro canal, o caixa da loja, o horário de quem trabalha. */
const PARECE_E_NAO_E: readonly RegExp[] = [
  /\bpaginas?\b/, /\b(quanto|quanta|saldo)\b.*\b(caixa|banco|cofrinho|conta)\b/,
  /\b(mand|envi|lev|tir|pass|transfer)(o|a|e|ar|amos)\b.*\b(full|agencias?)\b/, /\b((coloc|bot)(o|a|ar|amos)|ponho)\b.*\b(no|pro|ao|nas?|(para|pra) (o|as?)|para|pra) (full|agencias?)\b/, /\b(que horas|cedo|tarde)\b.*\b(entr|sai|cheg|trabalh)\w*|\b(entr|sai|cheg|trabalh)\w* .*\b(que horas|cedo|tarde)\b/,
];
/** Para onde o produto vai é da operação, e não do Ads: "a tigela pode ir pro Full?", "por que ela não vai pro Full?". */
const VAI_PARA_O_CANAL = /\b(vai|vao|vou|ir|indo)\b( \w+){0,4} (pro|ao|(para|pra) (o|as?)|para|pra) (full|agencias?)\b/;
/** "Quando chega o garfo?", "a tigela vai voltar?": quer o dia da reposição. Voltar para a campanha ou para a promoção é outra coisa. */
const VAI_CHEGAR = /\b(vai|vao|quando|que dia|falta)\b( \w+){0,7} (cheg(a|am|ar|ando)|volt(a|am|ar)|vem|vir)\b|\bcheg(a|am|ando)\b( \w+){0,5} (quando|que dia)\b|\b(a caminho|chegando)\b/;
/** "Acima de 10%" não é 10%: um ponto para o lado já é outra faixa. */
const ACIMA_DE = /\b(acima|mais|maior|superior|pass(a|ou|ando)) ((de|do|dos|que|a) )+\d/, ABAIXO_DE = /\b(abaixo|menos|menor|inferior|nao (chega|chegou|passa|passou)) ((de|do|dos|que|a|em) )+\d/;
const DA_COMPARACAO = /^(pass(a|ou|ando)|cheg(a|ou)|superior|inferior)$/, DO_LIMITE = /^(bat(e|eu|endo)|teto|estour\w*|cheg(a|ou|ando))$/, DO_ENGANO = /^(vez|inves|problemas?)$/;
/** Feriado e fim de semana: o dono não ditou se muda alguma coisa. */
const DIA_DIFERENTE = /\b(feriados?|ano novo|natal|reveillon|carnaval|pascoa|black friday|fim de semana|fds|sabados?|domingos?)\b/;
/** "Qual produto deu prejuízo ontem?", "quem vendeu mais hoje?": quer os nomes, e não a margem do dia. */
function quemFoi(t: string): QuemNoDia | null {
  // "Qual o prejuízo de ontem?" quer o valor do dia.
  if (!/\b(quais|quem|que produtos?|qual (dos |foi o )?produtos?|qual (deu|vendeu|teve|lucrou))\b/.test(t) || /\b(derrubou|puxou|baixou|caiu)\b/.test(t)) return null;
  if (/\b(prejuizo|negativ\w*|perd(eu|eram|emos|endo))\b|\b(pior|menor)(es)? (margem|lucro|resultado)\b/.test(t)) return "prejuizo";
  if (/\b(mais|maior(es)?|melhor(es)?)\b.*\b(lucr\w*|margem|resultado)\b|\blucr\w* mais\b|\bd(eu|eram|a|ando) lucro\b/.test(t)) return "lucro";
  return /\bvend\w*\b.*\bmais\b|\bmais\b.*\bvend\w*/.test(t) ? "venda" : null;
}
const PERIODO = /\b(mes|mensal|semana|semanal|ano|anual|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/;
const DEFINICAO = /^(o )?que (e|sao|significa\w*|quer dizer)\b|\b(significa\w*|quer dizer|diferencas?|diferente)\b/;
const O_QUE_FACO = /^(e |entao )?(o )?que (eu |a gente |o caua |voce )?(faco|faria|fazer|devo fazer|preciso fazer|tenho que fazer|vou fazer|tem para fazer|tem pra fazer)( hoje| agora| primeiro| aqui| no lugar d\w+( caua)?)*$/;
/** Pedido da lista do robô, mesmo fora da aba Ads. */
const DA_LISTA = /\b(suge\w*|sugest\w*|esperando|espero|nao mex(o|er)|que mexer|(para|pra) (fazer|mexer)|analise (de hoje|do dia)|a analise)\b|\b(quem|qual|quais)\b.*\b(prejuizo|lucro)\b/;
/** "Terminei, e agora?" e "tem mais alguma coisa?": querem a lista de novo. */
const TERMINOU = /^(ja |eu |pronto )*(terminei|acabei|fiz|fizemos|mexi)( (tudo|todas|todos|isso|as mudancas|(em )?(tudo|todas)|o que (voce |o robo |a lista )?(pediu|mandou|falou)|(d?a lista)( toda| inteira)?))*( hoje)?( e)?( (agora|o que mais|mais alguma coisa|o que (eu )?faco))*$/;
const MAIS_ALGO = /^(e |mas )?(e )?(so isso|acabou|(tem |falta )?mais (alguma coisa|algo|algum\w*)|falta (algo|alguma coisa|algum\w*)|(qual )?(e )?o proximo( passo)?)( (mais|hoje|agora|(para|pra) (fazer|mexer)))*$/;
const E_AGORA = /^(e|mas e|entao e) agora$/;
const DISCORDA = /\b(nao concordo|discordo|nao (ta|esta|e) (certo|correto)|nao e isso|resposta errada|(voce|robo|isso|isto|ta|esta|acho que) (\w+ ){0,3}(errou|errad[oa]))\b|^errou$/;
/** "Por quê?", depois de uma resposta. */
const POR_QUE = /^(mas |e )?(por ?que( (nao|sim|isso|disso|nao posso|nao pode))?|como assim|(qual )?(e )?o motivo|explica( melhor| isso)?|nao entendi)$/;
/** Mudança que já aconteceu. "Quando mudo?" é a regra, "quando mudou?" é isto. */
const JA_MUDOU = "(mud(ou|aram|ei|amos|anca|ancas)|mex(i|eu|eram|emos)|alter(ou|aram|ei|ac\\w*)|troc(ou|aram|ei))";
const DA_ULTIMA_MUDANCA = new RegExp(`\\b(ultimas?|quando|quem|alguem|qual|quais|que|historico|teve)\\b.*\\b${JA_MUDOU}\\b|\\b${JA_MUDOU} (em )?(alguma coisa|algo|alguma)\\b`);
const SITUACAO = /\bquantas campanhas\b|\b(quais|quantas|quem|tem|tenho|existe|alguma)\b.*\b(pausad\w*|desligad\w*|campanhas? (ativas?|rodando|ligadas?|paradas?))\b/;

const MEDIDAS: readonly [Medida, RegExp][] = [
  ["gasto", /\b(mais|menos) (gast|invest)\w*|\b(gast|invest)\w* (mais|menos)\b|\b(maior|menor) gasto\b/],
  ["lucro", /\b(mais|menos) lucr\w*|\blucr\w* (mais|menos)\b|\b(maior|menor) lucro\b/],
  ["margem", /\b(maior|menor|melhor|pior) margem\b|\bmargem (mais )?(alta|baixa|maior|menor)\b/],
  ["roas", /\b(maior|menor|melhor|pior) roas\b|\broas (mais )?(alto|baixo|maior|menor)\b/],
  ["verba", /\b(maior|menor|mais|menos) (verba|orcamento)\b/],
  ["cliques", /\b(mais|menos) cliques?\b/],
  ["venda", /\b(mais|menos) (vend|fatur)\w*|\b(vend|fatur)\w* (mais|menos)\b|\b(maior|menor) (venda|receita)\b/],
];
/** Sair de uma promoção: "tiro da promoção?", "cancelo o desconto?". */
const TIRA_DA_PROMOCAO = /\b(sair|saio|sai|tir(o|a|e|ar|amos)|cancel\w*|encerr\w*|remov\w*)\b(?=.*\b(promoc\w*|ofertas?|descontos?|relampago)\b)|\b(promoc\w*|ofertas?|descontos?)\b.*\b(sair|saio|tir(o|a|e|ar|amos)|cancel\w*|remov\w*)\b/;
const ACABANDO = /\b(acaba(ndo|r|m)?|fim do estoque|(quase|pouco|baixo|ultimas|poucas)( \w+)? (estoque|unidades|pecas)|estoque (baixo|curto|no fim|pouco)|vai faltar|vao faltar|faltando estoque)\b/;
/** "Por que a tarifa subiu?" A do anúncio, e não a do boleto ou a do cartão. */
const TARIFA_MUDOU = /^(?!.*\b(boletos?|cartao|parcel\w*|devol\w*|imposto|frete)\b).*(\b(por ?que|quando|como)\b.*\b(tarifas?|taxas?|comiss(ao|oes))\b|\b(tarifas?|taxas?|comissao)\b( \w+){0,4} (sub(iu|indo)|aument(ou|ando)|mud(ou|a)|ca(iu|i)|baixou|voltou)\b)/;
const PEDE_LISTA = /\b(quais|qual|o que|oque|que produtos?|produtos|algum|alguma|tem|lista\w*|mostr\w*|tod[ao]s?)\b/;
/** "Qual campanha mais gasta?". "O que eu faço para vender mais?" não é ranking, e "qual o melhor ROAS?" quer o ideal. */
function ranking(t: string): { por: Medida; menor?: true } | null {
  if (!/\b(qual|quais|quem|ranking|top|campanhas? (que|com))\b/.test(t) || /\b(para|pra) (vender|gastar|lucrar)\b/.test(t)) return null;
  const por = MEDIDAS.find(([, re]) => re.test(t))?.[0];
  if (!por || ((por === "roas" || /\b(melhor|pior) margem\b/.test(t)) && !/\b(campanhas?|quem|produtos?|anuncios?)\b/.test(t))) return null;
  return { por, ...(/\b(menos|menor|pior|baix[ao])\b/.test(t) ? { menor: true as const } : {}) };
}

export function entender(perguntaInteira: string, ctx: Contexto): Entendimento {
  const pergunta = semSaudacao(perguntaInteira), t = normalizar(pergunta);
  if (!t) return normalizar(perguntaInteira) ? { assunto: "conversa", qual: "oi" } : { assunto: "outro" };
  if (AGRADECEU.test(t)) return { assunto: "conversa", qual: "obrigado" };

  const guardada = respostaGuardada(pergunta, ctx.saber);
  if (guardada) return { assunto: "saber", id: guardada };

  const nomes = nomesDe(ctx), noAds = ctx.aba === "ads", preco = ENGANO.test(t) ? null : precoNaPergunta(pergunta), dia = diaNaPergunta(pergunta, ctx.hoje);
  const pct = pergunta.match(/(^|\s)([-−]?\d{1,3}(?:[.,]\d{1,2})?)\s*%/), margem = Number(pct?.[2].replace("−", "-").replace(",", "."));
  const lado = !pct ? null : ABAIXO_DE.test(t) ? "abaixo" as const : ACIMA_DE.test(t) ? "acima" as const : null;
  const alvos = campanhasCitadas(pergunta, ctx), acao = acaoPedida(pergunta), doProduto = produtoNaPergunta(pergunta, ctx, nomes);
  // "Passou de 10%", "não chega a 6%", "batendo no limite", "em vez de 19": é parte do número, e não um porém.
  const fazemParte = [lado && DA_COMPARACAO, (acao === "subir_verba" || acao === "cortar_verba") && DO_LIMITE, ENGANO.test(t) && DO_ENGANO], soltas = palavrasSoltas(pergunta, ctx, nomes).filter((s) => !fazemParte.some((re) => re && re.test(s)));
  const falaDeAds = /\b(ads|campanhas?|roas|verbas?|orcamentos?|publicidade|cliques?|anuncio pago|ultimos \d+ dias)\b/.test(t);
  const full = /\bfull\b/.test(t), ag = /\bagencias?\b/.test(t), canal = full === ag ? null : full ? "full" as const : "agencias" as const;

  const dias = Number(t.match(/\bultimos (\d+) dias\b/)?.[1] ?? REGRAS_ADS.dias), outroPeriodo = PERIODO.test(t) || dias !== REGRAS_ADS.dias;
  const lista = (recorte: RecorteDaLista): Extract<Entendimento, { assunto: "lista" }> => ({ assunto: "lista", recorte, dia: dia.disse && !PERIODO.test(t) && (recorte === "total" || dia.dia !== ctx.hoje) ? dia.dia : null, ...(outroPeriodo ? { periodo: true as const } : {}) });
  const semNome = !alvos.length && !doProduto, porque = /^(mas |e )?por ?que\b|\bmotivo\b/.test(t), falaDePromocao = /\b(promoc\w*|ofertas?|descontos?)\b/.test(t);
  /** O dono já respondeu quase isto, e a regra (se for uma) não é a própria pergunta. */
  const doDono = (regra = "") => { const nota = Math.max(0, ...ctx.saber.map((s) => notaDoSaber(pergunta, s.pergunta))); return nota >= QUASE_IGUAL && nota > (regra ? semelhanca(pergunta, regra) : 0); };

  const seguinte = ctx.antes && continuar(ctx.antes, { t, pergunta, alvos, acao, doProduto, soltas, preco, dia, canal, campanhas: ctx.campanhas });
  if (seguinte) return seguinte;

  // Sobre a própria conversa.
  if (DISCORDA.test(t) && !RE_ROAS.test(t) && !RE_VERBA.test(t) && !ENGANO.test(t)) return { assunto: "conversa", qual: "errou" };
  // Cliente, preço, venda que caiu, compra e financeiro: tem que vir antes, porque usam as palavras do Ads e das promoções.
  const daLojaToda = !ENGANO.test(t) && regraDaLoja(t, { preco: preco != null, doProduto: doProduto !== "", outraConta: dia.disse || falaDeAds, noAds: falaDeAds });
  if (daLojaToda) return { assunto: "regra", id: daLojaToda };
  if (semNome && TERMINOU.test(t)) return { ...lista("tudo"), reler: true };
  if (semNome && (MAIS_ALGO.test(t) || (E_AGORA.test(t) && (noAds || !ctx.antes || ctx.antes.assunto === "lista" || ctx.antes.assunto === "campanha")))) return lista("tudo");

  const rotina = !ENGANO.test(t) && !pct && preco == null && daRotina({ t, semNome, doProduto, noAds, falaDeAds, falaDePromocao, estranhas: soltas.filter((s) => !DA_ROTINA.test(s)).length });
  // A resposta igual do dono já saiu lá em cima. Só parecida não serve: "posso mandar o garfo para o Full?" não é "o que mando para o Full?".
  if (rotina) return rotina;

  const historico = !ENGANO.test(t) && doHistorico({ t, pergunta, hoje: ctx.hoje, alvos, doProduto, soltas, noAds, falaDeAds, diaDito: dia.disse, acao: acaoCitada(t), antes: ctx.antes?.assunto === "campanha" ? ctx.antes : null });
  if (historico) return historico;

  if (!falaDeAds && !/\brobo\b/.test(t) && (ANUNCIO_PARADO.test(t) || (!acao && !falaDePromocao && (VAI_PARA_O_CANAL.test(t) || (!porque && PARECE_E_NAO_E.some((re) => re.test(t))))))) return { assunto: "outro" };
  // "Quando chega o garfo?", mesmo que a campanha dele exista: a data é do estoque.
  if (doProduto && !acao && !falaDeAds && !falaDePromocao && preco == null && !ACABANDO.test(t) && VAI_CHEGAR.test(t)) return { assunto: "acabando", produto: doProduto, chega: true };
  // "Tem tigela no Full?": só o nome do produto no meio. "Tem algum problema na tigela no Full?" é da campanha.
  const noCanal = doProduto && !acao && !falaDeAds && !falaDePromocao ? t.match(/\btem\b(.*?)\b(?:no full|nas? agencias?|em casa)\b/)?.[1].trim().split(" ") : null;
  if (noCanal?.every((p) => p.length < 3 || /^(uma?s?|mais|ainda|algum\w*|estoque)$/.test(p) || nomes.some((n) => doNome(p, n)))) return { assunto: "estoque" };

  // O estoque que não chega até a reposição: a lista, ou o que fazer com um deles.
  const tira = TIRA_DA_PROMOCAO.test(t);
  if (semNome && !soltas.length && preco == null && acao !== "pausar" && !RE_ROAS.test(t) && !RE_VERBA.test(t)) {
    const daRegra: Entendimento = { assunto: "regra", id: "estoque-acabando" }, quais = PEDE_LISTA.test(t.replace(/\bo que (eu )?(faco|fazer|devo)\b/g, " ")) && !/\b(quando|por ?que|regra|como)\b/.test(t);
    if (tira) return quais ? { assunto: "acabando", produto: "", tirar: true } : daRegra;
    if (/\bvolt\w*\b.*\bpromoc\w*|\bpromoc\w*\b.*\bvolt\w*/.test(t)) return daRegra;
    if (ACABANDO.test(t)) return quais ? { assunto: "acabando", produto: "" } : daRegra;
  }
  // Com nome: a campanha dele responde. Sem campanha, a ficha do produto.
  if (doProduto && !alvos.length && ctx.campanhas.length && ACABANDO.test(t) && /\b(faco|fazer|devo)\b/.test(t)) return { assunto: "acabando", produto: doProduto };
  if (doProduto && preco == null && !falaDeAds && /\bpreco (cheio|normal|original)\b/.test(t) && !/\b(qual|quanto|quando)\b/.test(t)) return { assunto: "promocao", preco: null, produto: doProduto, canal, todos: false, sair: true };

  // Promoção: a palavra, um preço junto de "posso", "margem", "vender por", ou o nome do produto e um preço.
  const entraNaCampanha = /\b(entr(o|ar|a)|particip\w*|aceit\w*)\b.*\bcampanha\b|\bcampanhas?\b.*\b((posso|pode|devo|para|pra) entrar|entro|particip\w*)\b/.test(t) && !/\b(roas|verba|ads)\b/.test(t);
  if (entraNaCampanha || /\b(promoc\w*|ofertas?|relampago|cupons?|cupom|descontos?)\b/.test(t) || (!falaDeAds && (/\b(menor|minimo|qual) preco\b|\bpreco (minimo|menor|para|pra)\b/.test(t) || (doProduto && (preco != null || (RE_DESCE.test(t) && /\bpreco\b/.test(t)))) || (preco != null && /\b(posso|vender|vendo|margem|sobra|preco|entrar|entro)\b/.test(t))))) {
    // Criar cupom e desconto por quantidade não têm regra escrita: é com o dono.
    if (/\bcupo(m|ns)\b/.test(t) && !/\b(conta|margem|entra)\b/.test(t) || /\b(leve|quantidade|atacado)\b/.test(t)) return { assunto: "outro" };
    const todos = !doProduto && preco == null && !/\b(quando|regra|cupom|cupons|pode ter|como funciona)\b/.test(t) && (/\b(quais|qual|tem|alguma|algum|tod[ao]s?|lista\w*|mostr\w*|ver|vejo|olh\w*|analis\w*|hoje|agora|disponive\w*|novas?|boas?|valem?|faco|fazer|devo)\b/.test(t) || t.split(" ").length <= 2);
    // "Entro numa promoção que sobra 9%?" Já "promoção de 12%" é o desconto, e não o que sobra.
    if (pct && semNome && preco == null && /\b(sobra\w*|margem|deix(a|ando)|fic(a|ando) com|lucro)\b/.test(t) && !PCT_DE_OUTRA_COISA.test(t.replace(/\bdescontos?\b/g, " "))) return { assunto: "faixa", margem, ...(lado ? { lado } : {}), promocao: true };
    if (preco == null && !doProduto && !todos) return { assunto: "regra", id: "promocao" };
    return { assunto: "promocao", preco, produto: doProduto, canal, todos, ...(preco == null && doProduto && tira ? { sair: true as const } : {}), ...(preco == null && doProduto && !tira && /\b(minimo|menor|mais baixo)\b/.test(t) ? { minimo: true as const } : {}) };
  }
  if (semNome && TARIFA_MUDOU.test(t)) return { assunto: "regra", id: "tarifa" };
  // Preço fora de promoção (subir, "está bom?") e montagem de campanha: o dono não ditou regra, e a da campanha não serve no lugar.
  if (/\bprecos?\b/.test(t) && !falaDeAds) return { assunto: "outro" };
  if ((!acao || /\bestrategia\b/.test(t)) && !RE_ROAS.test(t) && !RE_VERBA.test(t) && ESTRUTURA.test(t)) return { assunto: "outro" };
  if (!alvos.length && RE_ROAS.test(t) && /\b(comec\w*|inici\w*|nov[oa]s?)\b/.test(t.replace(/\bde novo\b/g, " ")) && !/\b(aparec\w*|cliques?|quando)\b/.test(t)) return { assunto: "outro" };

  // O que é cada coisa.
  const definicao = DEFINICAO.test(t) ? pontuar(pergunta, ctx.regras.filter((x) => x.definicao).map((x) => ({ ...x })))[0] : undefined;
  if (definicao && definicao.pontos >= 2) return { assunto: "regra", id: definicao.item.id };

  if (outroPeriodo && !falaDeAds && /\b(margem|lucro|resultado|prejuizo|vend\w*|fatur\w*)\b/.test(t)) return { assunto: "regra", id: "margem-do-mes" };

  const direta = semNome ? regraDaFrase(t, { contou: contouQueFez(pergunta), temPct: pct != null, porque }) : null;
  if (direta) return { assunto: "regra", id: direta };
  if (pct && !alvos.length && !doProduto) {
    // "O ML paga 3%, entro?": é promoção. "Quanto falta para 10%?": quer a margem de agora.
    if (/\bpag(a|am|ando|ou)\b/.test(t) && /\b(ml|mercado livre|entr(o|ar|a)|particip\w*|aceit\w*)\b/.test(t)) return { assunto: "regra", id: "promocao" };
    if (/\bfalta(m)?\b/.test(t) && !acao && !soltas.length) return noAds || falaDeAds ? lista("total") : { assunto: "margem_do_dia", dia: dia.dia, produto: "" };
    // "A margem de hoje tá 8%": quem fala de um dia quer aquele dia, e não a faixa do Ads.
    if (/\bmargem\b/.test(t) && dia.disse && !acao && !falaDeAds && !soltas.length) return { assunto: "margem_do_dia", dia: dia.dia, produto: "" };
    if (!soltas.length && !RE_VERBA.test(t) && !(porque && !/\bmargem\b/.test(t)) && !PCT_DE_OUTRA_COISA.test(t) && (/\bmargem\b/.test(t) || !RE_ROAS.test(t))) {
      // "Abaixo de 6%" pega três passos de uma vez, e "acima de 6%" tanto deixa quanto baixa: aí é a regra inteira.
      if (lado === "abaixo") return { assunto: "regra", id: margem <= REGRAS_ADS.margemRuim ? "subir-roas" : "roas-ideal" };
      return lado && margem < REGRAS_ADS.margemBoa ? { assunto: "regra", id: "roas-ideal" } : { assunto: "faixa", margem, ...(lado ? { lado } : {}) };
    }
    // "Por que 6%?" O motivo do número é do dono, e ele não ditou.
    if (porque && !soltas.length && !/\bmargem\b/.test(t) && !RE_ROAS.test(t) && !RE_VERBA.test(t)) return { assunto: "outro" };
  }

  if (semNome) {
    // O selo "Aprendendo" do Mercado Livre. Citando a campanha, quem responde é a ficha dela.
    if (/\b(aprend(endo|izado|e|er)|estabiliz\w*)\b/.test(t) && !/\b(voce|robo)\b/.test(t)) return { assunto: "regra", id: "aprendizado" };
    if (/\bestoque\b/.test(t) && (acao === "pausar" || (falaDeAds && !acao))) return { assunto: "regra", id: "pausar" };
    if (DIA_DIFERENTE.test(t) && !/\b(paus|deslig)\w*|\bpar(o|ar)\b/.test(t) && !/\b(margem|lucro|resultado|quanto|vend\w*)\b/.test(t)) return { assunto: "outro" };
    if (!acao && (noAds || falaDeAds) && /\b(quais|qual|quem|que campanhas?|alguma|tem)\b.*\b(sem vend\w*|nao (esta |estao |ta |tao )?vend\w*|(nenhuma|zero|sem) vendas?)\b/.test(t) && !/\b(faco|fazer|regra|quando)\b/.test(t)) return { ...lista("prejuizo"), semVenda: true };
    const quem = !acao && !falaDeAds && dia.disse && quemFoi(t);
    if (quem) return { assunto: "margem_do_dia", dia: dia.dia, produto: "", quem };
    const ordem = !acao && ranking(t);
    if (ordem) return noAds || falaDeAds ? { ...lista("ranking"), ...ordem } : { assunto: "outro" };
    if (!acao && soltas.length <= 1 && (noAds || falaDeAds || /\bmex(i|eu|eram|emos)\b/.test(t))) {
      if (SITUACAO.test(t)) return lista("situacao");
      if (DA_ULTIMA_MUDANCA.test(t) && !/\b(margem|lucro|precos?|vendas?)\b/.test(t)) return { ...lista("mudancas"), dia: dia.disse ? dia.dia : null, ...(dia.disse && /\bdesde\b/.test(t) ? { desde: true as const } : {}), ...(/\b(quem|alguem)\b/.test(t) ? { quem: true as const } : {}) };
    }
    if (/\bamanha\b/.test(t) && !soltas.length && /\b(faco|fazer|mex\w*|olh\w*|lista|campanhas?|liber\w*)\b/.test(t)) return { ...lista("esperar"), amanha: true };
  }
  const soAMargem = /^(qual (e )?)?((a|minha|nossa) )*(margem|lucro)( agora| atual)?$/.test(t);
  if (!alvos.length && !doProduto && (falaDeAds || noAds || acao === "pausar" || /\bpor onde\b/.test(t)) && soltas.length <= 1 && !/\b(regra|quando)\b/.test(t)) {
    if (soAMargem || /\bquanto (\w+ )?(gast|invest|vend|lucr)\w*/.test(t) || (/\b(ads|publicidade)\b/.test(t) && !acao && /\b(d(eu|a|ando) (de )?(lucro|prejuizo|dinheiro)|val(e|endo) a pena|compens\w*|se pag(a|ando|ou)|rend(e|eu|endo)|gast(a|ou|ando) (muito|demais|pouco))\b/.test(t)) || (!acao && !/\b(faco|fazer|devo)\b/.test(t) && /\bvend(eu|emos|i)\b.*\b(bom|boa|pouco|muito|ruim|normal|bastante)\b/.test(t))) return lista("total");
    // "Qual eu olho primeiro?", "quais eu pauso?", "subo o ROAS de todas?"
    if (/\b(qual|quais|onde|que)\b.*\b(primeiro|comec\w*)\b|\b(urgent\w*|prioridade)\b/.test(t)) return lista("mexer");
    const todas = /\b(tod[ao]s|tudo)\b/.test(t);
    if (acao && acao !== "mexer" && (todas || /\b(quais|qual|que campanhas?|alguma|tem)\b/.test(t))) return { ...lista("mexer"), acao, ...(todas && !/\b(quais|qual)\b/.test(t) ? { todas: true as const } : {}) };
  }

  // "Quanto tempo dura o estoque do boldo?" não é a espera depois de mexer.
  // E "a meia está acabando, o que eu faço?" quer a decisão da campanha, se ela existe.
  const querADecisao = Boolean(doProduto) && /\b(faco|fazer|devo)\b/.test(t) && (alvos.length > 0 || !ctx.campanhas.length);
  // "A meia está acabando?" quer saber se é para tirar da promoção, e não só quantas tem.
  if (doProduto && !acao && !falaDeAds && !querADecisao && (ACABANDO.test(t) || /\bacab(ou|aram)\b/.test(t))) return { assunto: "acabando", produto: doProduto };
  if (doProduto && /\bestoque\b/.test(t) && !acao && !falaDeAds && !querADecisao) return { assunto: "estoque" };

  // Pergunta sobre a regra, sem citar campanha: "quando eu subo o ROAS?".
  // "Qual a margem de um produto novo?" não é a campanha nova que não aparece: essa regra só vale falando de Ads.
  const semAds = !falaDeAds && !/\b(aparec\w*|vend\w*|cliques?|gast\w*|rod\w*)\b/.test(t);
  const daRegra = !alvos.length ? pontuar(pergunta, ctx.regras.filter((x) => !x.definicao && !x.pelaFrase && x.id !== "promocao" && x.id !== "tarifa" && !(doProduto && x.id === "estoque-acabando") && !(semAds && x.id === "nao-aparece" && /\bprodutos? nov/.test(t))).map((x) => ({ ...x }))) : [];
  if (daRegra.length && doDono(daRegra[0].item.pergunta)) return { assunto: "outro" };
  const perguntaDeRegra = /\b(quando|quantos?|regra|como (eu )?(sei|decido|analiso)|o que significa|por que nao|qual (e )?a regra)\b/.test(t);
  if (daRegra.length && daRegra[0].pontos >= 4 && (perguntaDeRegra || daRegra[0].pontos > (daRegra[1]?.pontos ?? 0)) && (daRegra[0].item.id === "vendas-de-ontem" || !/\b(hoje|ontem|caiu|agora|puxou|derrubou|piorou|baixou)\b/.test(t))) return { assunto: "regra", id: daRegra[0].item.id };

  // Margem do dia: fora da aba Ads, ou quando fala do dia e não de campanha. "Quanto vendeu hoje?" também mora nela.
  const daMargem = soAMargem || /\b(margem|lucro|resultado|prejuizo)\b/.test(t) && (dia.disse || /\b(caiu|baixou|puxou|derrubou|piorou|do dia)\b/.test(t));
  const daLoja = !acao && (dia.disse || /\bdo dia\b/.test(t)) && (noAds ? /\b(loja|pedidos?|fatur\w*|vendemos|a gente vend\w*)\b/ : /\b(vend\w*|fatur\w*|lucr\w*|pedidos?|loja|resumo|bo[am]|ruim|como (foi|esta|ta|vai))\b/).test(t);
  if (!falaDeAds && (daMargem || daLoja) && !(noAds && alvos.length)) return { assunto: "margem_do_dia", dia: dia.dia, produto: doProduto };

  if (/\b(estoque|repor|reposicao|quant[oa]s unidades|sobrou|sobraram|acaba\w*|dura\w*|em casa)\b|\bquant[oa]s?( \w+){0,2} (tem|tenho|temos|resta\w*)\b/.test(t) && !acao && !falaDeAds && !querADecisao) return { assunto: "estoque" };

  // O nome da campanha basta. Mas com palavra que eu não conheço ("mudar o título do…") a pergunta pode ser de
  // outra coisa, e aí só é da campanha se falar de Ads ou de uma mudança que só existe lá.
  const daCampanha = !soltas.length || falaDeAds || (acao && acao !== "mexer");
  if (daCampanha && (alvos.length || (!soltas.length && doProduto && ctx.campanhas.length && soUmProduto(pergunta, ctx)))) {
    if (!acao && !falaDeAds && !contouQueFez(pergunta) && doDono()) return { assunto: "outro" };
    // Preço no meio, ou produto que acabou de chegar: a regra da campanha só responde uma parte.
    const base = { assunto: "campanha" as const, alvos, certeza: !soltas.length && !/\bprecos?\b/.test(t) && (Boolean(acao) || !/\bcheg(ou|aram)\b/.test(t)) }, citada = porque ? acaoCitada(t) : null, valor = valorPedido(pergunta);
    if (DA_ULTIMA_MUDANCA.test(t) && !acao) return { ...base, acao: null, jaFez: false, mudou: /\bquem\b/.test(t) ? "quem" : "quando" };
    if (porque && (citada || /\b(esper|mand|confer|aguard)\w*/.test(t))) return { ...base, acao: citada, jaFez: false, porque: true };
    if (contouQueFez(pergunta)) return { ...base, acao: null, jaFez: true, ...(valor ? { valor } : {}), ...(ENGANO.test(t) ? { engano: true as const } : {}) };
    // "Qual ROAS eu ponho?" pede o número, não a permissão.
    const qualNumero = acao === "mexer" && /\b(qual|quanto)\b/.test(t);
    return { ...base, acao: qualNumero ? null : acao, jaFez: false, ...(valor ? { valor } : {}), ...(!acao && !valor && PEDE_NUMEROS.test(t) && !QUANTO_MEXER.test(t) && !/\b(faco|fazer)$/.test(t) ? { numeros: true as const, ...(dia.disse ? { dia: dia.dia } : {}) } : {}) };
  }

  // "Explica melhor" não é pedido das campanhas melhores.
  const depende = !t.split(" ").some((p) => p.length >= 3 && !VAZIAS.has(p) && !DEPENDE.has(p));
  if (depende && !O_QUE_FACO.test(t)) return { assunto: "incompleta" };
  if (!alvos.length && (O_QUE_FACO.test(t) || (falaDeAds ? soltas.length <= 1 : (noAds || DA_LISTA.test(t)) && !soltas.length))) {
    if (/\b(prejuizo|perdendo|negativ\w*|rui(m|ns)|pior(es)?|vermelho)\b/.test(t)) return lista("prejuizo");
    if (/\blucr\w*/.test(t) && !/\bquanto\b/.test(t)) return lista(/\b(quem|qual|quais|campanhas?)\b/.test(t) ? "lucro" : "total");
    if (!dia.disse && /\b(bo(m|ns|as?)|melhor(es)?|lucrand\w*|indo bem)\b/.test(t)) return lista("boas");
    if (/\b(total|quanto (\w+ )?(gast|invest|vend|lucr)\w*)\b/.test(t)) return lista("total");
    if (/\b(esper\w*|aguard\w*)\b/.test(t)) return lista("esperar");
    if (/\b(confer\w*|falar com)\b/.test(t)) return lista("conferir");
    if (/\bnao (mexer|mexo|mexe)\b/.test(t)) return lista("deixar");
    if (acao === "mexer" || /\b(faco|fazer|devo|primeiro|comec\w*|resumo|suger\w*|sugest\w*|analis\w*|faria|(para|pra) (fazer|mexer)|como (esta|estao|ta|tao|foi|vai)|tudo bem|ultimos|dias|campanhas?)\b|^(o )?ads$/.test(t)) return lista(acao === "mexer" ? "mexer" : "tudo");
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
  // "Quando chega?", logo depois de falar de um produto: é o dele.
  if (!p.doProduto && !p.alvos.length && !p.acao && !p.soltas.length && VAI_CHEGAR.test(p.t) && !/\b(promoc\w*|campanhas?|ads)\b/.test(p.t)) {
    const daCampanha = antes.assunto === "campanha" && antes.alvos.length === 1 ? p.campanhas.find((c) => c.id === antes.alvos[0]) : undefined, produto = antes.assunto === "acabando" ? antes.produto : normalizar(daCampanha?.produtos[0] ?? "");
    if (produto) return { assunto: "acabando", produto, chega: true };
  }
  if (antes.assunto === "campanha" && antes.alvos.length && POR_QUE.test(p.t)) return { assunto: "campanha", alvos: antes.alvos, acao: antes.acao, jaFez: false, certeza: true, porque: true };
  if ((antes.assunto === "campanha" || antes.assunto === "lista") && /^(e|mas e|entao e) depois$/.test(p.t)) return { assunto: "regra", id: "esperar" };
  // Uma ação sem dizer de quem, logo depois de falar de uma campanha: é dela.
  if (antes.assunto === "campanha" && antes.alvos.length && !p.alvos.length && !p.doProduto && !p.soltas.length && !/\b(quais|qual|quando|tod[ao]s|campanhas|regra)\b/.test(p.t)) {
    const jaFez = contouQueFez(p.pergunta), valor = valorPedido(p.pergunta);
    if (jaFez || p.acao || valor || /^e (a|o) (verba|orcamento|roas)$/.test(p.t)) return { assunto: "campanha", alvos: antes.alvos, acao: jaFez ? null : p.acao, jaFez, certeza: true, ...(valor ? { valor } : {}) };
  }
  // "E a verba?", "e o Boldo?", "e em outubro?": a mesma pergunta do histórico, de outra coisa.
  if (antes.assunto === "historico" && /^(e|mas e|entao e)\b/.test(p.t)) {
    if (p.alvos.length) return { ...antes, alvos: p.alvos };
    if (!p.soltas.length && !p.doProduto && /^(mas |entao )?e (se )?((eu )?(subir|baixar|cortar|aumentar) )?(o |a |de )?(roas|verba|orcamento|subir|baixar)$/.test(p.t)) return { ...antes, sobre: RE_VERBA.test(p.t) ? "verba" : RE_DESCE.test(p.t) ? "baixar" : "subir" };
  }
  if (!/^(e|mas e|entao e)\b/.test(p.t) || /\b(promoc\w*|ofertas?|campanhas?|ads|roas|verba|orcamento|margem|lucro|prejuizo|estoque|precos?|regra)\b/.test(p.t)) return null;
  switch (antes.assunto) {
    case "promocao":
      if (!p.doProduto && p.preco == null && !p.canal) return null;
      return { assunto: "promocao", produto: p.doProduto || antes.produto, preco: p.preco ?? (p.doProduto ? null : antes.preco), canal: p.canal ?? (p.doProduto ? null : antes.canal), todos: false };
    case "margem_do_dia":
      if (!p.doProduto && !p.dia.disse) return null;
      return { assunto: "margem_do_dia", dia: p.dia.disse ? p.dia.dia : antes.dia, produto: p.doProduto || antes.produto, ...(antes.quem && !p.doProduto ? { quem: antes.quem } : {}) };
    case "estoque": return p.doProduto ? { assunto: "estoque" } : null;
    case "campanha": {
      const mesma = (alvos: string[]): Entendimento => ({ assunto: "campanha", alvos, acao: p.acao ?? antes.acao, jaFez: false, certeza: !p.soltas.length, ...(antes.numeros && !p.acao ? { numeros: true as const } : {}), ...(antes.mudou && !p.acao ? { mudou: antes.mudou } : {}) });
      if (p.alvos.length) return mesma(p.alvos);
      // "E na agência?": as campanhas dos mesmos produtos no outro canal.
      const deles = p.canal && !p.doProduto ? p.campanhas.filter((c) => antes.alvos.includes(c.id)).flatMap((c) => c.produtos) : [];
      const irmas = p.campanhas.filter((c) => c.canal === p.canal && !antes.alvos.includes(c.id) && c.produtos.some((x) => deles.includes(x))).map((c) => c.id);
      return irmas.length ? mesma(irmas) : null;
    }
    default: return null;
  }
}
