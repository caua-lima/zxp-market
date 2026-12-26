import { fichaDoCanal, textosFinais, type Passo } from "./conferencia";
import type { FichaDaCategoria } from "./ficha";
import { FRETE_GRATIS_DESDE } from "./preco";
import { precoCheio, prazoDaGarantia, type CanalDoAnuncio, type Garantia, type Rascunho } from "./rascunho";
import { semAcento } from "./palavras";

/**
 * O pedido que cria o anúncio no Mercado Livre, e a leitura do que ele responde.
 *
 * ─── PAUSADO ────────────────────────────────────────────────────────────
 * Vai sempre com estoque 0: o ML cria o anúncio já pausado ("sem estoque") e
 * ninguém consegue comprar. Quem ativa é o dono, pondo estoque.
 *
 * ─── FULL E AGÊNCIAS SÃO DOIS ANÚNCIOS ──────────────────────────────────
 * O Full não se escolhe na criação: o anúncio passa a ser Full quando o dono
 * manda estoque pra lá. Os dois nascem iguais, com SKU e TÍTULO diferentes. O
 * título importa: com título e ficha iguais o ML junta os dois num produto só
 * e o estoque passa a ser um.
 *
 * ─── CONTA NO MODELO NOVO ───────────────────────────────────────────────
 * Vendedor com a marca `user_product_seller` manda `family_name` e o ML monta o
 * título. Nos outros, `title`.
 */

/** Ids do Mercado Livre Brasil pro tipo de garantia. */
const TIPO_DE_GARANTIA = { vendedor: { value_id: "2230280", value_name: "Garantia do vendedor" }, fabrica: { value_id: "2230279", value_name: "Garantia de fábrica" }, sem: { value_id: "6150835", value_name: "Sem garantia" } } as const;

function termosDeVenda(g: Garantia) {
  const tipo = { id: "WARRANTY_TYPE", ...TIPO_DE_GARANTIA[g.tipo] };
  return g.tipo === "sem" ? [tipo] : [tipo, { id: "WARRANTY_TIME", value_name: prazoDaGarantia(g) }];
}

export type EntradaDaPublicacao = { r: Rascunho; ficha: FichaDaCategoria; canal: CanalDoAnuncio; /** Ids das imagens já no ML, na ordem. */ fotos: readonly string[]; contaNova: boolean };

/**
 * Pra perguntar antes de subir as imagens. Sem foto nenhuma o validador recusa
 * sempre, e não dá pra saber se o resto passaria. É do próprio ML, e nada sobe.
 */
export const FOTO_SO_PRA_CONFERIR = "https://http2.mlstatic.com/storage/categories-api/images/72e2ea5e-8557-4c2d-95d3-d51bfdcbc63e.png";

export function montarPublicacao({ r, ficha, canal, fotos, contaNova }: EntradaDaPublicacao): Record<string, unknown> {
  if (!r.categoria || !r.preco) throw new Error("anúncio sem categoria ou sem preço");
  const { titulo } = textosFinais(r, ficha, canal), preco = precoCheio(r.preco);
  return {
    ...(contaNova ? { family_name: titulo } : { title: titulo }),
    category_id: r.categoria.id, price: preco, currency_id: "BRL", available_quantity: 0, buying_mode: "buy_it_now", condition: "new", listing_type_id: r.preco.tipo,
    pictures: fotos.map((f) => (f.startsWith("https://") ? { source: f } : { id: f })), attributes: fichaDoCanal(r, ficha, canal).atributos, sale_terms: termosDeVenda(r.garantia),
    shipping: { mode: "me2", local_pick_up: false, free_shipping: preco >= FRETE_GRATIS_DESDE },
  };
}

// ── o que o ML respondeu ────────────────────────────────────────────────

export type ErroDoML = { codigo: string; texto: string; /** Onde resolver. */ passo: Passo; /** Só aviso: não impede publicar. */ aviso: boolean };

type Bruto = Record<string, unknown>;
const obj = (v: unknown): Bruto => (v && typeof v === "object" && !Array.isArray(v) ? (v as Bruto) : {});

/** Nome de gente pros atributos que não estão na lista de campos da ficha. */
const NOMES: Record<string, string> = {
  GTIN: "Código de barras", EMPTY_GTIN_REASON: "Por que não tem código de barras", MODEL: "Modelo", BRAND: "Marca", SELLER_SKU: "SKU",
  SELLER_PACKAGE_HEIGHT: "Altura do pacote", SELLER_PACKAGE_WIDTH: "Largura do pacote", SELLER_PACKAGE_LENGTH: "Comprimento do pacote", SELLER_PACKAGE_WEIGHT: "Peso do pacote",
};

const PASSO_PELO_CODIGO: readonly [RegExp, Passo, string][] = [
  [/package/, "ficha", "O Mercado Livre não aceitou as medidas do pacote. Confira altura, largura, comprimento e peso."],
  [/picture|image|thumbnail/, "imagens", "O Mercado Livre não aceitou uma das imagens."],
  [/title|family_name/, "textos", "O Mercado Livre não aceitou o título."],
  [/warranty|sale_term/, "ficha", "O Mercado Livre não aceitou a garantia."],
  [/price|listing_type/, "preco", "O Mercado Livre não aceitou o preço ou o tipo de anúncio."],
  [/category/, "ficha", "O Mercado Livre não aceitou a categoria."],
  [/shipping|logistic/, "publicar", "O Mercado Livre não aceitou o envio."],
  [/unable_to_list|seller|user/, "publicar", "A conta do Mercado Livre não pode publicar agora. Veja se há algum aviso na conta."],
];

/** Vem em todo anúncio de conta que não usa o envio antigo (ME1). Não pede nada de ninguém. */
const SEM_IMPORTANCIA: ReadonlySet<string> = new Set(["shipping.lost_me1_by_user"]);

/** Avisos que já vi o ML dar, em palavras de gente. */
const AVISOS: Record<string, [Passo, string]> = {
  "shipping.free_shipping.cost_exceeded": ["preco", "O frete custa mais que o preço de venda. Confira o preço."],
  "item.shipping.mandatory_free_shipping": ["preco", "Neste preço o frete grátis é obrigatório. A conta do passo Preço já considera."],
};

/**
 * Cada motivo da recusa vira uma frase e o passo onde resolver. O que não
 * conheço aparece com as palavras do ML, em vez de "erro desconhecido". Aviso não
 * impede de publicar, e a frase diz isso.
 */
export function traduzirErrosDoML(corpo: unknown, status: number, ficha: FichaDaCategoria | null): ErroDoML[] {
  const b = obj(corpo);
  if (status === 401) return [{ codigo: "sem_token", texto: "A conta do Mercado Livre está desconectada. Conecte de novo e tente outra vez.", passo: "publicar", aviso: false }];
  if (status === 429) return [{ codigo: "ocupado", texto: "O Mercado Livre pediu pra esperar um pouco. Tente de novo em um minuto.", passo: "publicar", aviso: false }];
  if (status === 0 || status >= 500) return [{ codigo: "sem_resposta", texto: "O Mercado Livre não respondeu.", passo: "publicar", aviso: false }];
  const nome = (id: string) => ficha?.campos.find((c) => c.id === id)?.nome ?? NOMES[id] ?? id;
  const causas = (Array.isArray(b.cause) ? b.cause : []).map(obj).filter((c) => c.code || c.message);
  const lista = causas.length ? causas : [{ code: b.error, message: b.message, type: "error" }];
  const saida = lista.map((c): ErroDoML => {
    const codigo = String(c.code ?? ""), mensagem = String(c.message ?? "").replace(/\s+/g, " ").trim(), aviso = String(c.type ?? "error") === "warning";
    const ids = [...new Set([...mensagem.matchAll(/\[([A-Z][A-Z0-9_, ]+)\]/g)].flatMap((m) => m[1].split(/[, ]+/)).filter((id) => id && !/^MLB?\d*$/.test(id)))];
    const disse = mensagem ? ` Ele disse: "${mensagem.slice(0, 220)}"` : "";
    if (aviso && AVISOS[codigo]) return { codigo, passo: AVISOS[codigo][0], aviso, texto: AVISOS[codigo][1] };
    if (/missing/.test(codigo) && ids.length) {
      const semCodigo = ids.some((id) => id === "GTIN" || id === "EMPTY_GTIN_REASON");
      return { codigo, passo: ids.every((id) => id === "MODEL") ? "textos" : "ficha", aviso, texto: semCodigo && ids.length === 1 ? "Falta o código de barras, ou dizer por que o produto não tem." : `Falta preencher: ${ids.map(nome).join(", ")}.` };
    }
    // Olha o código primeiro; a frase só decide quando o código é genérico.
    const regra = PASSO_PELO_CODIGO.find(([re]) => re.test(semAcento(codigo))) ?? (ids.length ? undefined : PASSO_PELO_CODIGO.find(([re]) => re.test(semAcento(mensagem))));
    if (ids.length && !regra) return { codigo, passo: "ficha", aviso, texto: `O Mercado Livre não aceitou "${ids.map(nome).join('", "')}".${disse}` };
    if (aviso) return { codigo, passo: regra?.[1] ?? "publicar", aviso, texto: `O Mercado Livre deixou um aviso, que não impede de publicar.${disse}` };
    if (regra) return { codigo, passo: regra[1], aviso, texto: `${regra[2]}${disse}` };
    return { codigo: codigo || "recusado", passo: "publicar", aviso, texto: `O Mercado Livre recusou.${disse}` };
  });
  return saida.filter((e, i) => !SEM_IMPORTANCIA.has(e.codigo) && saida.findIndex((x) => x.texto === e.texto) === i);
}

/** Conferindo antes de subir as imagens, o ML reclama que faltam. Isso não é problema do anúncio. */
export const semErroDeImagem = (erros: readonly ErroDoML[]): ErroDoML[] => erros.filter((e) => e.passo !== "imagens");
