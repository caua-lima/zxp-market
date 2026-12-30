import { ehPaginaDeBusca, linkSeguro } from "./achar-dados";
import { mesmasPalavras, semAcento } from "./palavras";
import { siglaDaUnidade } from "./unidades";

/**
 * O que se sabe do produto, e se alguém confirmou.
 *
 * A regra do dono: nunca inventar medida, material, capacidade nem
 * compatibilidade. A IA olha a foto e SUGERE; o dado só vira fato quando uma
 * pessoa confirma. Dado sem confirmação não entra no texto nem na imagem.
 *
 * `numerosSemOrigem` fecha a porta dos fundos: um número que apareceu no texto
 * e não está em nenhum dado confirmado é apontado, venha da IA ou da digitação.
 */

/** "nao_se_aplica" vai pro ML como N/A: ficha completa conta pontos de qualidade. */
export type SituacaoDoDado = "confirmado" | "a_confirmar" | "nao_sei" | "nao_se_aplica";
export type OrigemDoDado = "pessoa" | "foto" | "fornecedor" | "anuncio" | "suposicao" | "parecidos" | "catalogo" | "nome" | "internet";

const ROTULO_ORIGEM: Record<OrigemDoDado, string> = {
  pessoa: "informado por você", foto: "visto na foto", fornecedor: "do que você escreveu", anuncio: "do anúncio no ar", suposicao: "palpite da IA",
  parecidos: "de produtos parecidos", catalogo: "do catálogo do Mercado Livre", nome: "do nome do produto", internet: "da internet",
};

export type DadoDoProduto = {
  id: string;
  nome: string;
  valor: string;
  situacao: SituacaoDoDado;
  origem: OrigemDoDado;
  /** Atributo da ficha do ML que este dado preenche (ex.: "MATERIAL"). */
  atributo?: string;
  /** Respostas prontas pra escolher com um toque. */
  opcoes?: string[];
  /** De onde a IA tirou: "escrito no rótulo", "parece alumínio escovado". */
  porque?: string;
  /** A página onde o valor da internet está escrito. Da internet, só entra com ela. */
  link?: string;
  /** A página é de um produto parecido, e não do mesmo. */
  aproximado?: true;
};

/** "visto na foto: escrito no rótulo". O motivo que só repete a origem não aparece duas vezes. */
export function deOndeVeio(d: Pick<DadoDoProduto, "origem" | "porque">): string {
  const origem = ROTULO_ORIGEM[d.origem];
  return d.porque && !mesmasPalavras(d.porque, origem) ? `${origem}: ${d.porque}` : origem;
}

/**
 * Como o dado entra no texto e na imagem. A medida de um produto parecido leva
 * "aprox.": aceitar a sugestão não é ter medido o seu, e número errado volta como
 * devolução. Quem mediu digita por cima, e aí sai sem.
 */
export const valorNoTexto = (d: Pick<DadoDoProduto, "origem" | "valor" | "aproximado">): string => ((d.origem === "parecidos" || d.aproximado) && /^\d+(?:[.,]\d+)?\s*[\p{L}"%°]/u.test(d.valor) ? `aprox. ${d.valor}` : d.valor);

export const MAX_DADOS = 80;
const corta = (t: unknown, n: number) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const SITUACOES: readonly SituacaoDoDado[] = ["confirmado", "a_confirmar", "nao_sei", "nao_se_aplica"];
const ORIGENS: readonly OrigemDoDado[] = ["pessoa", "foto", "fornecedor", "anuncio", "suposicao", "parecidos", "catalogo", "nome", "internet"];

/** O que chegou com fonte pra conferir: o nome do produto, as fichas do Mercado Livre e as páginas da internet. */
export const VEIO_PRONTO: ReadonlySet<OrigemDoDado> = new Set<OrigemDoDado>(["nome", "catalogo", "parecidos", "internet"]);

const chaveDoDado = (d: { nome?: unknown; atributo?: unknown }) => (d.atributo ? `atributo:${String(d.atributo).toUpperCase()}` : `nome:${semAcento(d.nome).replace(/[^a-z0-9]+/g, " ").trim()}`);

/** O que veio de fora (tela, IA, resposta colada), já no formato certo e sem repetido. */
export function lerDados(bruto: unknown): DadoDoProduto[] {
  if (!Array.isArray(bruto)) return [];
  const saida: DadoDoProduto[] = [];
  const vistos = new Set<string>();
  for (const b of bruto as Record<string, unknown>[]) {
    const nome = corta(b?.nome, 60);
    if (!nome) continue;
    const valor = corta(b.valor, 300);
    const atributo = /^[A-Z][A-Z0-9_]{1,60}$/.test(String(b.atributo ?? "").toUpperCase()) ? String(b.atributo).toUpperCase() : undefined;
    const chave = chaveDoDado({ nome, atributo });
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const pedida = SITUACOES.includes(b.situacao as SituacaoDoDado) ? (b.situacao as SituacaoDoDado) : "a_confirmar";
    const opcoes = Array.isArray(b.opcoes) ? [...new Set((b.opcoes as unknown[]).map((o) => corta(o, 80)).filter(Boolean))].slice(0, 6) : [];
    const porque = corta(b.porque, 160), dita = ORIGENS.includes(b.origem as OrigemDoDado) ? (b.origem as OrigemDoDado) : "pessoa";
    const link = dita === "internet" ? linkSeguro(b.link) : "", temPagina = Boolean(link) && !ehPaginaDeBusca(link);
    saida.push({
      id: corta(b.id, 80) || chave.replace(/[^\w:]+/g, "-"),
      nome, valor,
      // Confirmar "vazio" não quer dizer nada: volta a ser pergunta.
      situacao: pedida === "confirmado" && !valor ? "a_confirmar" : pedida,
      // "Da internet" sem a página é palpite.
      origem: dita === "internet" && !temPagina ? "suposicao" : dita,
      ...(atributo ? { atributo } : {}), ...(opcoes.length ? { opcoes } : {}), ...(porque ? { porque } : {}),
      ...(temPagina ? { link, ...(b.aproximado === true ? { aproximado: true as const } : {}) } : {}),
    });
    if (saida.length >= MAX_DADOS) break;
  }
  return saida;
}

/**
 * Junta o que a IA sugeriu ao que já existe. O que a pessoa confirmou (ou disse
 * que não sabe) manda: a sugestão nova não passa por cima.
 */
export function juntarSugestoes(atuais: readonly DadoDoProduto[], sugeridos: readonly DadoDoProduto[]): DadoDoProduto[] {
  const porChave = new Map(atuais.map((d) => [chaveDoDado(d), d]));
  const porNome = new Map(atuais.map((d) => [chaveDoDado({ nome: d.nome }), d]));
  const novos: DadoDoProduto[] = [];
  const trocas = new Map<string, DadoDoProduto>();
  for (const s of sugeridos) {
    const existente = porChave.get(chaveDoDado(s)) ?? porNome.get(chaveDoDado({ nome: s.nome }));
    // Sugestão nunca chega confirmada, mesmo que a resposta diga que sim.
    const sugestao: DadoDoProduto = { ...s, situacao: "a_confirmar", origem: s.origem === "pessoa" ? "suposicao" : s.origem };
    if (!existente) { novos.push(sugestao); continue; }
    if (existente.situacao !== "a_confirmar" || (existente.valor && existente.origem === "pessoa")) continue;
    // Sem resposta nova, a que já está fica com a fonte dela: trocar só a fonte tiraria o "aprox.".
    if (existente.valor && !s.valor) continue;
    // O que já está na ficha do anúncio no ar foi a loja que pôs: só a pessoa troca.
    if (existente.valor && existente.origem === "anuncio") continue;
    // Palpite não passa por cima do que está no nome, nem do que vários produtos iguais dizem.
    if (existente.valor && s.origem === "suposicao" && VEIO_PRONTO.has(existente.origem)) continue;
    trocas.set(existente.id, { ...sugestao, id: existente.id, nome: existente.nome, ...(existente.atributo ? { atributo: existente.atributo } : {}), valor: sugestao.valor || existente.valor });
  }
  return [...atuais.map((d) => trocas.get(d.id) ?? d), ...novos].slice(0, MAX_DADOS);
}

/**
 * A pessoa mexeu num dado. O que ela escreve ou escolhe já vale como confirmado:
 * perguntar "tem certeza?" de quem acabou de digitar só atrasa. Aceitar um
 * palpite da IA guarda de onde ele veio.
 */
export function responder(dados: readonly DadoDoProduto[], alvo: { id?: string; nome: string; atributo?: string }, r: { valor?: string; situacao?: SituacaoDoDado }): DadoDoProduto[] {
  const antes = dados.find((d) => (alvo.id ? d.id === alvo.id : Boolean(alvo.atributo) && d.atributo === alvo.atributo));
  const valor = r.valor ?? antes?.valor ?? "", mexeu = r.valor !== undefined && r.valor !== antes?.valor;
  const situacao = r.situacao ?? (valor.trim() ? "confirmado" : "a_confirmar");
  // Apagou a resposta de um campo da ficha: volta a ser campo em branco, e não pergunta.
  if (alvo.atributo && !valor.trim() && situacao === "a_confirmar") return dados.filter((d) => d !== antes);
  const novo: DadoDoProduto = {
    id: antes?.id ?? (alvo.atributo ? `atributo:${alvo.atributo}` : `nome:${semAcento(alvo.nome).replace(/[^a-z0-9]+/g, "-")}`), nome: antes?.nome ?? alvo.nome, valor, situacao,
    origem: mexeu || !antes ? "pessoa" : antes.origem,
    ...(antes?.atributo ?? alvo.atributo ? { atributo: antes?.atributo ?? alvo.atributo } : {}), ...(antes?.opcoes ? { opcoes: antes.opcoes } : {}), ...(antes?.porque && !mexeu ? { porque: antes.porque } : {}),
    ...(antes?.link && !mexeu ? { link: antes.link } : {}), ...(antes?.aproximado && !mexeu ? { aproximado: true as const } : {}),
  };
  return antes ? dados.map((d) => (d === antes ? novo : d)) : [...dados, novo];
}

export const confirmados = (dados: readonly DadoDoProduto[]) => dados.filter((d) => d.situacao === "confirmado" && d.valor);
export const aConfirmar = (dados: readonly DadoDoProduto[]) => dados.filter((d) => d.situacao === "a_confirmar");

// ── número sem origem ───────────────────────────────────────────────────

/** "1.200" = 1200, "1,5" = 1.5, "0.6" = 0.6. */
function valorDoNumero(t: string): number {
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  return Number(t.replace(",", "."));
}

type Numero = { valor: number; unidade: string; mostra: string };

function numerosDe(texto: string): Numero[] {
  const saida: Numero[] = [];
  for (const m of texto.matchAll(/(\d+(?:[.,]\d+)*)(\s?(?:%|"|[°º]?[\p{L}]{1,12}))?/gu)) {
    const valor = valorDoNumero(m[1]);
    if (Number.isFinite(valor)) saida.push({ valor, unidade: siglaDaUnidade(m[2] ?? ""), mostra: `${m[1]}${m[2] ?? ""}`.trim() });
  }
  return saida;
}

/**
 * Números do texto que não aparecem em nenhuma fonte conhecida (dado
 * confirmado, nome do produto, garantia). A unidade conta: "24 cm" na ficha não
 * autoriza "24 horas" no texto. "1x Garrafa" é contagem de item, não medida, e
 * fica de fora.
 */
export function numerosSemOrigem(texto: string, fontes: readonly string[]): string[] {
  const conhecidos = fontes.flatMap(numerosDe);
  const temOrigem = (n: Numero) => conhecidos.some((c) => c.valor === n.valor && (!c.unidade || !n.unidade || c.unidade === n.unidade));
  const semContagem = texto.replace(/(^|\n)\s*-?\s*\d{1,3}\s?x\s/gi, "$1");
  const achados = new Map<string, string>();
  for (const n of numerosDe(semContagem)) if (!temOrigem(n)) achados.set(semAcento(n.mostra), n.mostra);
  return [...achados.values()];
}
