import { avisa, bloqueia, type Achado } from "./achado";
import { chaveDaPalavra, chavesDe, palavrasDe, PALAVRAS_DE_PROMOCAO, PALAVRAS_SOLTAS, semAcento } from "./palavras";
import { avisoDeSaude } from "./saude";

/**
 * O campo "Modelo" da ficha: palavras de busca que não couberam no título.
 *
 * A IA só SUGERE palavras, em ordem de importância. Quem monta o texto é este
 * módulo, porque a regra é exata e conta é coisa de código:
 *   - nenhuma palavra do título (sem contar maiúscula, acento e plural);
 *   - nenhuma repetida, nenhum artigo ou preposição solta, sem vírgula;
 *   - no mínimo 200 caracteres (pedido de quem cuida dos anúncios), quando a categoria aceita;
 *   - nunca corta palavra no meio.
 *
 * O último item veio de um anúncio da loja: o campo foi salvo com 120
 * caracteres e terminava em "lev" ("leve" cortado). O limite muda por categoria
 * (`value_max_length` do atributo MODEL), então ele vem de fora; as palavras
 * mais importantes ficam na frente pra um corte levar só as últimas.
 */

export const MINIMO_MODELO = 200;
/** Enquanto a categoria não foi escolhida. */
export const LIMITE_MODELO = 255;

export type MotivoFora = "no_titulo" | "repetida" | "solta" | "promocao" | "curta" | "nao_coube";
export const ROTULO_FORA: Record<MotivoFora, string> = {
  no_titulo: "já está no título", repetida: "repetida", solta: "palavra solta", promocao: "palavra de promoção", curta: "curta demais", nao_coube: "não coube",
};

export type ModeloMontado = {
  texto: string;
  tamanho: number;
  limite: number;
  /** Quanto falta pro mínimo de 200 (ou pro limite da categoria, se for menor). 0 = bom. */
  faltam: number;
  fora: { palavra: string; motivo: MotivoFora }[];
};

export function montarModelo(e: {
  palavras: readonly unknown[];
  titulo: unknown;
  limite?: number;
  /** O modelo de verdade do fabricante, quando existe: vai na frente, inteiro. */
  modeloReal?: string;
}): ModeloMontado {
  const limite = e.limite && e.limite > 0 ? e.limite : LIMITE_MODELO;
  const noTitulo = chavesDe(e.titulo);
  const usadas = new Set<string>();
  const fora: ModeloMontado["fora"] = [];
  const partes: string[] = [];
  let tamanho = 0;

  const real = String(e.modeloReal ?? "").replace(/\s+/g, " ").trim();
  if (real && real.length <= limite) {
    partes.push(real);
    tamanho = real.length;
    for (const c of chavesDe(real)) usadas.add(c);
  }

  for (const candidata of e.palavras) {
    for (const palavra of palavrasDe(candidata)) {
      const chave = chaveDaPalavra(palavra);
      const nega = (motivo: MotivoFora) => { if (!fora.some((f) => chaveDaPalavra(f.palavra) === chave)) fora.push({ palavra, motivo }); };
      if (!chave) continue;
      if (PALAVRAS_SOLTAS.has(semAcento(palavra))) continue; // nem lista: "de" e "para" vêm em toda frase
      if (PALAVRAS_DE_PROMOCAO.has(chave)) { nega("promocao"); continue; }
      if (noTitulo.has(chave)) { nega("no_titulo"); continue; }
      if (usadas.has(chave)) continue;
      if (chave.length < 2) { nega("curta"); continue; }
      const custo = palavra.length + (partes.length ? 1 : 0);
      if (tamanho + custo > limite) { nega("nao_coube"); continue; }
      usadas.add(chave);
      partes.push(partes.length ? palavra.toLowerCase() : palavra);
      tamanho += custo;
    }
  }
  const texto = partes.join(" ");
  return { texto, tamanho: texto.length, limite, faltam: Math.max(0, Math.min(MINIMO_MODELO, Math.floor(limite * 0.9)) - texto.length), fora };
}

/** O campo escrito ou editado à mão passa pelas mesmas regras. */
export function conferirModelo(texto: unknown, titulo: unknown, limite = LIMITE_MODELO): Achado[] {
  const t = String(texto ?? "").trim();
  if (!t) return [avisa("modelo_vazio", "O campo Modelo está vazio. Ele ajuda o comprador a achar o anúncio por outras palavras.")];
  const achados: Achado[] = [];
  if (t.length > limite) achados.push(bloqueia("modelo_longo", `O campo Modelo tem ${t.length} caracteres e esta categoria aceita ${limite}. O Mercado Livre cortaria no meio de uma palavra.`));
  const alvo = Math.min(MINIMO_MODELO, Math.floor(limite * 0.9));
  if (t.length < alvo) achados.push(avisa("modelo_curto", `O campo Modelo tem ${t.length} caracteres. Mire em ${alvo}: faltam ${alvo - t.length}.`));
  if (/[,;|/]/.test(t)) achados.push(avisa("modelo_virgula", "Separe as palavras do campo Modelo só com espaço, sem vírgula."));

  const noTitulo = chavesDe(titulo);
  const vistas = new Set<string>();
  const doTitulo: string[] = [], repetidas: string[] = [], promo: string[] = [];
  for (const p of palavrasDe(t)) {
    const chave = chaveDaPalavra(p);
    if (PALAVRAS_SOLTAS.has(semAcento(p))) continue;
    if (PALAVRAS_DE_PROMOCAO.has(chave)) promo.push(p);
    else if (noTitulo.has(chave)) doTitulo.push(p);
    else if (vistas.has(chave)) repetidas.push(p);
    vistas.add(chave);
  }
  if (promo.length) achados.push(bloqueia("modelo_promocional", `Tire "${promo.join('", "')}" do campo Modelo.`, promo[0]));
  const saude = avisoDeSaude(t);
  if (saude) achados.push(avisa("modelo_saude", saude.recado, saude.trecho));
  if (doTitulo.length) achados.push(avisa("modelo_repete_titulo", `Já estão no título: ${doTitulo.join(", ")}. Troque por outras palavras.`, doTitulo[0]));
  if (repetidas.length) achados.push(avisa("modelo_repetida", `Repetidas no campo Modelo: ${[...new Set(repetidas)].join(", ")}.`, repetidas[0]));
  return achados;
}

/**
 * O ML pode salvar menos do que recebeu. Devolve o texto sem a palavra cortada
 * no fim, ou `null` quando está inteiro.
 */
export function consertarCorte(enviado: string, salvo: string): string | null {
  if (!salvo || salvo === enviado || !enviado.startsWith(salvo)) return null;
  // O corte caiu entre duas palavras: a última está inteira.
  if (enviado[salvo.length] === " ") return null;
  const ateAntes = salvo.slice(0, salvo.lastIndexOf(" ")).trim();
  return ateAntes || null;
}
