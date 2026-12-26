import type { Pergunta } from "./dados-que-faltam";
import { soOlhandoOProduto } from "./nao-se-copia";
import { chaveDaPalavra, mesmasPalavras, PALAVRAS_SOLTAS, palavrasDe, semAcento } from "./palavras";
import { siglaDaUnidade } from "./unidades";

/**
 * Procura cada dado que falta nas fichas que o Dash consegue ler.
 *
 * Só vale o campo que diz a mesma coisa. "Espessura" do tubo não responde a
 * "espessura máxima do encaixe", e o peso do pacote não é o do produto: entra
 * dizendo que é com a embalagem.
 */

export type OrigemDoAchado = "ficha" | "loja" | "catalogo" | "internet" | "parecidos" | "pacote";
export type AtributoLido = { nome: string; valor: string };
export type FonteDeDados = {
  origem: Exclude<OrigemDoAchado, "internet">; nome: string; link?: string; atributos: readonly AtributoLido[];
  /** O mesmo tipo de produto em outra medida: só responde o que não muda com ela. */
  outroTamanho?: boolean;
};
export type DadoAchado = {
  valor: string; origem: OrigemDoAchado;
  /** Veio de outro produto: no texto leva "aprox." e na tela fica marcado. */
  aproximado: boolean;
  /** Onde a pessoa confere. */
  fonte: string; link?: string;
};

const simples = (t: unknown) => semAcento(t).replace(/[^a-z0-9]+/g, " ").trim();
const SEM_VALOR = /^(?:n a|na|nao(?: se aplica| aplicavel| informado| possui)?|outros?|generic[ao]|sem (?:marca|informacao)|nenhum[ao]?|a confirmar)$/;

// ── ler os valores ──────────────────────────────────────────────────────

const br = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const MICRA = /^(?:micras?|microns?|micrometros?|mic|um|µm|μm)$/i;
type Medida = { numero: number; unidade: string };

function lerMedida(valor: string): Medida | null {
  const m = valor.trim().match(/^(?:aprox\.?\s*)?(\d+(?:[.,]\d+)?)\s*([\p{L}µμ"%°]*)\.?$/iu);
  if (!m) return null;
  const unidade = MICRA.test(m[2]) ? "micras" : siglaDaUnidade(m[2]) || m[2].toLowerCase();
  return { numero: Number(m[1].replace(",", ".")), unidade };
}

const EM_CM: Record<string, number> = { mm: 0.1, cm: 1, m: 100 };
/** "12.5 cm" → "12,5 cm". Peso vai na unidade que se fala. */
function escrever(m: Medida): string {
  if (m.unidade === "g" && m.numero >= 1000) return `${br(m.numero / 1000)} kg`;
  if (m.unidade === "kg" && m.numero < 1) return `${br(m.numero * 1000)} g`;
  return `${br(m.numero)}${m.unidade ? ` ${m.unidade === "l" ? "L" : m.unidade}` : ""}`;
}

/**
 * De 10 a 2.000 micras. Fora disso a ficha foi preenchida errada ("Espessura: 16 cm"
 * num plástico). Em embalagem a vácuo o comércio diz "12 micras" pra 0,12 mm, que são 120.
 */
function micrasDe(a: AtributoLido, m: Medida | null, aVacuo: boolean): Medida | null {
  const ditas = m && (m.unidade === "micras" || (!m.unidade && /micr/.test(simples(a.nome)))) ? m.numero * (aVacuo && m.numero <= 30 ? 10 : 1) : 0;
  const numero = ditas || (m ? (EM_CM[m.unidade] ?? 0) * m.numero * 10_000 : 0);
  return numero >= 10 && numero <= 2_000 ? { numero, unidade: "micras" } : null;
}

/** Do mais inteiro pro mais curto: "nylon poli" é um material só. */
const MATERIAIS: readonly [RegExp, string][] = [
  [/\bnylon (?:e )?poli(?:etileno)?\b/, "Nylon e polietileno"], [/\b(?:aco )?inox(?:idavel)?\b/, "Aço inoxidável"], [/\baluminio\b/, "Alumínio"], [/\bsilicone\b/, "Silicone"],
  [/\bpolipropileno\b/, "Polipropileno"], [/\bpolietileno\b/, "Polietileno"], [/\balgodao\b/, "Algodão"], [/\bbambu\b/, "Bambu"], [/\bmadeira\b/, "Madeira"],
  [/\bceramica\b/, "Cerâmica"], [/\bporcelana\b/, "Porcelana"], [/\bvidro\b/, "Vidro"], [/\bacrilico\b/, "Acrílico"], [/\bpvc\b/, "PVC"], [/\bmdf\b/, "MDF"], [/\bcouro\b/, "Couro"],
];

/** O mesmo material dito de outro jeito tem que contar como igual: "Nylon Poli" é nylon e polietileno. */
const materialDe = (v: string): string => { const s = simples(v); return MATERIAIS.find(([re]) => s.match(re)?.[0] === s)?.[1] ?? ""; };

/** O valor de um campo, limpo. Vazio quando a ficha só diz "não se aplica" ou zero. */
export function valorDe(a: AtributoLido, emMicras = false, aVacuo = false): string {
  const v = a.valor.replace(/\s+/g, " ").trim();
  if (!v || v === "-1" || SEM_VALOR.test(simples(v))) return "";
  // Em "12 micras (0,12 mm)" e "Nylon Poli (plástico resistente)", o parêntese só explica.
  const curto = v.replace(/\s*\([^()]*\)$/, ""), lida = lerMedida(curto), m = emMicras ? micrasDe(a, lida, aVacuo) : lida;
  if (emMicras) return m ? escrever(m) : "";
  return m ? (m.numero > 0 ? escrever(m) : "") : (/^(?:materia(?:l|is)|composicao)\b/.test(simples(a.nome)) && materialDe(curto)) || v.slice(0, 110);
}

/** As linhas "Rótulo: valor" de uma descrição, como se fossem ficha. Pergunta e resposta não contam. */
export function linhasComoFicha(texto: unknown): AtributoLido[] {
  return String(texto ?? "").split(/\r?\n/).flatMap((linha) => {
    const m = linha.trim().replace(/^[-•*–—]\s*/, "").match(/^([^:]{3,60}):\s+(.{1,110})$/);
    return m && !/\[|https?:/i.test(m[2]) ? [{ nome: m[1].trim(), valor: m[2].replace(/[.;]$/, "").trim() }] : [];
  });
}

/** O nome também é ficha: "Embalagem Nylon Poli Lisa 0,12mm" diz o material e a espessura. */
export function fichaDoNome(nome: string): AtributoLido[] {
  // "Esponja para panela de inox" não é de inox. "Suporte para papel toalha inox" é.
  let t = simples(nome).replace(/\b(?:para|pra|p|limpa|limpar|polir)(?: (?!de )\w+){0,2} de \w+/g, " ").replace(/\b(?:para|pra|p|limpa|limpar|polir) \w+/g, " ");
  const materiais = MATERIAIS.flatMap(([re, m]) => { const tem = re.test(t); t = t.replace(re, " "); return tem ? [m] : []; });
  const espessura = nome.match(/\b(\d+(?:[.,]\d+)?\s*(?:micras?|microns?|µm|μm))/i)?.[1] ?? nome.match(/\b(0[.,]\d{1,3}\s*mm)\b/i)?.[1];
  return [...(materiais.length === 1 ? [{ nome: "Material", valor: materiais[0] }] : []), ...(espessura ? [{ nome: "Espessura", valor: espessura }] : [])];
}

// ── o mesmo dado com outro nome ─────────────────────────────────────────

const ESPESSURA = /^(?:espessura(?: em micras| em mm)?|micragem|micras)$/, MATERIAL = /^(?:material(?: principal| do produto)?|composicao)$/;
/** A bobina de 30 cm é do mesmo plástico que a de 25. O resto da ficha muda com o tamanho. */
const naoMudaComOTamanho = (p: Pergunta) => p.nomes.some((n) => ESPESSURA.test(simples(n)) || MATERIAL.test(simples(n)));

/** [o que se pergunta, como as fichas chamam]. Inteiro, do começo ao fim: nome parecido não serve. */
const MESMO_DADO: readonly [RegExp, RegExp][] = [
  [ESPESSURA, /^(?:espessura(?: (?:do|da) (?:material|plastico|filme|saco|embalagem|bobina|parede))?|micragem)$/],
  [MATERIAL, /^(?:material(?: principal| do produto| da estrutura| do corpo| do filtro| exterior| da embalagem| da bobina)?|materiais|composicao)$/],
  [/^(?:diametro(?: da boca| da abertura| superior| externo)?|boca)$/, /^diametro(?: da boca| da abertura| superior| externo| maximo)?$/],
  [/^(?:diametro da base|diametro inferior|base)$/, /^diametro(?: da base| inferior| do fundo)$/],
  [/^altura(?: total| do produto)?$/, /^altura(?: total| do produto| maxima)?$/],
  [/^largura(?: total| do produto)?$/, /^largura(?: total| do produto| maxima)?$/],
  [/^(?:comprimento|profundidade)(?: total| do produto)?$/, /^(?:comprimento|profundidade)(?: total| do produto| maxim[ao])?$/],
  [/^peso(?: aprox(?:imado)?| do produto| liquido| unitario)*$/, /^peso(?: aprox(?:imado)?| do produto| liquido| da unidade)*$/],
  [/^(?:capacidade(?: maxima| total)?|ml|xicaras|ml xicaras)$/, /^(?:capacidade(?: em volume| em litros| em xicaras| maxima| total)?|volume(?: da unidade)?|quantidade de xicaras)$/],
  [/^(?:tamanho|numeracao)(?: atendid[ao]| do pe| do calcado| que atende)?$/, /^(?:tamanho|numeracao)(?: atendid[ao]| do pe| do calcado| br| da (?:calcanheira|meia|palmilha|sapatilha))?$/],
  [/^(?:espessura maxima do encaixe|abertura (?:maxima )?do gancho|encaixe maximo)$/, /^(?:abertura(?: maxima)? dos? ganchos?|espessura maxima(?: do encaixe| suportada| da superficie)?|encaixe maximo|espessura do encaixe)$/],
];

const diz = (nomes: readonly string[], campo: string) => nomes.some((n) => mesmasPalavras(n, campo) || MESMO_DADO.some(([pergunta, ficha]) => pergunta.test(simples(n)) && ficha.test(simples(campo))));

// ── medidas em mais de um campo ─────────────────────────────────────────

const LADOS: Record<string, RegExp> = {
  largura: /^largura(?: total| do produto| abert[ao]| maxima)?$/, altura: /^altura(?: total| do produto| abert[ao]| maxima)?$/,
  comprimento: /^(?:comprimento|profundidade)(?: total| do produto| abert[ao]| maxim[ao])?$/,
};
LADOS.profundidade = LADOS.comprimento;
const E_DIMENSAO = /^(?:dimensoes|medidas)(?: abert[ao]s?| do produto| totais| aprox(?:imadas)?)*$/;

function ladoEmCm(atributos: readonly AtributoLido[], lado: string): number | null {
  const a = atributos.find((x) => LADOS[lado]?.test(simples(x.nome))), m = a ? lerMedida(a.valor) : null;
  return m && m.numero > 0 && EM_CM[m.unidade] ? m.numero * EM_CM[m.unidade] : null;
}

/** "73 x 49 cm" a partir de Largura e Profundidade, ou da linha que já diz as medidas. */
function dimensoes(p: Pergunta, atributos: readonly AtributoLido[]): string {
  const pedidas = p.nomes.map((n) => simples(n).split(/ x | por /)).find((partes) => partes.length > 1 && partes.every((l) => LADOS[l]));
  if (!pedidas && !p.nomes.some((n) => E_DIMENSAO.test(simples(n)))) return "";
  const pronta = atributos.find((a) => E_DIMENSAO.test(simples(a.nome.replace(/\(.*\)/, ""))) && (a.valor.match(/\d+(?:[.,]\d+)?/g)?.length ?? 0) === (pedidas?.length ?? a.valor.match(/\d+(?:[.,]\d+)?/g)?.length) && /\dx|\d\s*(?:cm|mm|m)?\s*x\s*\d/i.test(a.valor));
  if (pronta) return pronta.valor;
  const ordem = pedidas ?? ["comprimento", "largura", "altura"], achados = ordem.map((l) => ({ l, cm: ladoEmCm(atributos, l) })), tem = achados.filter((x) => x.cm !== null);
  if (tem.length < 2 || (pedidas && tem.length < pedidas.length)) return "";
  return `${tem.map((x) => br(x.cm!)).join(" x ")} cm${pedidas ? "" : ` (${tem.map((x) => x.l[0].toUpperCase()).join(" x ")})`}`;
}

const PEDE_NUMERACAO = /^numeracao\b/;
const DIZ_NUMERACAO = /^(?:tamanho|numeracao|indicacao|calcado|calca|veste|serve|atende|pes?)\b/;
const pedeNumeracao = (p: Pergunta) => p.nomes.some((n) => PEDE_NUMERACAO.test(simples(n)));

/** "34 ao 40": escrito numa linha só, ou com o menor e o maior em campos separados, como o Mercado Livre guarda. */
function numeracao(p: Pergunta, atributos: readonly AtributoLido[]): string {
  if (!pedeNumeracao(p) && !p.nomes.some((n) => /^tamanho\b/.test(simples(n)))) return "";
  const dePe = (v: unknown) => { const n = Number(v); return n >= 15 && n <= 50 ? n : 0; };
  const faixa = (de: number, ate: number) => (de && ate && de <= ate ? (de === ate ? String(de) : `${de} ao ${ate}`) : "");
  const campo = (re: RegExp) => dePe(atributos.find((a) => re.test(simples(a.nome)))?.valor.match(/\d+/)?.[0]);
  const separados = faixa(campo(/^tamanho minimo d[eo] calcado$/), campo(/^tamanho maximo d[eo] calcado$/));
  if (separados) return separados;
  for (const a of atributos) {
    const m = DIZ_NUMERACAO.test(simples(a.nome)) ? a.valor.match(/\b(\d{2})\s*(?:a|ao|até|-|–|\/)\s*(\d{2})\b(?!\s*(?:cm|mm))/i) : null;
    const lida = m ? faixa(dePe(m[1]), dePe(m[2])) : "";
    if (lida) return lida;
  }
  return "";
}

function responder(p: Pergunta, fonte: FonteDeDados): string {
  const atributos = [...fonte.atributos, ...fichaDoNome(fonte.nome)];
  const varias = dimensoes(p, atributos) || numeracao(p, atributos);
  // "Tamanho: Único" não diz que numeração atende.
  if (varias || pedeNumeracao(p)) return varias;
  const emMicras = p.nomes.some((n) => /\bmicras?\b|\bmicragem\b/.test(simples(n))), aVacuo = /\bvacuo\b/.test(simples(fonte.nome));
  for (const a of atributos) { const v = diz(p.nomes, a.nome) ? valorDe(a, emMicras, aVacuo) : ""; if (v) return v; }
  return "";
}

// ── produtos parecidos ──────────────────────────────────────────────────

/** Medida e quantidade não dizem que produto é. */
const NAO_DIZ_O_PRODUTO = /^(?:un|unds?|unid|unidades?|cm|mm|mts?|metros?|kg|ml|kit|pack|par|pares|pecas?|pcs?)$/;
const cheias = (t: string) => new Set(palavrasDe(t).filter((p) => { const s = semAcento(p); return !/\d/.test(p) && p.length > 1 && !PALAVRAS_SOLTAS.has(s) && !NAO_DIZ_O_PRODUTO.test(s); }).map(chaveDaPalavra).filter(Boolean));
const medidas = (t: string) => [...semAcento(t).matchAll(/(\d+(?:[.,]\d+)?)\s*(cm|mm|metros?|mts?|m|litros?|l|ml|kg|g|w|v)?(?![a-z])/g)].map((m) => ({ n: Number(m[1].replace(",", ".")), u: m[2] ? siglaDaUnidade(m[2]) || m[2] : "" }));

/** Quantas palavras de verdade os dois nomes dividem. */
export const emComum = (a: string, b: string): number => { const x = cheias(a); return [...cheias(b)].filter((p) => x.has(p)).length; };

/** Embalagem lisa é pra seladora de câmara, e a gofrada é pra doméstica: o resto do nome é igual e o produto é outro. */
const OPOSTOS: readonly [RegExp, RegExp][] = [[/\blis[ao]s?\b/, /\b(?:gofrad[ao]s?|ranhuras?|ranhurad[ao]s?|estriad[ao]s?|texturizad[ao]s?)\b/]];
function seContradizem(a: string, b: string): boolean {
  const [x, y] = [simples(a), simples(b)], so = (t: string, sim: RegExp, nao: RegExp) => sim.test(t) && !nao.test(t);
  return OPOSTOS.some(([p, q]) => (so(x, p, q) && so(y, q, p)) || (so(x, q, p) && so(y, p, q)));
}

/** É o mesmo tipo de produto, de qualquer tamanho? */
export function mesmoTipo(titulo: string, nome: string): boolean {
  const comuns = emComum(titulo, nome);
  // "Garrafa Térmica 500ml" só tem duas palavras que dizem o produto: as duas têm que estar lá.
  return comuns >= Math.max(2, Math.min(3, cheias(titulo).size)) && comuns >= cheias(nome).size / 2 && !seContradizem(titulo, nome);
}
/** É o mesmo produto, vendido por outra loja? O número no nome manda: coador 103 não é o 104. */
export function ehParecido(titulo: string, nome: string): boolean {
  const deles = medidas(nome);
  return mesmoTipo(titulo, nome) && medidas(titulo).every((x) => deles.some((y) => x.n === y.n && (x.u === y.u || !x.u || !y.u)));
}

/** Dois valores com a mesma chave dizem a mesma coisa: "250 mm" e "25 cm". */
export const chaveDoValor = (v: string) => { const m = lerMedida(v); return m ? (EM_CM[m.unidade] ? `${br(m.numero * EM_CM[m.unidade])}cm` : `${br(m.numero)}${m.unidade}`) : palavrasDe(v).map((p) => chaveDaPalavra(p) || semAcento(p)).sort().join(" "); };

/**
 * O que a maioria diz. Um concorrente sozinho pode ter errado; dois dizendo o mesmo,
 * dificilmente. Se cada um diz uma coisa (1 g, 100 g, 320 g), ou se dois concordam e
 * cinco não, nenhum serve.
 */
function maisComum(lista: readonly { valor: string; fonte: FonteDeDados }[]): DadoAchado | null {
  const grupos = new Map<string, { valor: string; fonte: FonteDeDados }[]>();
  for (const x of lista) { const k = chaveDoValor(x.valor); grupos.set(k, [...(grupos.get(k) ?? []), x]); }
  const [maior] = [...grupos.values()].sort((a, b) => b.length - a.length);
  if (!maior || maior.length * 2 <= lista.length) return null;
  const [{ valor, fonte }] = maior;
  return { valor, origem: "parecidos", aproximado: true, fonte: maior.length > 1 ? `${maior.length < lista.length ? `${maior.length} de ${lista.length}` : maior.length} produtos parecidos` : fonte.nome, ...(fonte.link ? { link: fonte.link } : {}) };
}

const PEDE_PESO = /^peso\b/;
const emGramas = (v: string): number => { const m = lerMedida(v); return m && (m.unidade === "g" || m.unidade === "kg") ? m.numero * (m.unidade === "kg" ? 1000 : 1) : 0; };
/** Um kit pesa por todos os que vêm nele. */
export const ehKit = (f: Pick<FonteDeDados, "nome" | "atributos">) => /^kit\b|\b(?:[2-9]|\d{2,}) (?:pares|pecas|pcs?|un|unds?|unid|unidades)\b/.test(simples(f.nome)) || f.atributos.some((a) => simples(a.nome) === "formato de venda" && /^(?:kit|pack|pacote)$/.test(simples(a.valor)));

/** Do que é o próprio produto pro que só se parece com ele. */
const DO_PRODUTO = ["ficha", "loja", "catalogo"] as const;

export function acharDados(perguntas: readonly Pergunta[], fontes: readonly FonteDeDados[]): (DadoAchado | null)[] {
  const pacote = fontes.find((f) => f.origem === "pacote"), doPacote = emGramas(pacote?.atributos[0]?.valor ?? ""), somosKit = fontes.some((f) => f.origem === "ficha" && ehKit(f));
  /** O produto não pesa mais que o próprio pacote, nem quase nada: há quem cadastre 0,5 g só pra passar. */
  const pesoCabe = (valor: string, fonte: FonteDeDados) => (somosKit || !ehKit(fonte)) && emGramas(valor) >= (doPacote ? doPacote / 5 : 2) && (!doPacote || emGramas(valor) <= doPacote);
  return perguntas.map((p) => {
    const pedePeso = p.nomes.some((n) => PEDE_PESO.test(simples(n)));
    for (const origem of DO_PRODUTO) for (const f of fontes.filter((x) => x.origem === origem)) {
      const valor = responder(p, f);
      if (valor) return { valor, origem, aproximado: false, fonte: f.nome, ...(f.link ? { link: f.link } : {}) };
    }
    const deParecidos = (soOlhandoOProduto(p) ? [] : fontes).filter((f) => f.origem === "parecidos" && (!f.outroTamanho || naoMudaComOTamanho(p))).flatMap((fonte) => { const valor = responder(p, fonte); return valor && (!pedePeso || pesoCabe(valor, fonte)) ? [{ valor, fonte }] : []; });
    const parecido = maisComum(deParecidos.filter((x) => !x.fonte.outroTamanho)) ?? maisComum(deParecidos);
    if (parecido) return parecido;
    const peso = pacote ? responder(p, pacote) : "";
    return peso ? { valor: `${peso} com a embalagem`, origem: "pacote" as const, aproximado: true, fonte: pacote!.nome } : null;
  });
}

const VARIOS = /^\d+ (?:de \d+ )?produtos/;
/** Um parecido sozinho, ou o peso do pacote: serve enquanto não aparece coisa melhor. */
export const ehPalpite = (d: DadoAchado): boolean => d.origem === "pacote" || (d.origem === "parecidos" && !VARIOS.test(d.fonte));

/** De onde veio, dito pra quem vai conferir. */
export function origemEmPalavras(d: DadoAchado): string {
  if (d.origem === "ficha") return "Da ficha deste anúncio";
  if (d.origem === "loja") return `De outro anúncio seu: ${d.fonte}`;
  if (d.origem === "catalogo") return "Do catálogo do Mercado Livre";
  if (d.origem === "pacote") return "O peso do pacote cadastrado no anúncio";
  if (d.origem === "internet") return `${d.aproximado ? "De um produto parecido" : "Do mesmo produto"}, ${/(?:^|\.)mercadolivre\.com/.test(d.fonte) ? "no Mercado Livre" : `em ${d.fonte}`}`;
  return VARIOS.test(d.fonte) ? `Igual em ${d.fonte} no Mercado Livre` : `De um produto parecido: ${d.fonte}`;
}

// ── o que fica guardado ─────────────────────────────────────────────────

/** Sobe quando o jeito de procurar muda: o que foi achado com o de antes é procurado de novo. */
export const REGRA_DA_BUSCA = 6;
const TRES_DIAS = 3 * 24 * 3600_000;

/** Guardado por texto: abrir o mesmo anúncio de novo não procura outra vez. `dados` segue a ordem das perguntas. */
export type DadosDaDescricao = {
  em: number; por: string; dados: (DadoAchado | null)[]; fontes: FonteDeDados[];
  /** Os nomes que a busca do ML trouxe, servindo ou não. É por eles que se vê por que um dado não apareceu. */
  vistos: string[];
  /** Quando a internet já foi pesquisada, pela IA ou pelo ChatGPT. */
  pesquisado: number;
  regra: number;
};
export const semDados = (perguntas: number, por: string, em: number): DadosDaDescricao => ({ em, por, dados: Array.from({ length: perguntas }, () => null), fontes: [], vistos: [], pesquisado: 0, regra: REGRA_DA_BUSCA });

/**
 * O que está guardado ainda serve? O que veio da internet, sempre: custou crédito
 * ou o trabalho de alguém. O resto, se faltou dado, é procurado de novo depois de
 * três dias, porque a ficha pode ter sido preenchida no Mercado Livre.
 */
export const aindaVale = (d: DadosDaDescricao, agora: number): boolean => d.pesquisado > 0 || (d.regra === REGRA_DA_BUSCA && (d.dados.every(Boolean) || agora - d.em < TRES_DIAS));

const ORIGENS: ReadonlySet<string> = new Set<OrigemDoAchado>(["ficha", "loja", "catalogo", "internet", "parecidos", "pacote"]);
const texto = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const registro = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const lista = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
/** Só endereço de site: o link vai pra tela, e parte dele vem de fora. */
export const linkSeguro = (v: unknown): string => { const l = texto(v, 600); return /^https:\/\/[^\s"'<>]+$/i.test(l) ? l : ""; };

/** O resultado de uma busca muda a toda hora e não é a página de produto nenhum: não serve de fonte. */
export function ehPaginaDeBusca(link: string): boolean {
  try {
    const { hostname, pathname } = new URL(link);
    return /^lista\.|(?:^|\.)(?:google|bing|duckduckgo)\./i.test(hostname) || /^\/s(?:\/|$)|\/(?:search|busca|buscar|pesquisa)(?:\/|$)/i.test(pathname);
  } catch { return true; }
}

function lerDado(v: unknown): DadoAchado | null {
  const b = registro(v), valor = texto(b.valor, 120), origem = String(b.origem), link = linkSeguro(b.link);
  if (origem === "internet" && link && ehPaginaDeBusca(link)) return null;
  return valor && ORIGENS.has(origem) ? { valor, origem: origem as OrigemDoAchado, aproximado: b.aproximado === true, fonte: texto(b.fonte, 160), ...(link ? { link } : {}) } : null;
}

export function lerDadosDaDescricao(bruto: unknown, perguntas: number): DadosDaDescricao | null {
  const b = registro(bruto), dados = lista(b.dados);
  if (!(Number(b.em) > 0) || dados.length !== perguntas) return null;
  const fontes = lista(b.fontes).flatMap((f): FonteDeDados[] => {
    const x = registro(f), origem = String(x.origem), link = linkSeguro(x.link);
    return ORIGENS.has(origem) && origem !== "internet" ? [{ origem: origem as FonteDeDados["origem"], nome: texto(x.nome, 160), ...(link ? { link } : {}), ...(x.outroTamanho === true ? { outroTamanho: true } : {}), atributos: lista(x.atributos).map((a) => ({ nome: texto(registro(a).nome, 80), valor: texto(registro(a).valor, 160) })) }] : [];
  });
  return { em: Number(b.em), por: texto(b.por, 120), dados: dados.map(lerDado), fontes, vistos: lista(b.vistos).map((x) => texto(x, 160)).filter(Boolean), pesquisado: Number(b.pesquisado) || 0, regra: Number(b.regra) || 1 };
}

/** O que a pesquisa trouxe entra onde faltava ou onde só havia palpite. O que é do próprio produto não é trocado por coisa de fora. */
export function juntarPesquisa(tem: readonly (DadoAchado | null)[], novos: readonly (DadoAchado | null)[]): (DadoAchado | null)[] {
  return tem.map((t, i) => { const n = novos[i] ?? null; return !t || (n && (ehPalpite(t) || (t.aproximado && !n.aproximado))) ? n ?? t : t; });
}
