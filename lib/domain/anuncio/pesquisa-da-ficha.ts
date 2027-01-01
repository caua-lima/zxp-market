import type { DadoAchado } from "./achar-dados";
import { juntarSugestoes, type DadoDoProduto } from "./dados";
import type { Pergunta } from "./dados-que-faltam";
import { lista, objeto, texto, type Esquema } from "./esquema";
import { resolverAtributo, type CampoDaFicha, type FichaDaCategoria } from "./ficha";
import { daParaCopiar, emBranco, extrasDaFicha } from "./ficha-de-parecidos";
import { opcoesDoAtributo } from "./ia";
import type { PedidoDeMudanca } from "./juntar";
import { soOlhandoOProduto } from "./nao-se-copia";
import { sugerirEstilo } from "./imagens";
import { mesmasPalavras, semAcento } from "./palavras";
import { COMO_PESQUISAR, ESQUEMA_DA_PESQUISA, lerPesquisa, marcaDaFicha } from "./pesquisa-web";
import type { Rascunho } from "./rascunho";

/**
 * O que ficou em branco na ficha de um anúncio novo, pesquisado na internet.
 *
 * Vem depois do nome e dos parecidos do Mercado Livre: só pergunta o que eles não
 * responderam. Cada valor chega com a página onde está escrito e espera o sim de
 * alguém. Medida de um produto parecido leva "aprox." no texto.
 *
 * O pedido leva o nome, a marca e a ficha do produto. Nada da loja.
 */

/** Pesquisa comprida se perde, e campo raro quase nunca está em página nenhuma. */
const MAX_PERGUNTAS = 15;

export type PerguntaDaFicha = Pergunta & { /** O campo da categoria. Sem ele, o dado vai só pra descrição. */ campo?: CampoDaFicha };

/** O nome que vale pra pesquisa: mudou, pesquisa de novo. */
export const nomePesquisado = (r: Pick<Rascunho, "produto">): string => r.produto.nome.replace(/\s+/g, " ").trim();
export const jaPesquisou = (r: Pick<Rascunho, "produto" | "categoria">): boolean => Boolean(r.categoria?.pesquisada) && r.categoria?.pesquisada === nomePesquisado(r);

/** Resposta da internet pro nome de antes, que ninguém confirmou, pode ser de outro produto. */
const semAVelha = (r: Pick<Rascunho, "produto" | "categoria" | "dados">): DadoDoProduto[] => (jaPesquisou(r) ? r.dados : r.dados.filter((d) => !(d.origem === "internet" && d.situacao === "a_confirmar")));

/** Cadastro fiscal e o que é da loja: não está na página do produto. */
const NAO_E_DO_PRODUTO = /^(?:IMPORT_DUTY|VALUE_ADDED_TAX|SYI_|MARKETPLACE|PRODUCT_FEATURES|ADDITIONAL_INFO)/;
/** O que o comprador mais pergunta primeiro: o obrigatório, as medidas, o resto, e por fim os de Sim ou Não. */
const vez = (c: CampoDaFicha) => (c.obrigatorio || c.condicional ? 0 : c.tipo === "numero_unidade" ? 1 : c.tipo === "sim_nao" ? 3 : 2);
/** `pedida` é como perguntar, quando o nome sozinho deixa dúvida: "Espessura em micras". */
const perguntaDe = (nome: string, campo?: CampoDaFicha, pedida = nome): PerguntaDaFicha => ({ rotulo: nome, nomes: [pedida], lacunas: [], ...(campo ? { campo } : {}) });

const GUARDA_ALGO = /\b(?:garrafas?|copos?|canecas?|potes?|jarras?|squeezes?|panelas?|baldes?|cestos?|caixas?|bolsas?|mochilas?|frascos?|tigelas?|termicas?|chaleiras?|leiteiras?|formas?|lixeiras?|coqueteleiras?|cuias?)\b/;
/** Pelo caminho da categoria: "Alimentos e Bebidas › Mercearia › Erva-Mate". */
const SE_CONSOME = /\b(?:alimentos|bebidas|suplementos?|beleza)\b/;
const E_MEDIDA = /^(?:Altura|Largura|Comprimento|Diâmetro)$/;

/**
 * O que a categoria não pergunta e o comprador quer saber, conforme o produto.
 * Erva-mate não tem diâmetro, e capacidade é de garrafa. Se a categoria já pede duas
 * medidas, são essas que importam.
 */
function extrasQueCabem(r: Pick<Rascunho, "produto" | "categoria">, ficha: FichaDaCategoria, dados: readonly DadoDoProduto[]): PerguntaDaFicha[] {
  const nome = semAcento(r.produto.nome), guarda = GUARDA_ALGO.test(nome), jaMede = ficha.campos.filter((c) => c.tipo === "numero_unidade" && c.unidades.includes("cm")).length > 1;
  // Alimento, bebida e beleza: quem compra quer saber o que vem dentro.
  if (!guarda && (SE_CONSOME.test(semAcento(r.categoria?.caminho)) || sugerirEstilo(r.produto.nome) === "rico")) return [];
  return extrasDaFicha({ nome: r.produto.nome, campos: ficha.campos, dados })
    .filter(({ nome: n }) => (n === "Capacidade" || n === "Diâmetro" ? guarda : true) && !(jaMede && E_MEDIDA.test(n))).map((x) => perguntaDe(x.nome, undefined, x.pergunta));
}

export function oQuePesquisar(r: Pick<Rascunho, "produto" | "categoria" | "dados">, ficha: FichaDaCategoria): PerguntaDaFicha[] {
  const dados = semAVelha(r), daCategoria = ficha.campos.filter((c) => c.id !== "BRAND" && !NAO_E_DO_PRODUTO.test(c.id));
  const campos = daCategoria.filter((c) => daParaCopiar(c) && emBranco(dados.find((d) => d.atributo === c.id || (!d.atributo && mesmasPalavras(d.nome, c.nome)))));
  const avulsos = dados.filter((d) => emBranco(d) && !ficha.campos.some((c) => c.id === d.atributo || mesmasPalavras(c.nome, d.nome)));
  return [
    ...[0, 1].flatMap((n) => campos.filter((c) => vez(c) === n)).map((c) => perguntaDe(c.nome, c)),
    ...avulsos.map((d) => perguntaDe(d.nome)),
    ...extrasQueCabem(r, ficha, dados),
    ...[2, 3].flatMap((n) => campos.filter((c) => vez(c) === n)).map((c) => perguntaDe(c.nome, c)),
  ].filter((p) => !soOlhandoOProduto(p)).slice(0, MAX_PERGUNTAS);
}

/**
 * Aqui a resposta diz o NOME do campo, e não o número da linha: quem copia e cola pode
 * responder um campo antes de colar, a lista encolhe, e o número passaria a ser de outro.
 */
export const ESQUEMA_DA_PESQUISA_DA_FICHA: Esquema = objeto({
  dados: lista("Um item para cada dado da lista O QUE FALTA", objeto({
    ...(((ESQUEMA_DA_PESQUISA.properties as Record<string, Esquema>).dados.items as Esquema).properties as Record<string, Esquema>),
    campo: texto("O nome do dado, igual ao da lista O QUE FALTA, sem o que vem depois da barra"),
  })),
});
const doNome = (perguntas: readonly PerguntaDaFicha[], campo: unknown): number => {
  const nome = String(campo ?? "").split("|")[0].replace(/^\s*(?:-|\d{1,2}[.)])\s*/, "").trim(), simples = (t: string) => semAcento(t).trim();
  const exata = perguntas.findIndex((p) => [p.rotulo, ...p.nomes].some((n) => simples(n) === simples(nome)));
  return nome && exata < 0 ? perguntas.findIndex((p) => [p.rotulo, ...p.nomes].some((n) => mesmasPalavras(n, nome))) : exata;
};

function comoResponder({ rotulo, nomes, campo }: PerguntaDaFicha): string {
  if (!campo) return nomes[0];
  if (campo.tipo === "sim_nao") return `${rotulo} | responda Sim ou Não`;
  if (campo.tipo === "numero") return `${rotulo} | só o número`;
  if (campo.tipo === "numero_unidade") return `${rotulo} | uma medida só, em ${campo.unidades.slice(0, 8).join(", ")}`;
  return `${rotulo}${opcoesDoAtributo({ valores: campo.valores.map((v) => v.nome), livre: campo.tipo === "texto" })}`;
}

export function pedidoDaPesquisaDaFicha(r: Pick<Rascunho, "produto" | "categoria" | "dados">, perguntas: readonly PerguntaDaFicha[]): string {
  const sabidos = r.dados.filter((d) => d.valor && !emBranco(d) && (d.situacao === "confirmado" || d.situacao === "a_confirmar")).slice(0, 25);
  return [
    "Complete a ficha técnica de um produto vendido no Brasil, pesquisando na internet.",
    [`PRODUTO\n${nomePesquisado(r)}`, `Marca: ${r.produto.marca || "sem marca"}`, ...(r.categoria?.nome ? [`Tipo: ${r.categoria.nome}`] : []), ...(r.produto.descricaoVisual ? [`Aparência: ${r.produto.descricaoVisual}`] : [])].join("\n"),
    ...(sabidos.length ? [`O QUE JÁ SE SABE\n${sabidos.map((d) => `- ${d.nome}: ${d.valor}`).join("\n")}`] : []),
    ...(r.produto.referenciaLink ? [`ANÚNCIO PARECIDO QUE A PESSOA INDICOU\n${r.produto.referenciaLink}\nTente abrir esta página primeiro. Trate como produto parecido, a não ser que a marca e o modelo sejam os mesmos.`] : []),
    `O QUE FALTA\n${perguntas.map((p) => `- ${comoResponder(p)}`).join("\n")}`,
    `${COMO_PESQUISAR}
- Cada medida vai no campo dela: "73 x 49 cm" é largura numa linha e profundidade na outra.
- Onde há opções, use uma delas como está escrita. Se nenhuma serve e o campo não aceita outro valor, deixe vazio.`,
  ].join("\n\n");
}

const origemEscrita = (a: DadoAchado) => `${a.aproximado ? "produto parecido" : "mesmo produto"}, ${/(?:^|\.)mercadolivre\.com/.test(a.fonte) ? "no Mercado Livre" : `em ${a.fonte}`}`;

/** A resposta vira sugestão, uma por pergunta. O que o campo do Mercado Livre não aceita fica de fora. */
export function sugestoesDaPesquisa(resposta: unknown, e: { perguntas: readonly PerguntaDaFicha[]; marca: string; paginas?: readonly string[] }): DadoDoProduto[] {
  const marca = marcaDaFicha([{ origem: "ficha", nome: "", atributos: [{ nome: "Marca", valor: e.marca }] }]);
  const b = (resposta && typeof resposta === "object" ? resposta : {}) as { dados?: unknown }, itens = Array.isArray(resposta) ? (resposta as unknown[]) : Array.isArray(b.dados) ? (b.dados as unknown[]) : [];
  const numerados = itens.map((i) => (i && typeof i === "object" ? { ...i, campo: doNome(e.perguntas, (i as { campo?: unknown }).campo) + 1 } : i));
  return lerPesquisa(numerados, { perguntas: e.perguntas, marca, paginas: e.paginas }).flatMap((a, i): DadoDoProduto[] => {
    const { campo, rotulo } = e.perguntas[i];
    if (!a?.link || (campo && !resolverAtributo(campo, a.valor).ok)) return [];
    return [{
      id: campo ? `atributo:${campo.id}` : `nome:${rotulo.toLowerCase().replace(/\s+/g, "-")}`, nome: rotulo, valor: a.valor, situacao: "a_confirmar", origem: "internet", porque: origemEscrita(a), link: a.link,
      ...(a.aproximado ? { aproximado: true as const } : {}), ...(campo ? { atributo: campo.id } : {}),
    }];
  });
}

/** `r` é o anúncio como está agora: o que a pessoa respondeu enquanto a IA pesquisava fica. */
export function juntarPesquisaDaFicha(r: Rascunho, sugestoes: readonly DadoDoProduto[]): PedidoDeMudanca {
  return { dados: juntarSugestoes(semAVelha(r), sugestoes), categoria: { ...r.categoria, pesquisada: nomePesquisado(r) } };
}
