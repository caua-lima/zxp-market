import { avisa, bloqueia, type Achado } from "./achado";
import { semAcento } from "./palavras";

/**
 * A descrição do anúncio, no modelo da loja.
 *
 * A IA (ou a pessoa) preenche as PARTES; quem monta o texto é este módulo.
 * Assim a ordem das seções, a pontuação das listas e o texto simples saem
 * certos sempre — e "O que acompanha" e "Especificações" vêm dos dados que a
 * pessoa confirmou, nunca de frase inventada.
 *
 * O ML só aceita texto simples: HTML e emoji são recusados, e `**` ou `##`
 * aparecem escritos pro comprador.
 */

export const SECAO = {
  beneficios: "BENEFÍCIOS E DIFERENCIAIS",
  comoUsar: "COMO USAR (PASSO A PASSO)",
  acompanha: "O QUE ACOMPANHA",
  especificacoes: "ESPECIFICAÇÕES TÉCNICAS",
  perguntas: "PERGUNTAS FREQUENTES",
} as const;

export const SELO = "Produto novo, com Nota Fiscal e Garantia!";

export type PartesDaDescricao = {
  /** Nome completo do produto – benefício principal. Termina com "!". */
  abertura: string;
  apresentacao: string;
  beneficios: string[];
  comoUsar: string[];
  /** Vem dos dados confirmados. */
  acompanha: string[];
  /** Vem dos dados confirmados. */
  especificacoes: { nome: string; valor: string }[];
  perguntas: { p: string; r: string }[];
  /** Frase de impacto. Termina com "!". */
  fechamento: string;
  /** Benefício e "Garanta já o seu…". */
  chamada: string;
};

const umaLinha = (t: unknown) => String(t ?? "").replace(/\s+/g, " ").trim();
const semMarcador = (t: unknown) => umaLinha(t).replace(/^(?:[-•*–—]|\d{1,2}[.)])\s+/, "");
const comExclamacao = (t: unknown) => { const l = umaLinha(t).replace(/[.;,!\s]+$/, ""); return l ? `${l}!` : ""; };

/** "- item;" com ponto só no último, como no modelo. */
export function pontuarLista(itens: readonly unknown[]): string[] {
  const limpos = itens.map((i) => semMarcador(i).replace(/[.;,\s]+$/, "")).filter(Boolean);
  return limpos.map((i, n) => `- ${i}${/[!?]$/.test(i) ? "" : n === limpos.length - 1 ? "." : ";"}`);
}

export function montarDescricao(p: PartesDaDescricao, opcoes: { selo?: boolean } = {}): string {
  const blocos: string[] = [];
  const secao = (titulo: string, linhas: string[]) => { if (linhas.length) blocos.push(titulo, linhas.join("\n")); };

  blocos.push(comExclamacao(p.abertura));
  if (opcoes.selo !== false) blocos.push(SELO);
  blocos.push(umaLinha(p.apresentacao));
  secao(SECAO.beneficios, pontuarLista(p.beneficios));
  secao(SECAO.comoUsar, pontuarLista(p.comoUsar));
  secao(SECAO.acompanha, p.acompanha.map(semMarcador).filter(Boolean).map((i) => `- ${/^\d+\s?x\s/i.test(i) ? i : `1x ${i}`}`));
  secao(SECAO.especificacoes, p.especificacoes.filter((e) => umaLinha(e.nome) && umaLinha(e.valor)).map((e) => `- ${umaLinha(e.nome)}: ${umaLinha(e.valor)}`));
  const perguntas = p.perguntas.filter((q) => umaLinha(q.p) && umaLinha(q.r));
  if (perguntas.length) blocos.push(SECAO.perguntas, ...perguntas.map((q) => `P: ${umaLinha(q.p).replace(/^P:\s*/i, "")}\nR: ${umaLinha(q.r).replace(/^R:\s*/i, "")}`));
  blocos.push(comExclamacao(p.fechamento));
  blocos.push(String(p.chamada ?? "").split("\n").map(umaLinha).filter(Boolean).join("\n"));
  return blocos.filter(Boolean).join("\n\n");
}

// ── conferência ─────────────────────────────────────────────────────────

/** Figurinha que o ML recusa. ©, ® e ™ contam como emoji no Unicode, mas são texto comum. */
const EMOJI = /(?![©®™])\p{Extended_Pictographic}[\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]*/gu;
const CONFIRMAR = /\[\s*CONFIRMAR[^\]]*\]?/gi;
const MARCACAO = /\*\*|__|^#{1,6}\s|`|^\s*\*\s|\[[^\]]+\]\([^)]+\)/m;
const HTML = /<\/?[a-z][^>]*>|&(?:nbsp|amp|lt|gt|quot|#\d+);/i;
const LINK = /https?:\/\/\S+|www\.\S+|[\w-]+\.(?:com|net|org|shop|store|link)(?:\.br)?(?:\/\S*)?(?![\w.])/i;
const EMAIL = /[\w.+-]+@[\w-]+\.\w+/;
const TELEFONE = /(?:^|[^\d])(\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4})(?!\d)/;
const REDE = /\b(?:whats\s?app|instagram|facebook|telegram|tiktok|youtube)\b/i;
const OUTRA_LOJA = /\b(?:shopee|amazon|magalu|magazine luiza|americanas|aliexpress|shein|temu|casas bahia|nosso site)\b/i;
const SAUDE = /\b(?:cura|curam|curar|emagrec\w*|tratamento d[aeo]|previne|preveni\w*|queima gordura|elimina (?:toxinas|gordura))\b/i;

function acha(re: RegExp, texto: string): string | undefined {
  const m = texto.match(re);
  return m ? (m[1] ?? m[0]).trim() : undefined;
}

export function conferirDescricao(texto: unknown): Achado[] {
  const t = String(texto ?? "");
  if (!t.trim()) return [bloqueia("descricao_vazia", "Escreva a descrição do anúncio.")];
  const achados: Achado[] = [];
  const confirmar = t.match(CONFIRMAR) ?? [];
  if (confirmar.length) achados.push(bloqueia("descricao_confirmar", `${confirmar.length === 1 ? "Falta" : "Faltam"} ${confirmar.length} ${confirmar.length === 1 ? "dado" : "dados"} na descrição. O comprador veria "${confirmar[0]}" escrito.`, confirmar[0]));
  const marca = acha(MARCACAO, t);
  if (marca !== undefined) achados.push(bloqueia("descricao_marcacao", "Tire os sinais de formatação (**, ## ou *): eles aparecem escritos no anúncio.", marca));
  const html = acha(HTML, t);
  if (html) achados.push(bloqueia("descricao_html", `Tire "${html}": o Mercado Livre só aceita texto simples.`, html));
  const emoji = t.match(EMOJI)?.[0];
  if (emoji) achados.push(bloqueia("descricao_emoji", `Tire o emoji ${emoji}: o Mercado Livre recusa.`, emoji));
  const email = acha(EMAIL, t), link = email ? undefined : acha(LINK, t);
  if (email ?? link) achados.push(bloqueia("descricao_link", `Tire "${email ?? link}": link e e-mail são proibidos na descrição.`, email ?? link));
  const fone = acha(TELEFONE, t);
  if (fone) achados.push(bloqueia("descricao_telefone", `"${fone}" parece telefone. Contato fora do Mercado Livre é proibido.`, fone));
  const rede = acha(REDE, t);
  if (rede) achados.push(bloqueia("descricao_rede", `Tire "${rede}": rede social é proibida na descrição.`, rede));
  const loja = acha(OUTRA_LOJA, t);
  if (loja) achados.push(bloqueia("descricao_loja", `Tire "${loja}": não cite outra loja.`, loja));
  const saude = acha(SAUDE, t);
  if (saude) achados.push(avisa("descricao_saude", `"${saude}" soa como promessa de saúde, que derruba anúncio. Só deixe se estiver no rótulo.`, saude));

  const titulos = semAcento(t);
  const faltando = Object.values(SECAO).filter((s) => !titulos.includes(semAcento(s)));
  if (faltando.length) achados.push(avisa("descricao_secao", `Falta a parte: ${faltando.map((s) => s.toLowerCase()).join(", ")}.`));
  return achados;
}
