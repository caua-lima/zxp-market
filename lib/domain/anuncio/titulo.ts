import { avisa, bloqueia, type Achado } from "./achado";
import { chaveDaPalavra, palavrasDe, PALAVRAS_DE_PROMOCAO, PALAVRAS_SOLTAS, semAcento } from "./palavras";
import { avisoDeSaude } from "./saude";

/**
 * O título do anúncio.
 *
 * As regras são as do ML (documentação de publicação): produto + atributos +
 * marca, sem pontuação, sem frete, promoção ou condição, sem a palavra
 * "estoque" (modera), no limite de letras da categoria.
 *
 * No modelo novo do ML (User Products) este texto vai como `family_name` e o ML
 * monta o título final a partir dele, somando a variação ("Azul", "110V").
 */

export const LIMITE_TITULO = 60;
/** Abaixo disso sobra espaço que podia ter palavra de busca. */
const TITULO_CURTO = 40;

/** Condição do produto: o ML mostra sozinho, e pede pra não repetir no título. */
const CONDICAO = new Set(["novo", "nova", "usado", "usada", "seminovo", "seminova", "recondicionado", "recondicionada", "lacrado", "lacrada"].map(chaveDaPalavra));

/** Tira pontuação e símbolo, que o ML pede pra não usar. Vírgula de "1,5L" e hífen de "anti-queda" ficam. */
export function limparTitulo(titulo: unknown): string {
  return String(titulo ?? "")
    .normalize("NFC")
    .replace(/(\d)[.,](?=\d)/g, "$1\u0001")
    .replace(/(\p{L})-(?=\p{L})/gu, "$1\u0002")
    .replace(/[^\p{L}\p{N}%\u0001\u0002 ]+/gu, " ")
    .replace(/\u0001/g, ",").replace(/\u0002/g, "-")
    .replace(/\s+/g, " ").trim();
}

export function conferirTitulo(titulo: unknown, opcoes: { limite?: number } = {}): Achado[] {
  const limite = opcoes.limite && opcoes.limite > 0 ? opcoes.limite : LIMITE_TITULO;
  const t = String(titulo ?? "").trim();
  if (!t) return [bloqueia("titulo_vazio", "Escreva o título do anúncio.")];
  const achados: Achado[] = [];

  if (t.length > limite) achados.push(bloqueia("titulo_longo", `O título tem ${t.length} letras e esta categoria aceita ${limite}. Tire ${t.length - limite}.`));

  const palavras = palavrasDe(t);
  const promo = palavras.filter((p) => PALAVRAS_DE_PROMOCAO.has(chaveDaPalavra(p)));
  if (promo.length) achados.push(bloqueia("titulo_promocional", `Tire "${promo.join('", "')}": o Mercado Livre não aceita promoção, frete ou estoque no título.`, promo[0]));
  if (/\bsem juros\b|\b\d{1,2}x\s+(?:sem|de)\b/.test(semAcento(t)) && !promo.length) achados.push(bloqueia("titulo_parcela", "Tire o parcelamento do título: o Mercado Livre mostra sozinho."));

  const saude = avisoDeSaude(t);
  if (saude) achados.push(avisa("titulo_saude", saude.recado, saude.trecho));

  const condicao = palavras.filter((p) => CONDICAO.has(chaveDaPalavra(p)));
  if (condicao.length) achados.push(avisa("titulo_condicao", `"${condicao[0]}" não precisa estar no título: a condição do produto já aparece no anúncio.`, condicao[0]));

  if (limparTitulo(t) !== t.replace(/\s+/g, " ")) achados.push(avisa("titulo_simbolo", "O Mercado Livre pede título sem pontuação nem símbolos."));

  const vistas = new Map<string, string>();
  for (const p of palavras) {
    const chave = chaveDaPalavra(p);
    if (!chave || PALAVRAS_SOLTAS.has(semAcento(p))) continue;
    if (vistas.has(chave)) { achados.push(avisa("titulo_repete", `"${p}" repete "${vistas.get(chave)}". Troque por outra palavra que o comprador procura.`, p)); break; }
    vistas.set(chave, p);
  }

  const letras = t.replace(/[^\p{L}]/gu, "");
  if (letras.length > 12 && letras === letras.toUpperCase()) achados.push(avisa("titulo_maiusculas", "Título todo em maiúsculas fica difícil de ler. Use só a primeira letra."));
  if (t.length < TITULO_CURTO && limite >= LIMITE_TITULO) achados.push(avisa("titulo_curto", `Cabem mais ${limite - t.length} letras: some um uso, material ou medida que o comprador procura.`));
  return achados;
}

/**
 * As opções da IA na ordem de uso: primeiro as que passam sem bloqueio. Nenhuma
 * é cortada pra caber — título cortado no meio perde o sentido.
 */
export function ordenarOpcoes(opcoes: readonly unknown[], limite = LIMITE_TITULO): string[] {
  const limpas = [...new Set(opcoes.map(limparTitulo).filter(Boolean))];
  const boa = (t: string) => !conferirTitulo(t, { limite }).some((a) => a.nivel === "bloqueia");
  return [...limpas.filter(boa), ...limpas.filter((t) => !boa(t))];
}
