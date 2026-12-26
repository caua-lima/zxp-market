import type { Lacuna } from "./descricao";
import { chaveDaPalavra, mesmasPalavras, PALAVRAS_SOLTAS, palavrasDe, semAcento } from "./palavras";

/**
 * Os dados que a descrição no ar deixou em branco, e onde achar cada um.
 *
 * O dono não sabe a espessura do plástico nem o peso do varal, e não tem que
 * saber: o Dash procura na ficha do anúncio, nos outros anúncios da loja, no
 * catálogo e em produtos parecidos. Cada valor diz de onde veio.
 *
 * O que veio de OUTRO produto entra como aproximado, com "aprox." no texto: o
 * número do concorrente não é o do dono, e anunciar como certo vira devolução.
 * Sem fonte nenhuma, o campo fica vazio e a linha sai da descrição.
 */

// ── o que cada buraco pergunta ──────────────────────────────────────────

export type Pergunta = {
  /** Como aparece na tela: "Diâmetro da boca", "Espessura em micras". */
  rotulo: string;
  /** Os nomes que este dado pode ter numa ficha: o da linha e o que o [CONFIRMAR] pedia. */
  nomes: string[];
  /** Quais buracos do texto esta resposta fecha. */
  lacunas: number[];
};

const simples = (t: unknown) => semAcento(t).replace(/[^a-z0-9]+/g, " ").trim();
/** "[CONFIRMAR: medida]" não diz medida do quê: quem diz é o começo da linha. */
const GENERICO = /^(?:medidas?|dados?(?: que falta)?|valor(?:es)?|informac(?:ao|oes)|numeros?|confirmar|preencher|itens)(?: (?:aprox|aproximad[ao]s?|exat[ao]s?|do produto))?$/;
const COMECO = "(?:até|de|aprox\\.?|aproximadamente|cerca de|em torno de)";
const LINHA_COM_ROTULO = new RegExp(`^([^:]{2,60}):\\s*(?:${COMECO}\\s*)*$`, "i");

/** "Diâmetro da boca:" → "Diâmetro da boca". Vazio quando o buraco está no meio de uma frase. */
const rotuloDaLinha = (antes: string) => antes.match(LINHA_COM_ROTULO)?.[1].trim() ?? "";
const palavrasCheias = (t: string) => new Set(palavrasDe(t).filter((p) => !PALAVRAS_SOLTAS.has(semAcento(p))).map(chaveDaPalavra).filter(Boolean));
const cabeEm = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size > 0 && [...a].every((p) => b.has(p));

function rotuloVisivel(linha: string, oQue: string): string {
  if (!linha) return oQue || "Dado que falta";
  if (!oQue || mesmasPalavras(linha, oQue)) return linha;
  // O que ele pedia já diz o rótulo, e mais: "Espessura" e "espessura em micras".
  return cabeEm(palavrasCheias(linha), palavrasCheias(oQue)) ? oQue : `${linha} (${oQue})`;
}

/**
 * Um campo por dado, e não um por buraco. A resposta do FAQ costuma repetir a da
 * ficha ("Qual numeração atende?" e "Tamanho: numeração atendida"): respondeu
 * uma, respondeu as duas. Só junta quando há UMA candidata, pra não trocar a
 * espessura do tubo pela do encaixe.
 */
export function perguntasDasLacunas(lacunas: readonly Lacuna[]): Pergunta[] {
  const lidas = lacunas.map((l, i) => {
    const linha = rotuloDaLinha(l.antes), oQue = GENERICO.test(simples(l.oQue)) ? "" : l.oQue.trim();
    return { i, linha, oQue, palavras: palavrasCheias(`${linha} ${oQue}`), rotulo: rotuloVisivel(linha, oQue) };
  });
  const perguntas: (Pergunta & { palavras: ReadonlySet<string> })[] = [];
  const nova = (l: (typeof lidas)[number]) => perguntas.push({ rotulo: l.rotulo.charAt(0).toUpperCase() + l.rotulo.slice(1), nomes: [...new Set([l.linha, l.oQue].filter(Boolean))], lacunas: [l.i], palavras: l.palavras });
  for (const l of lidas.filter((x) => x.linha)) {
    const igual = perguntas.find((p) => mesmasPalavras(p.rotulo, l.rotulo));
    if (igual) igual.lacunas.push(l.i); else nova(l);
  }
  for (const l of lidas.filter((x) => !x.linha)) {
    const servem = perguntas.filter((p) => cabeEm(l.palavras, p.palavras));
    if (servem.length === 1) servem[0].lacunas.push(l.i); else nova(l);
  }
  return perguntas.map((p) => ({ rotulo: p.rotulo, nomes: p.nomes, lacunas: p.lacunas.sort((a, b) => a - b) })).sort((a, b) => a.lacunas[0] - b.lacunas[0]);
}

// ── como o valor entra no texto ─────────────────────────────────────────

const JA_APROXIMADO = /^(?:aprox\.?|aproximadamente|cerca de|em torno de)\s*/i;
/** O buraco é a resposta inteira do FAQ: "R: [CONFIRMAR]". */
const RESPOSTA_INTEIRA = /^\s*(?:R|Resposta)\s*:\s*$/i;

/** O valor no lugar do buraco: com "aprox." se veio de outro produto, e sem repetir o que a linha já diz. */
export function comoEntra(valor: string, aproximado: boolean, antes: string, depois = ""): string {
  let v = valor.replace(/\s+/g, " ").trim();
  if (/\baté\s*$/i.test(antes)) v = v.replace(/^até\s+/i, "");
  if (/(?:aprox\.?|aproximadamente|cerca de|em torno de)\s*$/i.test(antes)) return v.replace(JA_APROXIMADO, "");
  const pronto = aproximado && /^\d/.test(v) ? `aprox. ${v}` : v;
  return v && RESPOSTA_INTEIRA.test(antes) ? `${pronto.charAt(0).toUpperCase()}${pronto.slice(1)}${depois.trim() || /[.!?]$/.test(pronto) ? "" : "."}` : pronto;
}

export type Resposta = { valor: string; aproximado: boolean };

/** As respostas na ordem dos buracos, prontas pro `corrigirDescricao`. */
export function respostasDasLacunas(lacunas: readonly Lacuna[], perguntas: readonly Pergunta[], respostas: readonly (Resposta | null | undefined)[]): string[] {
  const saida = lacunas.map(() => "");
  perguntas.forEach((p, i) => { const r = respostas[i]; if (r?.valor.trim()) for (const l of p.lacunas) saida[l] = comoEntra(r.valor, r.aproximado, lacunas[l].antes, lacunas[l].depois); });
  return saida;
}
