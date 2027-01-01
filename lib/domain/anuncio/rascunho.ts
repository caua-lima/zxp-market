import { lerCopia, mudaNaVariacao, type Copia } from "./copia";
import { lerDados, type DadoDoProduto } from "./dados";
import type { PartesDaDescricao } from "./descricao";
import { lerPacote, type Pacote } from "./ficha";
import { lerAnuncio, lerConferencia, type AnuncioEscrito, type ConferenciaDaImagem, type Estrategia } from "./ia";
import { IMAGENS, lerRoteiro, sugerirEstilo, type EstiloDaImagem, type NumeroDaImagem, type RoteiroDaImagem } from "./imagens";
import { lerAvaliacao, lerRefaz, type NotaDaFoto, type Refaz } from "./refazer";
import { LIMITE_TITULO } from "./titulo";

/**
 * O rascunho do anúncio: tudo que a equipe monta antes de publicar.
 *
 * Um documento por anúncio, só o servidor lê e grava. Duas pessoas (ou oito
 * imagens saindo ao mesmo tempo) mexem no mesmo rascunho, então ninguém grava o
 * documento inteiro: cada mudança vira uma lista de caminhos ("dados",
 * "imagens.i3.roteiro") e só aqueles pedaços são trocados.
 *
 * `lerRascunho` completa o que faltar, pra um rascunho antigo abrir depois que
 * um campo novo nascer.
 */

export type SituacaoDoRascunho = "montando" | "pronto" | "publicado";
export type CanalDoAnuncio = "full" | "agencias";
export const CANAIS: readonly CanalDoAnuncio[] = ["full", "agencias"];
export const ROTULO_CANAL: Record<CanalDoAnuncio, string> = { full: "Full", agencias: "Agências" };

export type TipoDeAnuncio = "gold_special" | "gold_pro";
export const ROTULO_TIPO: Record<TipoDeAnuncio, string> = { gold_special: "Clássico", gold_pro: "Premium" };

export type Garantia = { tipo: "vendedor" | "fabrica" | "sem"; prazo: number; unidade: "dias" | "meses" | "anos" };
export type CategoriaEscolhida = { id: string; nome: string; caminho: string; limiteTitulo: number; /** Foi a IA que escolheu, e ninguém conferiu ainda. */ sugerida?: true; /** O nome e o código com que já se procurou produto parecido: não procura de novo. */ procurada?: string; /** O nome com que a internet já foi pesquisada. */ pesquisada?: string };
/**
 * `venda` é o que o comprador paga já com o desconto; o preço cheio sai daqui.
 * `custo` só existe quando alguém digitou: sem ele, vale o do Estoque.
 */
export type PrecoDoAnuncio = { venda: number; desconto: number; tipo: TipoDeAnuncio; custo?: number; /** O Dash calculou: se o canal ou o pacote mudar, calcula de novo. */ auto?: true };

export type FotoDoProduto = { id: string; largura: number; altura: number };
export type VersaoDaImagem = {
  id: string; origem: "gerada" | "colada" | /** Já estava no anúncio no ar. */ "no_ar"; em: number; por: string; largura: number; altura: number;
  conferencia?: ConferenciaDaImagem;
};
export type TrabalhoDaImagem = { id: string; desde: number; por: string; erro?: string };
export type SlotDeImagem = { roteiro: RoteiroDaImagem; escolhida: string; versoes: VersaoDaImagem[]; trabalho: TrabalhoDaImagem | null };

/**
 * Publicação em andamento. `duvida` fica escrito quando o ML não respondeu: o
 * anúncio pode ter sido criado, e publicar de novo criaria outro.
 */
export type TravaDaPublicacao = { desde: number; por: string; duvida?: string };

export type Publicacao = { canal: CanalDoAnuncio; mlb: string; titulo: string; link: string; userProductId: string; em: number; por: string; avisos: string[] };

export type ProdutoDoRascunho = {
  estoqueId: string; nome: string; marca: string; modeloReal: string;
  /** O que a pessoa sabe: texto do fornecedor, da caixa. */
  sobre: string;
  /** Anúncio que serve de referência: só pra analisar. */
  referencia: string; referenciaLink: string;
  descricaoVisual: string; cores: string[];
};

export type PartesEscritas = NonNullable<AnuncioEscrito["descricao"]>;

export type Rascunho = {
  id: string;
  /** Sobe a cada gravação. A tela ignora resposta com número menor que o que já tem. */
  rev: number;
  situacao: SituacaoDoRascunho;
  /** Só em anúncio duplicado: de qual veio, e a cor ou o sabor que era do outro. */
  copia: Copia | null;
  criadoEm: number; criadoPor: string; atualizadoEm: number; atualizadoPor: string;
  /** Miniatura da primeira foto (data URL pequena), pra lista não ler imagem nenhuma. */
  miniatura: string;
  produto: ProdutoDoRascunho;
  fotos: FotoDoProduto[];
  fotoPrincipal: string;
  categoria: CategoriaEscolhida | null;
  dados: DadoDoProduto[];
  acompanha: string[];
  /** O que a IA acha que vem na caixa: só entra em `acompanha` quando alguém toca. */
  acompanhaSugerido: string[];
  codigo: { gtin: string; motivoSemGtin: string };
  pacote: Pacote | null;
  garantia: Garantia;
  estrategia: Estrategia | null;
  titulos: string[];
  titulo: string;
  /** Com Full e Agências, o segundo anúncio precisa de outro título (ver publicacao.ts). */
  titulo2: string;
  palavras: string[];
  /** Preenchido só quando alguém edita o campo Modelo à mão. */
  modeloLivre: string;
  descricao: PartesEscritas | null;
  /** Preenchido só quando alguém edita o texto final à mão. */
  descricaoLivre: string;
  /** Números que não estão na ficha e alguém confirmou com "Está certo". */
  numerosOk: string[];
  estilo: EstiloDaImagem;
  imagens: Record<NumeroDaImagem, SlotDeImagem>;
  canais: CanalDoAnuncio[];
  skus: Record<CanalDoAnuncio, string>;
  /** `null` pra quem não vê o financeiro. */
  preco: PrecoDoAnuncio | null;
  precoDefinido: boolean;
  publicacoes: Publicacao[];
  publicando: TravaDaPublicacao | null;
  /** Só quando é pra refazer um anúncio que já está no ar. Quem grava é o servidor. */
  refaz: Refaz | null;
  /** O que se achou de cada foto que está no ar. */
  avaliacao: NotaDaFoto[];
  /** Com que dados a IA escreveu (`assinaturaDosDados`). Mudou na conferência, o texto é refeito sozinho. */
  escritoCom: string;
};

export const MAX_FOTOS = 6;
export const MAX_VERSOES = 8;
/** Função da Vercel morre em 300 s: trabalho mais velho que isso não volta mais. */
export const TRABALHO_VENCE_MS = 330_000;
const MAX_MINIATURA = 16_000;

const ID_LIMPO = /^[A-Za-z0-9]{8,40}$/;
export const idLimpo = (v: unknown): string => (ID_LIMPO.test(String(v ?? "")) ? String(v) : "");

type Bruto = Record<string, unknown>;
const obj = (v: unknown): Bruto => (v && typeof v === "object" && !Array.isArray(v) ? (v as Bruto) : {});
const linha = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const bloco = (v: unknown, n: number) => String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, n);
const lista = (v: unknown, qtd: number, n: number) => (Array.isArray(v) ? (v as unknown[]).map((i) => linha(i, n)).filter(Boolean).slice(0, qtd) : []);
const inteiro = (v: unknown, min: number, max: number, padrao: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : padrao; };
const dinheiro = (v: unknown) => { const x = Math.round(Number(v) * 100) / 100; return Number.isFinite(x) && x > 0 && x < 1_000_000 ? x : 0; };

export const GARANTIA_PADRAO: Garantia = { tipo: "vendedor", prazo: 7, unidade: "dias" };

export function lerGarantia(v: unknown): Garantia {
  const b = obj(v);
  const tipo = b.tipo === "fabrica" || b.tipo === "sem" || b.tipo === "vendedor" ? b.tipo : GARANTIA_PADRAO.tipo;
  const unidade = b.unidade === "meses" || b.unidade === "anos" || b.unidade === "dias" ? b.unidade : GARANTIA_PADRAO.unidade;
  return { tipo, prazo: inteiro(b.prazo, 1, 999, GARANTIA_PADRAO.prazo), unidade };
}

/** "7 dias" / "1 ano": do jeito que o ML recebe e que aparece no texto. */
export function prazoDaGarantia(g: Garantia): string {
  if (g.tipo === "sem") return "";
  const singular = { dias: "dia", meses: "mês", anos: "ano" } as const;
  return `${g.prazo} ${g.prazo === 1 ? singular[g.unidade] : g.unidade}`;
}

export function lerPreco(v: unknown): PrecoDoAnuncio | null {
  const b = obj(v);
  const venda = dinheiro(b.venda);
  if (!venda) return null;
  const custo = dinheiro(b.custo);
  return { venda, desconto: inteiro(b.desconto, 0, 80, 0), tipo: b.tipo === "gold_pro" ? "gold_pro" : "gold_special", ...(custo ? { custo } : {}), ...(b.auto === true ? { auto: true as const } : {}) };
}

/** O preço que vai no anúncio. A promoção traz de volta pro preço de venda. */
export const precoCheio = (p: PrecoDoAnuncio): number => Math.round((p.venda / (1 - p.desconto / 100)) * 100) / 100;

function lerCategoria(v: unknown): CategoriaEscolhida | null {
  const b = obj(v);
  const id = String(b.id ?? "").toUpperCase();
  return /^MLB\d{1,12}$/.test(id) ? { id, nome: linha(b.nome, 120), caminho: linha(b.caminho, 300), limiteTitulo: inteiro(b.limiteTitulo, 20, 255, LIMITE_TITULO), ...(b.sugerida === true ? { sugerida: true } : {}), ...(linha(b.procurada, 160) ? { procurada: linha(b.procurada, 160) } : {}), ...(linha(b.pesquisada, 160) ? { pesquisada: linha(b.pesquisada, 160) } : {}) } : null;
}

const link = (v: unknown) => { const t = linha(v, 600); return /^https:\/\/[^\s"<>]+$/i.test(t) ? t : ""; };

function lerProduto(v: unknown): ProdutoDoRascunho {
  const b = obj(v);
  return {
    estoqueId: linha(b.estoqueId, 120).replace(/\//g, ""), nome: linha(b.nome, 120), marca: linha(b.marca, 60), modeloReal: linha(b.modeloReal, 60),
    sobre: bloco(b.sobre, 6000), referencia: bloco(b.referencia, 8000), referenciaLink: link(b.referenciaLink),
    descricaoVisual: bloco(b.descricaoVisual, 1200), cores: lista(b.cores, 5, 30),
  };
}

const lerCanais = (v: unknown): CanalDoAnuncio[] => CANAIS.filter((c) => Array.isArray(v) && v.includes(c));
const lerSkus = (v: unknown): Record<CanalDoAnuncio, string> => { const b = obj(v); return { full: linha(b.full, 60), agencias: linha(b.agencias, 60) }; };
const lerMiniatura = (v: unknown) => { const t = String(v ?? ""); return t.length <= MAX_MINIATURA && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(t) ? t : ""; };

/** Reaproveita a leitura da resposta da IA: as mesmas travas valem pro que a tela manda. */
const lerDescricao = (v: unknown): PartesEscritas | null => (v ? lerAnuncio({ descricao: v })?.descricao ?? null : null);
const lerEstrategia = (v: unknown): Estrategia | null => (v ? lerAnuncio({ estrategia: v })?.estrategia ?? null : null);

export const chaveDoSlot = (n: number) => `i${n}`;

/**
 * As fotos do anúncio no ar que foram postas nesta posição. Não ficam guardadas
 * nas versões: saem da avaliação, e mudar a posição de uma foto é mudar uma linha.
 */
function doNoAr(n: NumeroDaImagem, refaz: Refaz | null, avaliacao: readonly NotaDaFoto[]): { versoes: VersaoDaImagem[]; boas: string[] } {
  const daqui = refaz ? avaliacao.filter((a) => a.n === n).flatMap((a) => { const f = refaz.fotos.find((x) => x.id === a.foto); return f ? [{ f, boa: a.boa }] : []; }) : [];
  return { versoes: daqui.map(({ f }) => ({ id: f.id, origem: "no_ar", em: 0, por: "", largura: f.largura, altura: f.altura })), boas: daqui.filter((d) => d.boa).map((d) => d.f.id) };
}

/** A imagem que vai pro anúncio. A que já estava no ar só vai se está marcada como boa, pela IA ou por quem monta. */
const qualVai = (guardadas: readonly VersaoDaImagem[], noAr: ReturnType<typeof doNoAr>, pedida: unknown): string =>
  (guardadas.some((x) => x.id === pedida) || noAr.boas.includes(String(pedida)) ? String(pedida) : guardadas[0]?.id ?? noAr.boas[0] ?? "");

function lerSlot(n: NumeroDaImagem, v: unknown, noAr: ReturnType<typeof doNoAr>): SlotDeImagem {
  const b = obj(v), t = obj(b.trabalho);
  const versoes = Object.entries(obj(b.versoes)).flatMap(([id, x]) => {
    const d = obj(x);
    // Sem data é resto: a conferência chegou depois de alguém apagar a imagem.
    if (!idLimpo(id) || !Number(d.em)) return [];
    const conferencia = lerConferencia(d.conferencia);
    return [{ id, origem: d.origem === "colada" ? "colada" as const : "gerada" as const, em: Number(d.em) || 0, por: linha(d.por, 120), largura: inteiro(d.largura, 0, 10_000, 0), altura: inteiro(d.altura, 0, 10_000, 0), ...(conferencia ? { conferencia } : {}) }];
  }).sort((a, z) => z.em - a.em);
  return {
    roteiro: lerRoteiro(n, b.roteiro), escolhida: qualVai(versoes, noAr, b.escolhida), versoes: [...versoes, ...noAr.versoes],
    trabalho: idLimpo(t.id) ? { id: String(t.id), desde: Number(t.desde) || 0, por: linha(t.por, 120), ...(t.erro ? { erro: linha(t.erro, 400) } : {}) } : null,
  };
}

export function lerRascunho(id: string, bruto: unknown): Rascunho {
  const b = obj(bruto), codigo = obj(b.codigo), imagens = obj(b.imagens), trava = obj(b.publicando);
  const produto = lerProduto(b.produto);
  const fotos = (Array.isArray(b.fotos) ? b.fotos : []).map(obj).filter((f) => idLimpo(f.id)).map((f) => ({ id: String(f.id), largura: inteiro(f.largura, 0, 10_000, 0), altura: inteiro(f.altura, 0, 10_000, 0) })).slice(0, MAX_FOTOS);
  const preco = lerPreco(b.preco), refaz = lerRefaz(b.refaz), avaliacao = refaz ? lerAvaliacao(b.avaliacao) : [];
  return {
    id, rev: Number(b.rev) || 0,
    situacao: b.situacao === "pronto" || b.situacao === "publicado" ? b.situacao : "montando", copia: lerCopia(b.copia),
    criadoEm: Number(b.criadoEm) || 0, criadoPor: linha(b.criadoPor, 120), atualizadoEm: Number(b.atualizadoEm) || 0, atualizadoPor: linha(b.atualizadoPor, 120),
    miniatura: lerMiniatura(b.miniatura), produto, fotos,
    fotoPrincipal: fotos.some((f) => f.id === b.fotoPrincipal) ? String(b.fotoPrincipal) : fotos[0]?.id ?? "",
    categoria: lerCategoria(b.categoria), dados: lerDados(b.dados), acompanha: lista(b.acompanha, 15, 100), acompanhaSugerido: lista(b.acompanhaSugerido, 12, 100),
    codigo: { gtin: linha(codigo.gtin, 20).replace(/\D/g, ""), motivoSemGtin: linha(codigo.motivoSemGtin, 30) },
    pacote: lerPacote(b.pacote), garantia: lerGarantia(b.garantia),
    estrategia: lerEstrategia(b.estrategia), titulos: lista(b.titulos, 6, 200), titulo: linha(b.titulo, 200), titulo2: linha(b.titulo2, 200),
    palavras: lista(b.palavras, 160, 40), modeloLivre: linha(b.modeloLivre, 600),
    descricao: lerDescricao(b.descricao), descricaoLivre: bloco(b.descricaoLivre, 20_000), numerosOk: lista(b.numerosOk, 60, 40),
    estilo: b.estilo === "rico" || b.estilo === "limpo" ? b.estilo : sugerirEstilo(produto.nome),
    imagens: Object.fromEntries(IMAGENS.map((i) => [i.n, lerSlot(i.n, imagens[chaveDoSlot(i.n)], doNoAr(i.n, refaz, avaliacao))])) as Record<NumeroDaImagem, SlotDeImagem>,
    canais: lerCanais(b.canais), skus: lerSkus(b.skus),
    preco, precoDefinido: Boolean(preco),
    publicacoes: (Array.isArray(b.publicacoes) ? b.publicacoes : []).map(obj).filter((p) => /^MLB\d+$/.test(String(p.mlb))).map((p) => ({
      canal: p.canal === "full" ? "full" as const : "agencias" as const, mlb: String(p.mlb), titulo: linha(p.titulo, 200), link: link(p.link), userProductId: linha(p.userProductId, 40), em: Number(p.em) || 0, por: linha(p.por, 120), avisos: lista(p.avisos, 10, 300),
    })),
    publicando: Number(trava.desde) ? { desde: Number(trava.desde), por: linha(trava.por, 120), ...(trava.duvida ? { duvida: linha(trava.duvida, 300) } : {}) } : null,
    refaz, avaliacao, escritoCom: linha(b.escritoCom, 40),
  };
}

/** Quem não vê o financeiro recebe só "já tem preço" ou "ainda não". */
export const semPreco = (r: Rascunho): Rascunho => ({ ...r, preco: null });

export type ResumoDoRascunho = Pick<Rascunho, "id" | "situacao" | "atualizadoEm" | "atualizadoPor" | "miniatura"> & { nome: string; titulo: string; /** A cor ou o sabor: é o que separa duas cópias na lista. */ variacao: string; imagensProntas: number; mlbs: string[]; /** Refaz um anúncio que já está no ar. */ refaz: { mlb: string; aplicadoEm: number } | null };

export function resumir(r: Rascunho): ResumoDoRascunho {
  return {
    id: r.id, situacao: r.situacao, atualizadoEm: r.atualizadoEm, atualizadoPor: r.atualizadoPor, miniatura: r.miniatura, nome: r.produto.nome, titulo: r.titulo,
    variacao: r.dados.filter((d) => d.situacao === "confirmado" && mudaNaVariacao(d)).map((d) => d.valor).join(", ").slice(0, 80),
    imagensProntas: IMAGENS.filter((i) => r.imagens[i.n].escolhida).length, mlbs: r.publicacoes.map((p) => p.mlb), refaz: r.refaz ? { mlb: r.refaz.mlb, aplicadoEm: r.refaz.aplicado?.em ?? 0 } : null,
  };
}

/** Aberto por engano: ninguém escreveu nem pôs nada. Pode sumir sem perguntar. */
export const estaVazio = (r: Rascunho): boolean =>
  r.situacao === "montando" && !r.fotos.length && !r.dados.length && !r.titulo && !r.descricao && !r.descricaoLivre && !Object.values(r.produto).some((v) => v.length)
  && !IMAGENS.some((i) => r.imagens[i.n].versoes.length || r.imagens[i.n].trabalho);

// ── o que a tela pode mudar ─────────────────────────────────────────────

/** Cada chave que a tela manda → como limpar. Chave fora daqui é ignorada. */
const SECOES: Record<string, (v: unknown) => unknown> = {
  copia: lerCopia, produto: lerProduto, miniatura: lerMiniatura, fotoPrincipal: idLimpo, categoria: lerCategoria, dados: lerDados,
  acompanha: (v) => lista(v, 15, 100), acompanhaSugerido: (v) => lista(v, 12, 100),
  codigo: (v) => { const b = obj(v); return { gtin: linha(b.gtin, 20).replace(/\D/g, ""), motivoSemGtin: linha(b.motivoSemGtin, 30) }; },
  pacote: lerPacote, garantia: lerGarantia, estrategia: lerEstrategia,
  titulos: (v) => lista(v, 6, 200), titulo: (v) => linha(v, 200), titulo2: (v) => linha(v, 200),
  palavras: (v) => lista(v, 160, 40), modeloLivre: (v) => linha(v, 600), descricao: lerDescricao, descricaoLivre: (v) => bloco(v, 20_000),
  numerosOk: (v) => lista(v, 60, 40), estilo: (v) => (v === "rico" ? "rico" : "limpo"), canais: lerCanais, skus: lerSkus, avaliacao: lerAvaliacao, escritoCom: (v) => linha(v, 40),
};

export type Mudanca = { caminho: string[]; valor: unknown };

/**
 * O pedido da tela vira uma lista de caminhos limpos pro banco. Preço só entra
 * pra quem vê o financeiro: a tela dos outros nem mostra o campo, mas é aqui que
 * a regra vale.
 */
export function lerMudancas(bruto: unknown, pode: { preco: boolean }): Mudanca[] {
  const b = obj(bruto);
  const saida: Mudanca[] = [];
  const campos = obj(b.campos), produtoInteiro = "produto" in b;
  // O Firestore recusa mandar "produto" e "produto.nome" juntos: com o inteiro, os campos entram nele.
  const completo: Bruto = produtoInteiro ? { ...b, produto: { ...obj(b.produto), ...campos } } : b;
  for (const [secao, ler] of Object.entries(SECOES)) if (secao in completo) saida.push({ caminho: [secao], valor: ler(completo[secao]) });
  // Um campo do produto por vez: a IA grava a aparência enquanto a pessoa digita o nome, e um não apaga o outro.
  if (!produtoInteiro && Object.keys(campos).length) { const limpo = lerProduto(campos) as unknown as Bruto; for (const k of Object.keys(limpo)) if (k in campos) saida.push({ caminho: ["produto", k], valor: limpo[k] }); }
  if (pode.preco && "preco" in b) saida.push({ caminho: ["preco"], valor: lerPreco(b.preco) });
  for (const [k, v] of Object.entries(obj(b.roteiros))) { const t = IMAGENS.find((i) => String(i.n) === k); if (t) saida.push({ caminho: ["imagens", chaveDoSlot(t.n), "roteiro"], valor: lerRoteiro(t.n, v) }); }
  for (const [k, v] of Object.entries(obj(b.escolhidas))) { const t = IMAGENS.find((i) => String(i.n) === k); if (t && idLimpo(v)) saida.push({ caminho: ["imagens", chaveDoSlot(t.n), "escolhida"], valor: idLimpo(v) }); }
  return saida;
}

/** O que muda na tela na hora, sem esperar o servidor responder. */
export function aplicarMudancas(r: Rascunho, bruto: unknown, pode: { preco: boolean }): Rascunho {
  const novo = structuredClone(r) as Rascunho;
  for (const { caminho, valor } of lerMudancas(bruto, pode)) {
    if (caminho[0] === "produto" && caminho[1]) (novo.produto as unknown as Bruto)[caminho[1]] = valor;
    else if (caminho[0] === "imagens") { const slot = novo.imagens[Number(caminho[1].slice(1)) as NumeroDaImagem]; if (caminho[2] === "roteiro") slot.roteiro = valor as RoteiroDaImagem; else slot.escolhida = String(valor); }
    else (novo as unknown as Bruto)[caminho[0]] = valor;
  }
  // Mudou a posição ou a nota de uma foto do ar: ela muda de lugar na hora.
  if (novo.refaz) for (const { n } of IMAGENS) {
    const slot = novo.imagens[n], guardadas = slot.versoes.filter((v) => v.origem !== "no_ar"), noAr = doNoAr(n, novo.refaz, novo.avaliacao);
    slot.escolhida = qualVai(guardadas, noAr, slot.escolhida);
    slot.versoes = [...guardadas, ...noAr.versoes];
  }
  novo.precoDefinido = pode.preco ? Boolean(novo.preco) : r.precoDefinido;
  return novo;
}

/**
 * Outra cor ou sabor do mesmo produto. O TÍTULO fica igual: é por ele que o ML
 * junta os anúncios na mesma página, com o seletor de cor. Fotos e imagens não
 * vêm (mostram a cor antiga), mas o roteiro delas vem. O dado que costuma mudar
 * volta a ser pergunta, e a resposta antiga fica em `copia` pra ser caçada nos
 * textos.
 */
export function duplicarRascunho(r: Rascunho): Bruto {
  const semImagem = Object.fromEntries(IMAGENS.map((i) => [chaveDoSlot(i.n), { roteiro: r.imagens[i.n].roteiro }]));
  const muda = (d: DadoDoProduto) => d.situacao === "confirmado" && mudaNaVariacao(d);
  return {
    copia: { de: r.produto.nome || r.titulo || "outro anúncio", titulo: r.titulo, antes: r.dados.filter(muda).map((d) => ({ nome: d.nome, valor: d.valor })) } satisfies Copia,
    produto: { ...r.produto, estoqueId: "", descricaoVisual: "", cores: [] },
    categoria: r.categoria,
    dados: r.dados.map((d) => (muda(d) ? { ...d, situacao: "a_confirmar" as const } : d)),
    acompanha: r.acompanha, codigo: { gtin: "", motivoSemGtin: r.codigo.motivoSemGtin }, pacote: r.pacote, garantia: r.garantia, estrategia: r.estrategia,
    titulos: r.titulos, titulo: r.titulo, titulo2: r.titulo2, palavras: r.palavras, modeloLivre: r.modeloLivre, descricao: r.descricao, descricaoLivre: r.descricaoLivre, numerosOk: r.numerosOk,
    estilo: r.estilo, imagens: semImagem, canais: r.canais, skus: { full: "", agencias: "" },
    // Custo digitado era do outro produto: aqui vale o do Estoque, ou digita de novo.
    preco: r.preco ? { venda: r.preco.venda, desconto: r.preco.desconto, tipo: r.preco.tipo } : null,
  };
}

export const partesCompletas = (r: Rascunho, especificacoes: PartesDaDescricao["especificacoes"]): PartesDaDescricao | null => (r.descricao ? { ...r.descricao, acompanha: r.acompanha, especificacoes } : null);

/** O trabalho ainda pode terminar? Passado o limite da função, morreu. */
export const trabalhando = (t: TrabalhoDaImagem | null, agora: number): boolean => Boolean(t && !t.erro && agora - t.desde < TRABALHO_VENCE_MS);

/** Os canais marcados que ainda não têm anúncio no ML. */
export const canaisQueFaltam = (r: Rascunho): CanalDoAnuncio[] => r.canais.filter((c) => !r.publicacoes.some((p) => p.canal === c));
