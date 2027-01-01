import { confirmados, juntarSugestoes, valorNoTexto, type DadoDoProduto } from "./dados";
import type { AnuncioEscrito, LeituraDasFotos, ParteDoAnuncio } from "./ia";
import { IMAGENS, IMAGENS_DE_OBJECAO, LETRAS, type NumeroDaImagem, type RoteiroDaImagem } from "./imagens";
import { semAcento } from "./palavras";
import type { Rascunho } from "./rascunho";
import { assinaturaDosDados } from "./de-uma-vez";

/**
 * O que a IA respondeu → o que muda no rascunho.
 *
 * Serve a todos os caminhos: com a chave roda no servidor, no plano e no de copiar e colar
 * roda na tela. O retorno é o mesmo pedido que a tela manda ao salvar
 * (`lerMudancas`), então passa pelas mesmas travas.
 *
 * O que a pessoa já escreveu ou confirmou não é trocado por palpite: nome e
 * marca só entram se estavam vazios, e "o que acompanha" vira sugestão.
 */

export type PedidoDeMudanca = Record<string, unknown>;

export function juntarLeitura(r: Rascunho, l: LeituraDasFotos): PedidoDeMudanca {
  const jaTem = new Set(r.acompanha.map((i) => semAcento(i)));
  return {
    campos: {
      ...(!r.produto.nome && l.nome ? { nome: l.nome } : {}), ...(!r.produto.marca && l.marca ? { marca: l.marca } : {}),
      ...(l.descricaoVisual ? { descricaoVisual: l.descricaoVisual } : {}), ...(l.cores.length ? { cores: l.cores } : {}),
    },
    dados: juntarSugestoes(r.dados, l.dados),
    acompanhaSugerido: l.acompanha.filter((i) => !jaTem.has(semAcento(i))),
    // Só na primeira leitura: depois o estilo pode ter sido escolhido por alguém.
    ...(r.produto.descricaoVisual ? {} : { estilo: l.estilo }),
  };
}

const MEDIDA = /\d\s?(?:micras?|µm|mm|cm|m|km|mg|g|kg|ml|l|w|v|a|mah|hz|pol|"|°c|litros?|gramas?|metros?|cent[ií]metros?)(?![\p{L}])/iu;

/** Os dados da imagem de medidas: só confirmados, medida primeiro, que caibam numa linha. */
export function itensDeMedida(dados: readonly DadoDoProduto[]): string[] {
  const linhas = confirmados(dados).map((d) => ({ texto: `${d.nome}: ${valorNoTexto(d)}`, medida: MEDIDA.test(d.valor) })).filter((l) => l.texto.length <= LETRAS.item);
  return [...linhas.filter((l) => l.medida), ...linhas.filter((l) => !l.medida)].slice(0, 5).map((l) => l.texto);
}

const comMedidas = (n: number, roteiro: RoteiroDaImagem, r: Rascunho): RoteiroDaImagem => (n === 5 ? { ...roteiro, itens: itensDeMedida(r.dados) } : roteiro);

export function juntarAnuncio(r: Rascunho, a: AnuncioEscrito, so?: { parte: ParteDoAnuncio; imagem?: number }): PedidoDeMudanca {
  const quer = (parte: ParteDoAnuncio) => !so || so.parte === parte;
  const roteiros = Object.fromEntries(
    IMAGENS.filter((i) => a.imagens[i.n] && (!so?.imagem || so.imagem === i.n) && (so?.parte !== "objecoes" || IMAGENS_DE_OBJECAO.includes(i.n))).map((i) => [i.n, comMedidas(i.n, a.imagens[i.n]!, r)]),
  ) as Partial<Record<NumeroDaImagem, RoteiroDaImagem>>;
  return {
    ...(!so && a.estrategia ? { estrategia: a.estrategia } : {}),
    ...(so ? {} : { escritoCom: assinaturaDosDados(r) }),
    ...(quer("titulos") && a.titulos.length && !r.refaz?.vendeu ? { titulos: a.titulos, titulo: a.titulos[0], titulo2: a.titulos[1] ?? "" } : {}),
    // Texto novo da IA vence a edição à mão antiga: quem pediu pra refazer quer ver o novo.
    ...(quer("palavras") && a.palavras.length ? { palavras: a.palavras, modeloLivre: "" } : {}),
    ...(quer("descricao") && a.descricao ? { descricao: a.descricao, descricaoLivre: "" } : {}),
    ...((quer("imagens") || so?.parte === "objecoes") && Object.keys(roteiros).length ? { roteiros } : {}),
  };
}
