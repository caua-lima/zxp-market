import { avisa, bloqueia, type Achado } from "./achado";
import { semAcento } from "./palavras";
import { promessasDeSaude, trechosDeSaude, type Promessa } from "./saude";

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

/** Uma pergunta por linha, "É térmica? Sim! Mantém gelado.": o jeito mais rápido de editar ou colar várias. */
export const perguntasEmLinhas = (perguntas: readonly { p: string; r: string }[]): string => perguntas.map((q) => `${/\?$/.test(q.p.trim()) ? q.p.trim() : `${q.p.trim()}?`} ${q.r.trim()}`).join("\n");

export function lerPerguntas(texto: string): { p: string; r: string }[] {
  return texto.split("\n").map((l) => l.replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s+/, "").trim()).flatMap((l) => {
    const i = l.indexOf("?"), r = i > 0 ? l.slice(i + 1).trim() : "";
    return r ? [{ p: l.slice(0, i + 1), r }] : [];
  });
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
const CONFIRMAR = /\[\s*CONFIRMAR[^\]\n]*\]?/gi;
const MARCACAO = /\*\*|__|^#{1,6}\s|`|^\s*\*\s|\[[^\]]+\]\([^)]+\)/m;
const HTML = /<\/?[a-z][^>]*>|&(?:nbsp|amp|lt|gt|quot|#\d+);/i;
const LINK = /https?:\/\/\S+|www\.\S+|[\w-]+\.(?:com|net|org|shop|store|link)(?:\.br)?(?:\/\S*)?(?![\w.])/i;
const EMAIL = /[\w.+-]+@[\w-]+\.\w+/;
const TELEFONE = /(?:^|[^\d])(\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4})(?!\d)/;
const REDE = /\b(?:whats\s?app|instagram|facebook|telegram|tiktok|youtube)\b/i;
const OUTRA_LOJA = /\b(?:shopee|amazon|magalu|magazine luiza|americanas|aliexpress|shein|temu|casas bahia|nosso site)\b/i;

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
  const doenca = trechosDeSaude(t, "doenca"), corpo = trechosDeSaude(t, "corpo");
  if (doenca.length) achados.push(avisa("descricao_doenca", `${doenca.length === 1 ? `Promete efeito contra doença: "${doenca[0]}".` : `${doenca.length} frases prometem efeito contra doença, como "${doenca[0]}".`} A Anvisa proíbe em alimento, e o anúncio pode sair do ar.`, doenca[0]));
  if (corpo.length) achados.push(avisa("descricao_saude", `${corpo.length === 1 ? `Promete efeito no corpo: "${corpo[0]}".` : `${corpo.length} frases prometem efeito no corpo, como "${corpo[0]}".`} Só deixe o que estiver no rótulo.`, corpo[0]));

  const titulos = semAcento(t);
  const faltando = Object.values(SECAO).filter((s) => !titulos.includes(semAcento(s)));
  if (faltando.length) achados.push(avisa("descricao_secao", `Falta a parte: ${faltando.map((s) => s.toLowerCase()).join(", ")}.`));
  return achados;
}

// ── correção do que já está no ar ───────────────────────────────────────

/** O texto cortado nos pedaços que aparecem errados pro comprador, pra tela marcar cada um. */
export function pedacosDaDescricao(texto: string): { texto: string; ruim: boolean }[] {
  const ruim = new RegExp(`${CONFIRMAR.source}|\\*\\*|__|\`|^#{1,6}(?=\\s)|<\\/?[a-z][^>]*>|${EMOJI.source}`, "gimu"), partes: { texto: string; ruim: boolean }[] = [];
  const marcas = [...[...texto.matchAll(ruim)].map((m) => ({ inicio: m.index, fim: m.index + m[0].length })), ...promessasDeSaude(texto)].sort((a, b) => a.inicio - b.inicio);
  let i = 0;
  for (const m of marcas) {
    if (m.inicio < i) continue;
    if (m.inicio > i) partes.push({ texto: texto.slice(i, m.inicio), ruim: false });
    partes.push({ texto: texto.slice(m.inicio, m.fim), ruim: true });
    i = m.fim;
  }
  if (i < texto.length) partes.push({ texto: texto.slice(i), ruim: false });
  return partes;
}

/** Um dado que ficou sem preencher: o que falta e a linha onde o comprador veria o buraco. */
export type Lacuna = { oQue: string; antes: string; depois: string };

/** Os `[CONFIRMAR: peso]` do texto, na ordem em que aparecem. */
export function lacunasDaDescricao(texto: unknown): Lacuna[] {
  return String(texto ?? "").split("\n").flatMap((linha) => [...linha.matchAll(CONFIRMAR)].map((m) => ({
    oQue: umaLinha(m[0].replace(/^\[\s*CONFIRMAR\s*:?/i, "").replace(/\]$/, "")) || "dado que falta",
    antes: semMarcador(linha.slice(0, m.index).replace(CONFIRMAR, "…")).replace(/^[-•*–—]$/, ""), depois: umaLinha(linha.slice(m.index + m[0].length).replace(CONFIRMAR, "…")),
  })));
}

/** Frases de um parágrafo. Só quebra antes de maiúscula: "aprox. 30 cm" continua inteiro. */
function frases(linha: string): string[] {
  const partes: string[] = [];
  let inicio = 0;
  for (const m of linha.matchAll(/[.!?]+\s+(?=\p{Lu})/gu)) { const fim = m.index + m[0].length; partes.push(linha.slice(inicio, fim)); inicio = fim; }
  return [...partes, linha.slice(inicio)];
}

const ehTitulo = (l: string) => { const s = l.trim(); return s.length > 2 && s.length < 60 && !/^[-PR]\s?[:\s]/.test(s) && /\p{L}/u.test(s) && s === s.toUpperCase(); };
const marcador = (l: string) => l.match(/^\s*([-•*])\s/)?.[1] ?? "";

/**
 * Tira do texto os trechos que `sai` apontar. Num parágrafo sai só a frase. Item
 * de lista, pergunta e resposta saem inteiros, e a pergunta leva a resposta
 * junto (e a resposta, a pergunta). Seção que perdeu tudo perde o título.
 */
function tirarTrechos(t: string, sai: (trecho: string) => boolean): string {
  const linhas = t.split("\n"), fora = new Set<number>();
  let mexeu = false;
  linhas.forEach((l, i) => {
    const partes = marcador(l) || /^\s*[PR]:/i.test(l) ? [l] : frases(l), ficam = partes.filter((f) => !sai(f));
    if (ficam.length === partes.length) return;
    mexeu = true;
    linhas[i] = ficam.join("").trim();
    if (linhas[i]) return;
    fora.add(i);
    const par = /^\s*R:/i.test(l) ? { passo: -1, letra: /^\s*P:/i } : /^\s*P:/i.test(l) ? { passo: 1, letra: /^\s*R:/i } : null;
    if (!par) return;
    let j = i + par.passo;
    while (linhas[j] !== undefined && !linhas[j].trim()) j += par.passo;
    if (par.letra.test(linhas[j] ?? "")) fora.add(j);
  });
  if (!mexeu) return t;
  linhas.forEach((l, i) => {
    if (fora.has(i) || !ehTitulo(l)) return;
    let j = i + 1, perdeu = false;
    while (j < linhas.length && (fora.has(j) || !linhas[j].trim())) { perdeu ||= fora.has(j); j++; }
    if (perdeu && (j === linhas.length || ehTitulo(linhas[j]))) fora.add(i);
  });
  const ficou = linhas.filter((_, i) => !fora.has(i));
  // O item que fechava a lista com ponto pode ter saído.
  const acabaAqui = (i: number) => { const proxima = ficou.slice(i + 1).find((l) => l.trim()); return proxima === undefined || ehTitulo(proxima) || marcador(proxima) !== marcador(ficou[i]) || (!marcador(proxima) && !ficou[i + 1].trim()); };
  return ficou.map((l, i) => (/;\s*$/.test(l) && acabaAqui(i) ? l.replace(/;\s*$/, ".") : l)).join("\n");
}

/** Uma promessa de saúde achada na correção. `frase` é o que sai do texto, inteiro. */
export type PromessaNoTexto = { tipo: Promessa["tipo"]; frase: string; saiu: boolean };

/**
 * Conserta sem reescrever: tira a formatação que aparece escrita, o emoji, o
 * HTML, as linhas com `[CONFIRMAR]` e as promessas de saúde.
 *
 * `respostas` preenche os `[CONFIRMAR]`, na ordem de `lacunasDaDescricao`: o que
 * tem resposta entra no texto, e só o que ficou em branco leva a linha embora.
 *
 * `tira` decide cada promessa. Sem ninguém decidir, sai a que é contra doença; a
 * de efeito no corpo fica, que o rótulo pode autorizar.
 *
 * Link, telefone e nome de outra loja NÃO são tirados aqui: cortar no meio da
 * frase deixaria o texto quebrado. Eles continuam em `conferirDescricao`, pra
 * uma pessoa decidir.
 */
export function corrigirDescricao(texto: unknown, respostas: readonly string[] = [], tira: (p: { tipo: Promessa["tipo"]; frase: string }) => boolean = (p) => p.tipo === "doenca"): { texto: string; mudancas: string[]; promessas: PromessaNoTexto[] } {
  const mudancas: string[] = [], promessas: PromessaNoTexto[] = [];
  let n = 0, preenchidos = 0;
  let t = String(texto ?? "").replace(/\r\n?/g, "\n").replace(CONFIRMAR, (trecho) => { const r = umaLinha(respostas[n++]); if (r) preenchidos++; return r || trecho; });
  if (preenchidos) mudancas.push(`completei ${preenchidos} ${preenchidos === 1 ? "lugar que estava" : "lugares que estavam"} em branco`);
  const aplica = (rotulo: string, f: (x: string) => string) => { const novo = f(t); if (novo !== t) { mudancas.push(rotulo); t = novo; } };

  aplica("tirei o HTML", (x) => x.replace(/<br\s*\/?>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&amp;/gi, "&"));
  aplica("tirei os sinais ** e ## que apareciam escritos", (x) => x.split("\n").map((l) => {
    const titulo = l.match(/^\s*#{1,6}\s+(.*)$/);
    const semSinais = (titulo ? titulo[1].toUpperCase() : l)
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^(\s*)\*\s+/, "$1- ");
    return /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l) ? "" : semSinais;
  }).join("\n"));
  aplica("tirei os emojis", (x) => x.replace(EMOJI, "").replace(/^[ \t]+(?=\S)/gm, "").replace(/(\S) {2,}/g, "$1 "));

  const vazios = (t.match(CONFIRMAR) ?? []).length;
  aplica(`tirei ${vazios} ${vazios === 1 ? "trecho" : "trechos"} [CONFIRMAR] e as linhas que dependiam ${vazios === 1 ? "dele" : "deles"}`, (x) => tirarTrechos(x, (f) => /\[\s*CONFIRMAR/i.test(f)));

  t = tirarTrechos(t, (f) => {
    const tipos = promessasDeSaude(f).map((p) => p.tipo);
    if (!tipos.length) return false;
    const p = { tipo: tipos.includes("doenca") ? "doenca" as const : "corpo" as const, frase: semMarcador(f) }, saiu = tira(p);
    promessas.push({ ...p, saiu });
    return saiu;
  });
  const sairam = promessas.filter((p) => p.saiu).length;
  if (sairam) mudancas.push(`tirei ${sairam} ${sairam === 1 ? "promessa" : "promessas"} de saúde`);

  t = t.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return { texto: t, mudancas, promessas };
}
