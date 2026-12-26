import { acharDados, chaveDoValor, ehKit, ehPalpite, fichaDoNome, valorDe, type FonteDeDados } from "./achar-dados";
import { mudaNaVariacao } from "./copia";
import { VEIO_PRONTO, type DadoDoProduto } from "./dados";
import { resolverAtributo, type CampoDaFicha } from "./ficha";
import { chaveDaPalavra, mesmasPalavras, palavrasDe, PALAVRAS_SOLTAS, semAcento } from "./palavras";

/**
 * Completa a ficha de um anúncio novo com o que está no nome dele e com o que
 * produtos parecidos já dizem no Mercado Livre.
 *
 * Quem cadastra não sabe se o saco tem válvula nem quanto mede o varal aberto, e a
 * categoria pergunta. Dos parecidos vale o que dois ou mais dizem igual: um sozinho
 * pode ter errado. Com o código de barras é o mesmo produto, e um basta.
 *
 * Tudo chega como sugestão, esperando o sim de alguém. O que a pessoa respondeu e
 * o que a IA leu na foto ou no texto do fornecedor não é trocado.
 */

const simples = (t: unknown) => semAcento(t).replace(/[^a-z0-9]+/g, " ").trim();

/** O que é só daquele produto, ou da oferta dele: copiar seria anunciar outra coisa. Registro e certificado, nunca. */
const SO_DELE = /\b(?:marca|linha|fabricante|colecao|personagens?|licenca|desenho|edicao|versao|codigo|mpn|registro|certifica\w*|homologa\w*|anvisa|inmetro|anatel|validade|lote|origem|pais|garantia|formato de venda|kit)\b/;
const SO_DELE_ID = /^(?:SALE_FORMAT|PIECES_NUMBER|ITEMS_NUMBER)$|^UNITS_PER_|_PER_PACK|^PACK(?:S|AGES)?_|_ID$|REGISTRATION|CERTIFICATION|HOMOLOGATION/;
/**
 * O que a lei manda ler na embalagem, e o que machuca se estiver errado. Quinze ervas
 * "sem glúten" não dizem nada desta, e quem é celíaco acredita no que está escrito.
 */
const SO_NA_EMBALAGEM = /\b(?:organic[ao]s?|gluten|lactose|vegan[ao]s?|vegetarian[ao]s?|ingredientes?|composicao|alergen\w*|hipoalergenic[ao]s?|livre de|contem|parabenos?|testad[ao]s?|natural|integral|diet|light|zero|acucar|bpa|a?toxic[ao]s?|transgenic[ao]s?|kosher|halal|idade|faixa etaria|beneficios?|indicac(?:ao|oes)|contraindicac(?:ao|oes)|efeitos?|voltagem|tensao|bivolt)\b/;
const daOferta = (c: CampoDaFicha) => SO_DELE.test(simples(c.nome)) || SO_DELE_ID.test(c.id);
const daParaCopiar = (c: CampoDaFicha) => !daOferta(c) && !SO_NA_EMBALAGEM.test(simples(c.nome)) && !mudaNaVariacao({ nome: c.nome, atributo: c.id });

/** Acompanha a medida do produto: só vale de quem tem a mesma. O resto é do tipo dele. */
const mudaComOTamanho = (c: CampoDaFicha) => c.tipo === "numero" || c.tipo === "numero_unidade" || /\b(?:medidas?|dimensoes|capacidade|volume|peso|largura|altura|comprimento|profundidade|diametro|quantidade|numero)\b/.test(simples(c.nome));

const MATERIAL = /^materia(?:l|is)(?: principal| principais)?$/;
const mesmoCampo = (campo: string, deles: string) => mesmasPalavras(campo, deles) || (MATERIAL.test(simples(campo)) && MATERIAL.test(simples(deles)));

type Voto = { valor: string; chave: string };

/** O que esta ficha responde neste campo, se o Mercado Livre aceitar a resposta aqui. */
function votoDe(campo: CampoDaFicha, f: FonteDeDados): Voto | null {
  for (const a of [...f.atributos, ...fichaDoNome(f.nome)]) {
    if (!mesmoCampo(campo.nome, a.nome)) continue;
    // Em "É elétrico", "Não" é resposta. Nos outros campos é o mesmo que vazio.
    const limpo = campo.tipo === "sim_nao" ? a.valor.trim() : valorDe(a);
    // Se a lista da categoria não conhece o nome por extenso, vale o que eles escreveram.
    const lido = [limpo, limpo && a.valor.trim()].find((v) => v && resolverAtributo(campo, v).ok), r = lido ? resolverAtributo(campo, lido) : null;
    if (!lido || !r?.ok) continue;
    const valor = campo.tipo === "numero_unidade" || campo.varios ? lido : r.atributo.value_name ?? lido;
    return { valor, chave: r.atributo.value_id ? `id ${r.atributo.value_id}` : chaveDoValor(valor) };
  }
  return null;
}

// ── o que o nome já diz ─────────────────────────────────────────────────

const PEDE_CONTEUDO = /^(?:capacidade|volume|peso liquido|peso da unidade|conteudo)\b/;
const dizAlgo = (s: string) => s.split(" ").some((p) => p.length > 1 && !PALAVRAS_SOLTAS.has(p));

/**
 * "Erva Mate Tereré Menta 500g" já responde o tipo, o sabor e o peso. A lista da
 * categoria é curta, então as respostas dos parecidos ensinam que palavra procurar.
 */
function noNome(campo: CampoDaFicha, nome: string, deles: readonly Voto[]): string {
  // "Espremedor de Laranja" não é laranja.
  if (campo.tipo === "sim_nao" || campo.tipo === "numero" || /\bcor(?:es)?\b/.test(simples(campo.nome))) return "";
  if (campo.tipo === "numero_unidade") {
    if (!PEDE_CONTEUDO.test(simples(campo.nome))) return "";
    const medidas = [...nome.matchAll(/(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*(\p{L}+)/gu)].map((m) => valorDe({ nome: campo.nome, valor: `${m[1]} ${m[2]}` })).filter((v) => v && resolverAtributo(campo, v).ok);
    return medidas.length === 1 ? medidas[0] : "";
  }
  const material = MATERIAL.test(simples(campo.nome)) ? fichaDoNome(nome).find((a) => a.nome === "Material")?.valor : "";
  if (material && resolverAtributo(campo, material).ok) return material;
  const escrito = ` ${simples(nome)} `, achados = new Map<string, string>();
  for (const v of [...campo.valores.map((x) => x.nome), ...deles.flatMap((x) => (campo.varios ? x.valor.split(/,\s*/) : [x.valor]))]) { const s = simples(v); if (dizAlgo(s) && escrito.includes(` ${s} `) && !achados.has(s)) achados.set(s, v); }
  // "Menta" e "Menta e Limão": vale o mais inteiro. Dois que não se contêm, só onde cabem dois.
  const inteiros = [...achados].filter(([s]) => ![...achados.keys()].some((o) => o !== s && ` ${o} `.includes(` ${s} `))).map(([, v]) => v);
  return inteiros.length === 1 || campo.varios ? inteiros.slice(0, 3).join(", ") : "";
}

// ── o que os parecidos dizem ────────────────────────────────────────────

/** Pelo menos dois iguais, que sejam a maioria e o dobro de qualquer outra resposta: 2 de 7 é coincidência. */
function maisVotado(votos: readonly Voto[]): { valor: string; porque: string } | null {
  const grupos = new Map<string, Voto[]>();
  for (const v of votos) grupos.set(v.chave, [...(grupos.get(v.chave) ?? []), v]);
  const [maior, segundo] = [...grupos.values()].sort((a, b) => b.length - a.length);
  if (!maior || maior.length < 2 || maior.length * 2 <= votos.length || maior.length < 2 * (segundo?.length ?? 0)) return null;
  return { valor: maior[0].valor, porque: `igual em ${maior.length}${maior.length < votos.length ? ` de ${votos.length}` : ""} no Mercado Livre` };
}

// ── o que a categoria não pergunta ──────────────────────────────────────

/** O comprador quer saber, e nem toda categoria tem o campo: vai pra descrição. */
const EXTRAS: readonly { nome: string; pergunta?: string; so?: RegExp }[] = [
  { nome: "Material" }, { nome: "Espessura", pergunta: "Espessura em micras", so: /\b(?:embalage(?:m|ns)|sac(?:o|ola)s?|bobinas?|filmes?|plastic[oa]s?|lonas?)\b/ },
  { nome: "Peso" }, { nome: "Capacidade" }, { nome: "Altura" }, { nome: "Largura" }, { nome: "Comprimento" }, { nome: "Diâmetro" },
];
const primeira = (nome: string) => chaveDaPalavra(palavrasDe(nome)[0]);
/** "Peso máximo suportado" não é o peso do produto. */
const falaDe = (nome: string, extra: string) => primeira(nome) === primeira(extra) && !/^peso (?:maximo|suportado)/.test(simples(nome));
const E_MEDIDA = /^(?:Altura|Largura|Comprimento|Diâmetro)$/;

const sugestao = (d: { nome: string; atributo?: string; valor: string; origem: "nome" | "parecidos" | "catalogo"; porque?: string }): DadoDoProduto => ({
  id: d.atributo ? `atributo:${d.atributo}` : `nome:${simples(d.nome).replace(/ /g, "-")}`, nome: d.nome, valor: d.valor, situacao: "a_confirmar", origem: d.origem, ...(d.porque ? { porque: d.porque } : {}), ...(d.atributo ? { atributo: d.atributo } : {}),
});
const MESMO_CODIGO = "mesmo código de barras";

export function sugerirPelaFicha(e: { nome: string; pesoDoPacote?: number; campos: readonly CampoDaFicha[]; dados: readonly DadoDoProduto[]; fontes: readonly FonteDeDados[] }): DadoDoProduto[] {
  const somosKit = ehKit({ nome: e.nome, atributos: [] }), doCodigo = e.fontes.filter((f) => f.origem === "catalogo"), parecidos = e.fontes.filter((f) => f.origem === "parecidos");
  /** Palpite da IA cede lugar; o resto, só se estiver em branco. */
  const aberto = (d: DadoDoProduto | undefined) => !d || (d.situacao === "a_confirmar" && (!d.valor || d.origem === "suposicao"));
  const saida: DadoDoProduto[] = [];

  for (const campo of e.campos.filter((c) => !daOferta(c))) {
    if (!aberto(e.dados.find((d) => d.atributo === campo.id || (!d.atributo && mesmasPalavras(d.nome, campo.nome))))) continue;
    const copia = daParaCopiar(campo), certo = copia ? doCodigo.map((f) => votoDe(campo, f)).find(Boolean) : null;
    if (certo) { saida.push(sugestao({ nome: campo.nome, atributo: campo.id, valor: certo.valor, origem: "catalogo", porque: MESMO_CODIGO })); continue; }
    const escrito = noNome(campo, e.nome, parecidos.flatMap((f) => votoDe(campo, f) ?? []));
    if (escrito) { saida.push(sugestao({ nome: campo.nome, atributo: campo.id, valor: escrito, origem: "nome" })); continue; }
    if (!copia) continue;
    // Kit e unidade são o mesmo produto em outra medida.
    const servem = mudaComOTamanho(campo) ? parecidos.filter((f) => !f.outroTamanho && ehKit(f) === somosKit) : parecidos;
    const votado = maisVotado(servem.flatMap((f) => votoDe(campo, f) ?? []));
    if (votado) saida.push(sugestao({ nome: campo.nome, atributo: campo.id, origem: "parecidos", ...votado }));
  }

  const jaDizem = [...e.campos.map((c) => c.nome), ...e.dados.map((d) => d.nome)], temMedidas = jaDizem.some((n) => /^(?:dimensoes|medidas)\b/.test(simples(n)));
  const extras = EXTRAS.filter((x) => !jaDizem.some((n) => falaDe(n, x.nome)) && !(temMedidas && E_MEDIDA.test(x.nome)) && !(somosKit && x.nome === "Peso") && (!x.so || x.so.test(simples(e.nome))));
  const fontes: FonteDeDados[] = [...doCodigo, ...parecidos, ...(e.pesoDoPacote ? [{ origem: "pacote" as const, nome: "Pacote", atributos: [{ nome: "Peso", valor: `${e.pesoDoPacote} g` }] }] : [])];
  acharDados(extras.map((x) => ({ rotulo: x.nome, nomes: [x.pergunta ?? x.nome], lacunas: [] })), fontes).forEach((d, i) => {
    if (d && !ehPalpite(d)) saida.push(sugestao({ nome: extras[i].nome, valor: d.valor, ...(d.origem === "catalogo" ? { origem: "catalogo", porque: MESMO_CODIGO } : { origem: "parecidos", porque: `igual em ${d.fonte.replace(/ produtos parecidos$/, "")} no Mercado Livre` }) }));
  });
  return saida;
}

/** Resposta que o Dash trouxe sozinho e ainda espera o sim. */
export const respostaPronta = (d: DadoDoProduto): boolean => d.situacao === "a_confirmar" && Boolean(d.valor) && VEIO_PRONTO.has(d.origem);
