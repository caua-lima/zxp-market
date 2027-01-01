import { avisa, bloqueia, type Achado } from "./achado";
import { chaveDaPalavra, palavrasDe, PALAVRAS_DE_PROMOCAO, semAcento } from "./palavras";
import { avisoDeSaude } from "./saude";

/**
 * As 8 imagens do anúncio: o que cada uma mostra e o prompt que a gera.
 *
 * A IA (ou a pessoa) escreve o ROTEIRO — título, subtítulo, itens e cena. O
 * prompt é montado aqui, sempre com as mesmas travas: produto fiel à foto, só
 * os textos do roteiro, nada de selo, logotipo ou medida que ninguém confirmou.
 * O mesmo prompt serve pro botão "Gerar" e pra copiar no ChatGPT.
 */

export type NumeroDaImagem = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type EstiloDaImagem = "limpo" | "rico";

export type TipoDeImagem = {
  n: NumeroDaImagem;
  nome: string;
  objetivo: string;
  comTexto: boolean;
  /** Quantos itens escritos ela leva (benefícios, passos, medidas), e como se chamam. */
  itens: { rotulo: string; min: number; max: number } | null;
};

export const IMAGENS: readonly TipoDeImagem[] = [
  { n: 1, nome: "Capa", objetivo: "É a foto da busca. Só o produto, inteiro, em fundo branco.", comTexto: false, itens: null },
  { n: 2, nome: "Contexto de uso", objetivo: "O produto em uso num lugar real e, em círculos embaixo, outros jeitos de usar.", comTexto: true, itens: { rotulo: "Outro uso", min: 2, max: 3 } },
  { n: 3, nome: "Quebra de objeção", objetivo: "Responde à principal dúvida antes da compra.", comTexto: true, itens: null },
  { n: 4, nome: "Benefícios", objetivo: "Três motivos pra comprar, cada um com um ícone.", comTexto: true, itens: { rotulo: "Benefício", min: 3, max: 3 } },
  { n: 5, nome: "Especificações", objetivo: "O produto em uso, com as medidas confirmadas em cima dele.", comTexto: true, itens: { rotulo: "Dado", min: 1, max: 5 } },
  { n: 6, nome: "Passo a passo", objetivo: "Como usar, em quadros numerados.", comTexto: true, itens: { rotulo: "Passo", min: 3, max: 4 } },
  { n: 7, nome: "Detalhes e acabamento", objetivo: "Closes que mostram qualidade, com setas e legendas.", comTexto: true, itens: { rotulo: "Legenda", min: 2, max: 4 } },
  { n: 8, nome: "Mais dúvidas", objetivo: "Responde a outras duas ou três dúvidas que travam a compra.", comTexto: true, itens: { rotulo: "Resposta", min: 2, max: 3 } },
];

export const QUANTAS_IMAGENS = IMAGENS.length;
/** As que respondem ao que trava a compra: a principal na 3, as outras na 8. */
export const IMAGENS_DE_OBJECAO: readonly NumeroDaImagem[] = [3, 8];

export const tipoDaImagem = (n: number): TipoDeImagem | undefined => IMAGENS.find((i) => i.n === n);

export type RoteiroDaImagem = { titulo: string; subtitulo: string; itens: string[]; cena: string };

/** Medido nos anúncios da loja: acima disso o texto fica pequeno no celular. */
export const LETRAS = { titulo: 32, subtitulo: 56, item: 34 } as const;

/** O gerador só aceita múltiplos de 16: 1536 é o mais perto de 1540. */
export const TAMANHO_DA_IMAGEM = { largura: 1200, altura: 1536 } as const;

const linha = (t: unknown, max: number) => String(t ?? "").replace(/["“”]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

export function lerRoteiro(n: number, bruto: unknown): RoteiroDaImagem {
  const b = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const tipo = tipoDaImagem(n);
  const semTexto = tipo ? !tipo.comTexto : false;
  return {
    titulo: semTexto ? "" : linha(b.titulo, 80),
    subtitulo: semTexto ? "" : linha(b.subtitulo, 120),
    itens: tipo?.itens && Array.isArray(b.itens) ? (b.itens as unknown[]).map((i) => linha(i, 80)).filter(Boolean).slice(0, tipo.itens.max) : [],
    cena: String(b.cena ?? "").replace(/\s+/g, " ").trim().slice(0, 900),
  };
}

/** Tudo que tem que estar escrito na imagem, letra por letra. */
export function textosDaImagem(n: number, r: RoteiroDaImagem): string[] {
  if (!tipoDaImagem(n)?.comTexto) return [];
  return [r.titulo, r.subtitulo, ...r.itens].filter(Boolean);
}

/** Promessa de saúde escrita na imagem. Cada texto é uma frase à parte. */
export const saudeNaImagem = (n: number, r: RoteiroDaImagem) => avisoDeSaude(textosDaImagem(n, r).join("\n"));

export function conferirRoteiro(n: number, r: RoteiroDaImagem): Achado[] {
  const tipo = tipoDaImagem(n);
  if (!tipo || !tipo.comTexto) return [];
  const achados: Achado[] = [];
  if (!r.titulo) achados.push(bloqueia("imagem_sem_titulo", `A imagem ${n} (${tipo.nome}) precisa de um título.`));
  if (r.titulo.length > LETRAS.titulo) achados.push(avisa("imagem_titulo_longo", `Título com ${r.titulo.length} letras. Até ${LETRAS.titulo} fica legível no celular.`));
  if (r.subtitulo.length > LETRAS.subtitulo) achados.push(avisa("imagem_subtitulo_longo", `Subtítulo com ${r.subtitulo.length} letras. Até ${LETRAS.subtitulo} fica legível no celular.`));
  if (tipo.itens && r.itens.length < tipo.itens.min) {
    // A cena principal já vale sozinha: sem os círculos a imagem 2 fica mais fraca, e não errada.
    if (n === 2) achados.push(avisa("imagem_sem_usos", "Escreva 2 ou 3 outros usos do produto: eles aparecem em círculos embaixo da cena."));
    else achados.push(bloqueia("imagem_faltam_itens", n === 5 ? "Confirme pelo menos uma medida ou dado na ficha pra esta imagem." : `Escreva ${tipo.itens.min === tipo.itens.max ? tipo.itens.min : `de ${tipo.itens.min} a ${tipo.itens.max}`} itens nesta imagem.`));
  }
  const longo = r.itens.find((i) => i.length > LETRAS.item);
  if (longo) achados.push(avisa("imagem_item_longo", `"${longo}" tem ${longo.length} letras. Até ${LETRAS.item} fica legível no celular.`, longo));
  const promo = palavrasDe(textosDaImagem(n, r).join(" ")).find((p) => PALAVRAS_DE_PROMOCAO.has(chaveDaPalavra(p)));
  if (promo) achados.push(bloqueia("imagem_promocional", `Tire "${promo}": o Mercado Livre não aceita promoção, preço ou frete escrito na imagem.`, promo));
  const saude = saudeNaImagem(n, r);
  if (saude) achados.push(avisa("imagem_saude", saude.recado, saude.trecho));
  return achados;
}

// ── estilo ──────────────────────────────────────────────────────────────

export const ROTULO_ESTILO: Record<EstiloDaImagem, { nome: string; descricao: string }> = {
  limpo: { nome: "Limpo", descricao: "Fundo claro ou cena real, um título grande e pouco texto. Bom pra utilidade, casa e ferramenta." },
  rico: { nome: "Rico", descricao: "Cenário trabalhado, ícones e clima de marca. Bom pra alimento, bebida, suplemento e beleza." },
};

const PEDE_ESTILO_RICO = /\b(?:acai|cafe|cha|chocolate|suplement\w*|whey|proteina|vitamina|colageno|creatina|alimento|tempero|molho|azeite|vinho|cerveja|bebida|suco|snack|perfum\w*|creme|serum|hidratante|sabonete|shampoo|maquiagem|cosmetic\w*|vela|aromatizador|essencia|incenso)s?\b/;

/** Palpite pra já abrir no estilo mais provável; a pessoa troca com um clique. */
export function sugerirEstilo(texto: unknown): EstiloDaImagem {
  return PEDE_ESTILO_RICO.test(semAcento(texto)) ? "rico" : "limpo";
}

export const DIRECAO: Record<EstiloDaImagem, string[]> = {
  limpo: [
    "Visual limpo e claro: cena real bem iluminada ou fundo branco ou cinza muito claro, com bastante respiro.",
    "Título em letra sem serifa, bem grossa, cinza-escuro ou preta; no máximo duas cores de destaque, tiradas do produto.",
    "Pouca coisa na imagem: a pessoa entende em um segundo.",
  ],
  rico: [
    "Visual rico e apetitoso: cenário do universo do produto, com profundidade, luz dramática e elementos que lembram o uso ou o ingrediente.",
    "Título com letra marcante e bom contraste com o fundo; detalhes na cor do produto e um tom metálico discreto.",
    "Se houver itens, cada um com um ícone redondo e a frase em letra grande. Nada de texto miúdo.",
  ],
};

// ── prompt ──────────────────────────────────────────────────────────────

export const SUFIXO = "photorealistic, ultra detailed, commercial product photography, studio lighting, realistic shadows, sharp focus, clean composition, high resolution, no distortion, no blur, no watermark, premium marketplace standard";

export type ProdutoNaImagem = { nome: string; descricaoVisual: string; cores?: readonly string[] };

export function composicao(n: NumeroDaImagem, r: RoteiroDaImagem): string[] {
  const cena = r.cena ? [r.cena] : [];
  switch (n) {
    case 1: return [
      "Fundo branco puro (#FFFFFF) de ponta a ponta: sem cenário, degradê, moldura ou borda.",
      "Produto inteiro e centralizado, ocupando perto de 85% da imagem, sem cortar nenhuma parte, no ângulo em que se reconhece melhor o que ele é.",
      "Só uma sombra suave de contato embaixo. Sem pessoas, mãos, embalagem extra ou acessórios.",
    ];
    case 2: return [...cena, "O produto é o maior elemento da imagem e aparece sendo usado do jeito certo. Título no topo, com o produto livre embaixo.",
      "Tem que parecer foto tirada de verdade: pessoa, mãos, lugar e luz naturais, sem cara de ilustração.",
      ...(r.itens.length ? [`Na parte de baixo, ${r.itens.length} ${r.itens.length === 1 ? "foto redonda" : "fotos redondas do mesmo tamanho, lado a lado"}, com borda branca fina. Cada círculo mostra o mesmo produto em um dos outros usos da lista, também como foto real, com o nome do uso escrito embaixo dele. Os círculos não cobrem o produto da cena principal.`] : [])];
    case 3: return [...cena, "A imagem responde à dúvida sozinha, sem precisar ler a descrição. Se ajudar, divida em dois quadros mostrando duas situações."];
    case 4: return [...cena, "Produto em destaque e três benefícios em cartões ou em coluna, cada um com um ícone simples e a frase ao lado."];
    case 5: return [...cena, "O produto aparece em uso, no lugar onde a pessoa usa, inteiro, de frente e com fundo calmo atrás. Por cima da foto, para cada medida, uma linha de cota fina com setas nas pontas, encostada na parte medida, e o valor escrito ao lado. Os outros dados ficam em uma lista curta embaixo."];
    case 6: return [...cena, `${r.itens.length || 3} quadros do mesmo tamanho, de cima para baixo. Cada quadro tem o número grande dentro de um círculo, a frase do passo e a cena mostrando aquele passo com o produto.`];
    case 7: return [...cena, "Produto em close, com ampliações circulares ou setas finas apontando para cada parte e a legenda ao lado."];
    case 8: return [...cena, `${r.itens.length || 2} faixas do mesmo tamanho, de cima para baixo. Cada faixa tem uma resposta da lista em letra grande, com um sinal de certo ao lado, e uma foto do produto que prova aquela resposta.`];
  }
}

function blocoDeTexto(n: NumeroDaImagem, r: RoteiroDaImagem): string[] {
  const tipo = tipoDaImagem(n)!;
  if (!tipo.comTexto) return ["TEXTO NA IMAGEM", "Nenhum. Não escreva nada (o rótulo do próprio produto continua como na foto)."];
  return [
    "TEXTO NA IMAGEM (português do Brasil; copie letra por letra, com os acentos)",
    ...(r.titulo ? [`- Título, grande, no topo: "${r.titulo}"`] : []),
    ...(r.subtitulo ? [`- Subtítulo, menor, logo abaixo: "${r.subtitulo}"`] : []),
    ...r.itens.map((i, k) => `- ${tipo.itens?.rotulo ?? "Item"} ${k + 1}: "${i}"`),
    "Não escreva nenhuma outra palavra, número ou selo além desses. O rótulo do próprio produto continua como na foto.",
  ];
}

export const PROIBIDO = [
  "Mudar formato, cor, proporção, material ou quantidade de partes do produto.",
  "Inventar peça, botão, encaixe, acessório ou função que não aparece na foto.",
  "Logotipo, marca d'água, selo, preço, desconto, frete ou nome de loja.",
  "Medida, número ou dado técnico que não está na lista de textos.",
];

export function montarPrompt(e: { n: NumeroDaImagem; produto: ProdutoNaImagem; roteiro: RoteiroDaImagem; estilo: EstiloDaImagem }): string {
  const { n, produto, roteiro, estilo } = e;
  const cores = (produto.cores ?? []).filter(Boolean).slice(0, 5).join(", ");
  const blocos: string[][] = [
    ["Crie uma imagem publicitária nova usando a foto anexada como referência única do produto."],
    ["PRODUTO", `${produto.nome.trim()}.${produto.descricaoVisual.trim() ? ` ${produto.descricaoVisual.trim()}` : ""}`,
      "Reproduza exatamente o produto da foto: mesmo formato, mesmas partes, mesma quantidade de elementos, mesmas cores, materiais e proporções. Se houver rótulo, mantenha o mesmo rótulo com os mesmos textos."],
    ["CENA E COMPOSIÇÃO", ...composicao(n, roteiro)],
    blocoDeTexto(n, roteiro),
    ...(n === 1 ? [] : [["ESTILO", ...DIRECAO[estilo], ...(cores ? [`Paleta tirada do produto: ${cores}.`] : ["Paleta tirada das cores do produto."])]]),
    ["PROIBIDO", ...PROIBIDO.map((p) => `- ${p}`), ...(n === 1 ? ["- Qualquer texto, ícone, pessoa ou cenário."] : [])],
    ["FORMATO", `Vertical, 1200 x 1540 px. Deixe 5% de margem nas bordas e nada importante cortado.${n === 1 ? "" : " O texto precisa ser lido na tela de um celular."}`],
    [SUFIXO],
  ];
  return blocos.map((b) => b.join("\n")).join("\n\n");
}

/** Ajuste em cima de uma versão pronta: muda uma coisa e segura o resto. */
export function montarPromptDeAjuste(e: { n: NumeroDaImagem; roteiro: RoteiroDaImagem; pedido: string }): string {
  const pedido = String(e.pedido ?? "").replace(/\s+/g, " ").trim().slice(0, 600);
  return [
    "A primeira imagem anexada é a versão atual do anúncio. A segunda é a foto real do produto.",
    `Faça só esta mudança na versão atual: ${pedido}`,
    "Mantenha todo o resto igual: composição, cores, posição e textos. O produto continua idêntico ao da foto real.",
    blocoDeTexto(e.n, e.roteiro).join("\n"),
    `PROIBIDO\n${PROIBIDO.map((p) => `- ${p}`).join("\n")}`,
    SUFIXO,
  ].join("\n\n");
}

// ── conferência da imagem pronta ────────────────────────────────────────

const semSinais = (t: string) => semAcento(t).replace(/[^a-z0-9]+/g, " ").trim();
const comAcento = (t: string) => t.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * O texto lido na imagem bate com o pedido? A leitura vem quebrada em linhas,
 * então a comparação é com tudo junto. Falta de acento é apontada à parte: é o
 * erro mais comum do gerador e o mais fácil de deixar passar.
 */
export function compararTextos(pedidos: readonly string[], lidos: readonly string[]): { faltando: string[]; semAcento: string[] } {
  const tudo = ` ${semSinais(lidos.join(" "))} `, tudoComAcento = ` ${comAcento(lidos.join(" "))} `;
  const faltando = pedidos.filter((p) => semSinais(p) && !tudo.includes(` ${semSinais(p)} `));
  const semAcentos = pedidos.filter((p) => !faltando.includes(p) && comAcento(p) && !tudoComAcento.includes(` ${comAcento(p)} `));
  return { faltando, semAcento: semAcentos };
}
