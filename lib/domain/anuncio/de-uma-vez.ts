import { valorNoTexto } from "./dados";
import { semAcento } from "./palavras";
import type { Rascunho } from "./rascunho";

/**
 * O jeito fácil: a pessoa põe a foto, a IA faz o resto e tudo é conferido uma vez só.
 *
 * A regra de sempre continua valendo: dado só vira fato quando alguém confirma. O que
 * muda é a hora. A IA escreve contando com as sugestões, a pessoa confere a lista
 * inteira num lugar só, e se ela corrigir alguma coisa o texto é refeito.
 */

type ParaConferir = Pick<Rascunho, "dados" | "acompanha" | "acompanhaSugerido" | "categoria">;

/** O que vem na caixa, com o que a IA sugeriu já junto. */
export function naCaixa(r: Pick<Rascunho, "acompanha" | "acompanhaSugerido">): string[] {
  const jaTem = new Set(r.acompanha.map(semAcento));
  return [...r.acompanha, ...r.acompanhaSugerido.filter((i) => !jaTem.has(semAcento(i)))].slice(0, 15);
}

/** "Está tudo certo": toda resposta que está na tela passa a valer. Campo em branco continua em branco. */
export function confirmarTudo(r: ParaConferir): Pick<Rascunho, "dados" | "acompanha" | "acompanhaSugerido"> & { categoria?: Rascunho["categoria"] } {
  return {
    dados: r.dados.map((d) => (d.situacao === "a_confirmar" && d.valor ? { ...d, situacao: "confirmado" as const } : d)),
    acompanha: naCaixa(r), acompanhaSugerido: [],
    ...(r.categoria ? { categoria: { ...r.categoria, sugerida: undefined } } : {}),
  };
}

/** O anúncio como ficaria se a pessoa concordasse com tudo. Só pra escrever e avisar antes: não é gravado. */
export const comTudoConfirmado = (r: Rascunho): Rascunho => ({ ...r, ...confirmarTudo(r) });

/** Ainda tem resposta da IA esperando a pessoa? */
export const faltaConferir = (r: ParaConferir): boolean => Boolean(r.categoria?.sugerida) || r.acompanhaSugerido.length > 0 || r.dados.some((d) => d.situacao === "a_confirmar" && Boolean(d.valor));

/** Uma marca curta dos fatos que entram no texto. Dois iguais dão a mesma; mudou uma medida, muda. */
export function assinaturaDosDados(r: Pick<Rascunho, "produto" | "dados" | "acompanha">): string {
  const fatos = r.dados.filter((d) => d.situacao === "confirmado" && d.valor).map((d) => `${d.nome}=${valorNoTexto(d)}`).sort();
  const tudo = [r.produto.nome, r.produto.marca, ...fatos, "caixa", ...r.acompanha].join("\n");
  let a = 5381, b = 52711;
  for (let i = 0; i < tudo.length; i++) { const c = tudo.charCodeAt(i); a = (Math.imul(a, 33) ^ c) >>> 0; b = (Math.imul(b, 31) + c) >>> 0; }
  return `${a.toString(36)}${b.toString(36)}`;
}

const ESCRITO_A_MAO = ["titulo", "titulo2", "modeloLivre", "descricao", "descricaoLivre", "roteiros"];
/** Quem mexeu no texto à mão não quer que ele seja refeito sozinho depois: a marca sai. */
export const semRefazerSozinho = <M extends Record<string, unknown>>(m: M): M => (!("escritoCom" in m) && ESCRITO_A_MAO.some((k) => k in m) ? { ...m, escritoCom: "" } : m);

// ── o anúncio parecido ──────────────────────────────────────────────────

/** Um campo só: começou com https é link, senão é o texto do anúncio. Link colado sem o https também vale. */
export function linkOuTexto(colado: string): { referenciaLink: string; referencia: string } {
  const t = colado.trim(), semEspaco = !/\s/.test(t);
  if (semEspaco && /^https?:\/\//i.test(t)) return { referenciaLink: t.replace(/^http:/i, "https:"), referencia: "" };
  if (semEspaco && /^[\w-]+(?:\.[\w-]+)+\//.test(t)) return { referenciaLink: `https://${t}`, referencia: "" };
  return { referenciaLink: "", referencia: t };
}

/** O endereço do anúncio já diz o que ele é: ".../MLB-123-varal-de-janela-5-varetas-_JM" → "varal de janela 5 varetas". */
export function tituloDoLink(link: string): string {
  let caminho = "";
  try { caminho = decodeURIComponent(new URL(link).pathname); } catch { return ""; }
  const partes = caminho.split("/").map((p) => p.replace(/^MLB-?\d+-?/i, "").replace(/-?_JM$/i, "").replace(/\.html?$/i, "").replace(/[-_+]+/g, " ").trim());
  const melhor = partes.filter((p) => /[a-zà-ú]{3,}.* /i.test(p)).sort((a, b) => b.length - a.length)[0] ?? "";
  return melhor.slice(0, 160);
}
