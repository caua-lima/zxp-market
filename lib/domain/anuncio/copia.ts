import type { DadoDoProduto } from "./dados";
import { IMAGENS, type RoteiroDaImagem } from "./imagens";
import type { PedidoDeMudanca } from "./juntar";
import { chaveDaPalavra, PALAVRAS_SOLTAS, semAcento } from "./palavras";
import type { Rascunho } from "./rascunho";

/**
 * Anúncio duplicado pra outra cor ou sabor.
 *
 * Os textos vêm prontos do primeiro, e é aí que mora o perigo: "Varal Branco"
 * continua escrito no anúncio do azul. A cópia lembra o que era do original.
 * Enquanto a palavra antiga aparecer em algum texto e a resposta nova for
 * outra, o Dash mostra onde está e troca tudo de uma vez.
 */

export type Copia = { de: string; titulo: string; antes: { nome: string; valor: string }[] };

const linha = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function lerCopia(v: unknown): Copia | null {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (!linha(b.de, 120)) return null;
  const antes = (Array.isArray(b.antes) ? (b.antes as Record<string, unknown>[]) : []).map((a) => ({ nome: linha(a?.nome, 60), valor: linha(a?.valor, 120) })).filter((a) => a.nome && a.valor).slice(0, 10);
  return { de: linha(b.de, 120), titulo: linha(b.titulo, 200), antes };
}

/** O dado que costuma ser a diferença entre dois anúncios da mesma família. */
export const mudaNaVariacao = (d: Pick<DadoDoProduto, "nome" | "atributo">): boolean =>
  /\b(?:cor|sabor|tamanho|voltagem|fragrancia|aroma|estampa|modelo)\b/.test(semAcento(d.nome)) || /^(?:COLOR|MAIN_COLOR|FLAVOR|SIZE|VOLTAGE)$/.test(d.atributo ?? "");

// ── achar e trocar a palavra ────────────────────────────────────────────

/** Cor que muda de final: "estrutura branca", "ganchos brancos". */
const DOIS_GENEROS: ReadonlySet<string> = new Set(["branc", "pret", "vermelh", "amarel", "rox", "dourad", "pratead", "rosad", "clar", "escur", "fosc", "colorid", "estampad", "listrad", "cromad"]);
const PLURAL: Record<string, string> = { azul: "azuis", verde: "verdes", marrom: "marrons" };

const chaveDe = (palavra: string) => { const k = chaveDaPalavra(palavra), raiz = k.slice(0, -1); return /[oa]$/.test(k) && DOIS_GENEROS.has(raiz) ? raiz : k; };

type Pedaco = { texto: string; chave: string; de: number; ate: number };
/** "500ml" e "500 ml" viram os mesmos dois pedaços. */
const pedacos = (texto: string): Pedaco[] => [...texto.matchAll(/\d+(?:[.,]\d+)*|\p{L}+/gu)].map((m) => ({ texto: m[0], chave: chaveDe(m[0]), de: m.index, ate: m.index + m[0].length }));
const chaves = (texto: string) => new Set(pedacos(texto).filter((p) => !PALAVRAS_SOLTAS.has(semAcento(p.texto))).map((p) => p.chave));

/** "varal de janela branco" fala do produto; "janela com grade branca", não. `produto` são as chaves do nome, na ordem. */
function ehDoProduto(antes: readonly Pedaco[], produto: readonly string[]): boolean {
  for (let i = antes.length - 1; i >= 0; i--) {
    if (antes[i].chave === produto[0]) return true;
    if (!produto.includes(antes[i].chave)) return false;
  }
  return false;
}

/** Onde o valor aparece inteiro. Na cena de uma imagem (`produto`), só quando é o produto que tem aquela cor. */
function achar(texto: string, valor: string, produto?: readonly string[]): { antes: Pedaco[]; trecho: Pedaco[] }[] {
  const alvo = pedacos(valor), tem = pedacos(texto), saida: { antes: Pedaco[]; trecho: Pedaco[] }[] = [];
  for (let i = 0; alvo.length && i + alvo.length <= tem.length; i++) {
    const trecho = tem.slice(i, i + alvo.length), antes = tem.slice(0, i);
    const igual = trecho.every((p, k) => p.chave === alvo[k].chave && (k === 0 || /^[\s/-]*$/.test(texto.slice(trecho[k - 1].ate, p.de))));
    if (igual && (!produto || ehDoProduto(antes, produto))) { saida.push({ antes, trecho }); i += alvo.length - 1; }
  }
  return saida;
}

/** A palavra nova no lugar da velha, no mesmo gênero, número e caixa: "brancas" → "pretas", "BRANCO" → "AZUL". */
function noMesmoJeito(para: string, velho: string, ultimo: Pedaco, anterior: Pedaco | undefined): string {
  let novo = para;
  if (pedacos(para).length === 1 && !/\d/.test(para)) {
    const feminino = DOIS_GENEROS.has(ultimo.chave) ? /as?$/i.test(ultimo.texto) : /(?:a|as|cao|coes|dade|cor|cores)$/.test(semAcento(anterior?.texto));
    const muda = DOIS_GENEROS.has(chaveDe(para)), plural = /s$/i.test(ultimo.texto) && !/s$/i.test(para);
    if (muda) novo = novo.replace(/[oa]$/i, feminino ? "a" : "o") + (plural ? "s" : "");
    else if (plural) novo = PLURAL[semAcento(para)] ?? novo;
  }
  if (velho === velho.toUpperCase() && velho !== velho.toLowerCase()) return novo.toUpperCase();
  return /^\p{Ll}/u.test(velho) ? novo.toLowerCase() : /^\p{Lu}/u.test(velho) ? novo[0].toUpperCase() + novo.slice(1) : novo;
}

function trocar(texto: string, de: string, para: string, produto?: readonly string[]): string {
  let saida = "", ate = 0;
  for (const { antes, trecho } of achar(texto, de, produto)) {
    const fim = trecho[trecho.length - 1];
    saida += texto.slice(ate, trecho[0].de) + noMesmoJeito(para, texto.slice(trecho[0].de, fim.ate), fim, antes.at(-1));
    ate = fim.ate;
  }
  return saida + texto.slice(ate);
}

// ── no anúncio ──────────────────────────────────────────────────────────

/** `para` vazio: não há por que palavra trocar, só dá pra conferir. `leve`: só um pedaço do valor antigo. */
export type Sobra = { nome: string; de: string; para: string; onde: string[]; trecho: string; leve: boolean };

const doRoteiro = (r: RoteiroDaImagem) => [r.titulo, r.subtitulo, ...r.itens];

function lugares(r: Rascunho): { onde: string; textos: string[]; cena?: string }[] {
  const d = r.descricao;
  return [
    { onde: "no título", textos: [r.titulo, r.titulo2] },
    { onde: "no campo Modelo", textos: [r.modeloLivre || r.palavras.join(" ")] },
    { onde: "na descrição", textos: r.descricaoLivre ? [r.descricaoLivre] : d ? [d.abertura, d.apresentacao, ...d.beneficios, ...d.comoUsar, ...d.perguntas.flatMap((q) => [q.p, q.r]), d.fechamento, d.chamada] : [] },
    { onde: "no que vem na caixa", textos: r.acompanha },
    ...IMAGENS.map((i) => ({ onde: `na imagem ${i.n}`, textos: doRoteiro(r.imagens[i.n].roteiro), cena: r.imagens[i.n].roteiro.cena })),
  ];
}

export function sobrasDaCopia(r: Rascunho): Sobra[] {
  if (!r.copia?.antes.length) return [];
  const todos = lugares(r), produto = pedacos(r.produto.nome).map((p) => p.chave);
  const procurar = (valor: string) => {
    const achados = todos.flatMap((l) => {
      const t = [...l.textos.map((texto) => ({ texto, vez: achar(texto, valor)[0] })), { texto: l.cena ?? "", vez: achar(l.cena ?? "", valor, produto)[0] }].find((x) => x.vez);
      return t ? [{ onde: l.onde, trecho: t.texto.slice((t.vez.antes.at(-2) ?? t.vez.antes.at(-1) ?? t.vez.trecho[0]).de, t.vez.trecho[t.vez.trecho.length - 1].ate) }] : [];
    });
    // O exemplo mostrado é de uma frase, se houver: no campo Modelo as palavras são soltas.
    return achados.length ? { onde: achados.map((a) => a.onde), trecho: (achados.find((a) => a.onde !== "no campo Modelo") ?? achados[0]).trecho } : null;
  };
  return r.copia.antes.flatMap(({ nome, valor }): Sobra[] => {
    const atual = r.dados.find((d) => d.nome === nome);
    if (atual?.situacao === "a_confirmar") return []; // a Ficha ainda está perguntando
    const para = atual?.situacao === "confirmado" ? atual.valor : "", novas = chaves(para);
    const saiu = [...chaves(valor)].filter((k) => !novas.has(k));
    if (!saiu.length) return []; // "Menta" virou "Menta Limão": o texto antigo continua verdade
    const inteiro = procurar(valor);
    if (inteiro) return [{ nome, de: valor, para, leve: false, ...inteiro }];
    // "Menta Limão" já foi trocado, mas ficou um "refrescância da menta".
    return pedacos(valor).length < 2 ? [] : pedacos(valor).filter((p) => p.texto.length >= 4 && saiu.includes(p.chave)).flatMap((p) => { const solto = procurar(p.texto); return solto ? [{ nome, de: p.texto, para: "", leve: true, ...solto }] : []; });
  });
}

/** Troca a palavra antiga em todos os textos do anúncio, inclusive no roteiro das imagens. */
export function trocarSobra(r: Rascunho, s: Pick<Sobra, "de" | "para">): PedidoDeMudanca {
  const t = (texto: string) => trocar(texto, s.de, s.para), produto = pedacos(r.produto.nome).map((p) => p.chave), novas = chaves(s.para);
  const saiu = new Set([...chaves(s.de)].filter((k) => !novas.has(k)));
  let entrou = false;
  // As palavras de busca são soltas: sai tudo que era do antigo e entra o novo no lugar.
  const palavras = r.palavras.flatMap((p) => {
    if (!pedacos(p).some((x) => saiu.has(x.chave))) return [p];
    if (entrou) return [];
    entrou = true;
    return s.para.toLowerCase().split(/\s+/).filter((x) => x && !PALAVRAS_SOLTAS.has(semAcento(x)));
  });
  const d = r.descricao;
  return {
    titulo: t(r.titulo), titulo2: t(r.titulo2), titulos: r.titulos.map(t), palavras, modeloLivre: t(r.modeloLivre), descricaoLivre: t(r.descricaoLivre), acompanha: r.acompanha.map(t),
    ...(d ? { descricao: { abertura: t(d.abertura), apresentacao: t(d.apresentacao), beneficios: d.beneficios.map(t), comoUsar: d.comoUsar.map(t), perguntas: d.perguntas.map((q) => ({ p: t(q.p), r: t(q.r) })), fechamento: t(d.fechamento), chamada: t(d.chamada) } } : {}),
    roteiros: Object.fromEntries(IMAGENS.map((i) => { const x = r.imagens[i.n].roteiro; return [i.n, { titulo: t(x.titulo), subtitulo: t(x.subtitulo), itens: x.itens.map(t), cena: trocar(x.cena, s.de, s.para, produto) }]; })),
  };
}

/** "Está certo": a palavra pode ficar, e não é mais cobrada. */
export const aceitarSobra = (copia: Copia, s: Pick<Sobra, "nome">): Copia => ({ ...copia, antes: copia.antes.filter((a) => a.nome !== s.nome) });

/**
 * Título e dados iguais aos do original: o ML trata os dois como um produto só,
 * com um estoque só. Quem duplicou queria outra cor.
 */
export function igualAoOriginal(r: Rascunho): boolean {
  if (!r.copia || !r.titulo || semAcento(r.titulo) !== semAcento(r.copia.titulo)) return false;
  const mudam = r.dados.filter((d) => d.situacao === "confirmado" && mudaNaVariacao(d));
  return !r.dados.some((d) => d.situacao === "a_confirmar" && mudaNaVariacao(d)) && mudam.every((d) => r.copia!.antes.some((a) => a.nome === d.nome && semAcento(a.valor) === semAcento(d.valor)));
}
