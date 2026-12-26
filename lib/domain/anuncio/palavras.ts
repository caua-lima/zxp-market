/**
 * Palavras do anúncio: comparar sem acento, maiúscula nem plural.
 *
 * O campo "Modelo" só pode levar palavra que NÃO está no título, "sem
 * diferenciar maiúsculas, acentos, singular ou plural" (regra do dono). Pra
 * isso "Varais" e "varal" precisam ser a mesma palavra aqui dentro.
 *
 * A chave não é uma palavra de verdade ("fácil" vira "facel"): serve só pra
 * comparar. O que importa é que singular e plural caiam na MESMA chave.
 *
 * Puro, sem imports.
 */

export function semAcento(t: unknown): string {
  return String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Uma etapa da redução; aplicada até parar de mudar. */
const REDUCOES: [RegExp, string][] = [
  [/(?:oes|aes|aos)$/, "ao"],        // balões, pães, mãos
  [/ais$/, "al"],                     // varais
  [/eis$/, "el"],                     // papéis, fáceis
  [/ois$/, "ol"],                     // lençóis
  [/uis$/, "ul"],                     // azuis
  [/([^aeiou])is$/, "$1el"],          // infantis, barris
  [/il$/, "el"],                      // fácil, barril: a mesma chave do plural
  [/ns$/, "m"],                       // homens
  [/([rzsn])es$/, "$1"],              // flores, luzes, gases
  [/([rzsn])e$/, "$1"],               // base, telefone: a mesma chave do plural
  [/s$/, ""],                         // roupas
];

/** Plural que a regra geral erraria. */
const IRREGULARES: Record<string, string> = { pais: "pai", maes: "mae" };

export function chaveDaPalavra(palavra: unknown): string {
  let p = semAcento(palavra).replace(/[^a-z0-9]/g, "");
  if (IRREGULARES[p]) return IRREGULARES[p];
  // Com número ("127v", "a4") não há plural a tirar.
  if (/\d/.test(p)) return p;
  for (let volta = 0; volta < 4 && p.length >= 4; volta++) {
    const regra = REDUCOES.find(([re]) => re.test(p));
    if (!regra) break;
    p = p.replace(regra[0], regra[1]);
  }
  return p;
}

/** As palavras de um texto, na ordem, como foram escritas (sem pontuação). */
export function palavrasDe(texto: unknown): string[] {
  return String(texto ?? "").match(/[\p{L}\p{N}]+(?:[.,]\d+[\p{L}\p{N}]*)?/gu) ?? [];
}

export function chavesDe(texto: unknown): Set<string> {
  return new Set(palavrasDe(texto).map(chaveDaPalavra).filter(Boolean));
}

/** Artigos, preposições e afins: sozinhos não ajudam ninguém a achar o produto. */
export const PALAVRAS_SOLTAS: ReadonlySet<string> = new Set([
  "a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "da", "do", "das", "dos", "d", "e", "ou", "em", "no", "na", "nos", "nas",
  "por", "pelo", "pela", "pelos", "pelas", "para", "pra", "pro", "pras", "pros", "com", "sem", "sob", "sobre", "ate", "ao", "aos",
  "que", "se", "seu", "sua", "seus", "suas", "mais", "menos", "muito", "muita", "tudo", "todo", "toda", "todos", "todas", "este", "esta",
  "esse", "essa", "isso", "como", "quando", "onde", "ideal", "cada", "entre", "nao", "sim", "ja", "the", "and", "for", "with",
]);

/**
 * Palavra de promoção, frete, parcela ou estoque. No título o ML modera
 * ("não está permitido mencionar a palavra estoque"); no campo Modelo é ruído.
 */
export const PALAVRAS_DE_PROMOCAO: ReadonlySet<string> = new Set([
  "promocao", "promo", "oferta", "desconto", "liquidacao", "queima", "imperdivel", "barato", "barata", "frete", "gratis", "brinde",
  "parcelado", "parcelada", "parcela", "juro", "cupom", "estoque", "melhor", "blackfriday",
].map(chaveDaPalavra));

/** Os dois textos dizem as mesmas palavras, sem contar ordem, acento, plural e artigo? */
export function mesmasPalavras(a: unknown, b: unknown): boolean {
  const chaves = (t: unknown) => new Set(palavrasDe(t).filter((p) => !PALAVRAS_SOLTAS.has(semAcento(p))).map(chaveDaPalavra).filter(Boolean));
  const x = chaves(a), y = chaves(b);
  return x.size > 0 && x.size === y.size && [...x].every((k) => y.has(k));
}
