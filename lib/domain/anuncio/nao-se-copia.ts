import type { Pergunta } from "./dados-que-faltam";
import { semAcento } from "./palavras";

/**
 * O que não se copia de outro produto, por mais parecido que ele seja.
 *
 * Uma regra só pros três lugares que buscam dado fora: a ficha do anúncio novo, a
 * correção de quem já está no ar e a pesquisa na internet. O campo fica em branco
 * até alguém olhar o produto.
 *
 * As listas saíram dos campos de trinta categorias do Mercado Livre.
 */

const simples = (t: unknown) => semAcento(t).replace(/[^a-z0-9]+/g, " ").trim();
const nomes = (...partes: string[]) => new RegExp(`\\b(?:${partes.join("|")})\\b`);

/** Só daquele produto, ou de quem vende: copiar seria anunciar outra coisa. Registro e certificado, nunca. */
const SO_DELE = nomes(
  "marcas?", "linha", "fabricante", "colecao", "personage(?:m|ns)", "licenca", "desenho", "edicao", "versao", "codigo", "mpn", "numero de peca",
  "registro", "certifica\\w*", "homologa\\w*", "anvisa", "inmetro", "anatel", "validade", "lote", "origem", "pais", "garantia", "formato de venda", "kit",
);
/** Muda de uma variação pra outra do mesmo produto, ou de um pacote pra outro. */
const DESTA_OFERTA = nomes(
  "cor(?:es)?", "tom", "temas?", "sabor(?:es)?", "fragrancia", "aroma", "estampa", "modelos?", "nome", "compativ(?:el|eis)", "compatibilidade",
  "unidades", "pecas", "pares", "itens", "produtos", "pacotes", "embalagens", "acompanha", "inclus[ao]s?", "incluid[ao]s?", "conteudo",
);
/** Está na embalagem, e cada marca tem o seu. Quinze ervas "sem glúten" não dizem nada desta, e quem é celíaco acredita no que está escrito. */
const SO_NA_EMBALAGEM = nomes(
  "organic[ao]s?", "gluten", "lactose", "vegan[ao]s?", "vegetarian[ao]s?", "ingredientes?", "composicao", "alergen\\w*", "hipoalergenic[ao]s?", "livre de", "contem", "parabenos?", "testad[ao]s?",
  "natural", "integral", "diet", "light", "zero", "acucar", "transgenic[ao]s?", "kosher", "halal", "nutriciona(?:l|is)", "porc(?:ao|oes)", "aminoacidos?", "proteinas?", "calorias",
  "beneficios?", "func(?:ao|oes)", "indicac(?:ao|oes)", "contraindicac(?:ao|oes)", "efeitos?", "saude", "gestac(?:ao|oes)", "gestantes?", "leporino", "necessidades especiais", "idade", "faixa etaria", "etapa",
  "eficiencia energetica", "consumo", "autonomia", "capacidade da bateria", "ruido", "tempo de",
);
/** Errado, queima o aparelho ou machuca alguém: a cadeira que não aguenta o peso, o pote que derrete. */
const MACHUCA = nomes("voltagem", "tensao", "bivolt", "peso maximo", "carga", "suporta(?:d[ao])?", "resistentes?", "calor", "temperaturas?", "micro ?ondas", "lava ?loucas", "forno", "fogo", "antichamas?", "bpa", "a?toxic[ao]s?", "fps", "protecao (?:solar|uv)");

/** Nem o nome do produto responde: é cadastro da oferta. */
export const soDele = (nome: unknown): boolean => SO_DELE.test(simples(nome));
/** Este dado só vale do próprio produto. */
export const naoSeCopia = (nome: unknown): boolean => { const n = simples(nome); return [SO_DELE, DESTA_OFERTA, SO_NA_EMBALAGEM, MACHUCA].some((r) => r.test(n)); };
/** O mesmo, pro dado que falta numa descrição: basta um dos nomes dele. Ali, "Inclui" e "Quantidade" são o que vem na caixa. */
export const soOlhandoOProduto = (p: Pick<Pergunta, "rotulo" | "nomes">): boolean => [p.rotulo, ...p.nomes].some((n) => naoSeCopia(n) || /^(?:inclui\b|quantidade$)/.test(simples(n)));
