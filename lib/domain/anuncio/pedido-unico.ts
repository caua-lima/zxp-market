import { composicao, DIRECAO, IMAGENS, PROIBIDO, SUFIXO, textosDaImagem, tipoDaImagem, type EstiloDaImagem, type NumeroDaImagem, type ProdutoNaImagem, type RoteiroDaImagem } from "./imagens";

/**
 * Um pedido só, que faz o ChatGPT entregar todas as imagens do anúncio na mesma conversa.
 *
 * As travas são as de sempre (`imagens.ts`). O que muda é que as regras vêm uma vez, no
 * começo, e cada imagem diz só o que é dela: é o que mantém o mesmo produto, a mesma letra
 * e a mesma cor nas oito. A ordem segue o guia da OpenAI: para que serve, a referência e o
 * papel dela, o que não pode mudar, cada cena, o texto entre aspas e o que não pode entrar.
 */

const QUANTAS = ["", "uma imagem", "duas imagens", "três imagens", "quatro imagens", "cinco imagens", "seis imagens", "sete imagens", "oito imagens"];

function textoDaImagem(n: NumeroDaImagem, r: RoteiroDaImagem): string[] {
  const tipo = tipoDaImagem(n)!;
  if (!textosDaImagem(n, r).length) return ["Texto: nenhum. Não escreva nada nesta."];
  return [
    "Texto, cada frase uma vez só:",
    ...(r.titulo ? [`- título grande no topo: "${r.titulo}"`] : []),
    ...(r.subtitulo ? [`- subtítulo menor, logo abaixo: "${r.subtitulo}"`] : []),
    ...r.itens.map((i, k) => `- ${(tipo.itens?.rotulo ?? "item").toLowerCase()} ${k + 1}: "${i}"`),
  ];
}

export type EntradaDoPedidoUnico = {
  produto: ProdutoNaImagem; estilo: EstiloDaImagem; roteiros: Readonly<Record<NumeroDaImagem, RoteiroDaImagem>>;
  /** Quais fazer. Sem nada, as oito. */
  quais?: readonly NumeroDaImagem[];
  /** Quantas fotos reais a pessoa vai anexar. */
  fotos?: number;
};

export function montarPedidoUnico({ produto, estilo, roteiros, quais, fotos = 1 }: EntradaDoPedidoUnico): string {
  const fazer = IMAGENS.filter((i) => !quais || quais.includes(i.n)), total = fazer.length, cores = (produto.cores ?? []).filter(Boolean).slice(0, 5).join(", ");
  const comTexto = fazer.some((i) => textosDaImagem(i.n, roteiros[i.n]).length);
  const blocos: string[][] = [
    [total === 1
      ? "Crie uma imagem para o meu anúncio no Mercado Livre, usando a foto anexada como referência do produto."
      : `Crie ${QUANTAS[total]} para o meu anúncio no Mercado Livre, usando a foto anexada como referência do produto. Elas formam uma sequência: quem compra passa de uma para a outra no celular.`],
    ...(total === 1 ? [] : [["COMO ENTREGAR",
      `- São ${total} arquivos separados. Gere uma imagem por vez, na ordem abaixo. Nunca junte duas na mesma imagem, nem faça colagem, grade ou folha de prévia.`,
      `- Faça todas, da primeira à última, sem parar para perguntar nem pedir aprovação. Tudo de que você precisa está aqui.`,
      `- Se só couber uma parte nesta resposta, entregue o que der. Quando eu escrever "continue", siga da próxima que falta, com estas mesmas regras.`,
      `- No fim, junte as ${total} definitivas em um arquivo .zip e me dê o link para baixar. Comece o nome de cada uma com o número dela: 01, 02, 03. Se refez alguma, só a versão boa vai no .zip.`,
      "- Em cada uma, volte a olhar a foto real. Não copie o produto da imagem que você acabou de fazer."]]),
    ["O PRODUTO", `${produto.nome.trim()}.${produto.descricaoVisual.trim() ? ` ${produto.descricaoVisual.trim()}` : ""}`,
      fotos > 1 ? "A foto 1 é a referência principal. As outras mostram o mesmo produto de outros ângulos: use só para conferir detalhes." : "A foto anexada é a referência do produto real.",
      "O produto tem que ser o mesmo da foto em todas: mesmo formato, partes, quantidade de elementos, proporções, cores e materiais. Se houver rótulo, ele continua igual, com os mesmos textos e legível.",
      "Mude só o cenário, a luz e o que está em volta. Não redesenhe o produto."],
    ["VISUAL", ...(fazer.some((i) => i.n > 1) ? DIRECAO[estilo] : []), cores ? `Cores tiradas do produto: ${cores}.` : "Cores tiradas do produto.",
      "Parece fotografia de verdade: pele, mãos, sombras e texturas naturais, sem cara de ilustração nem de plástico.",
      ...(total > 1 ? ["A mesma família de letra, as mesmas cores de destaque e o mesmo acabamento em todas. O cenário e o ângulo mudam de uma para a outra, para não parecerem repetidas."] : [])],
    ["FORMATO", "Vertical, 1200 x 1540 px (proporção perto de 4:5). Deixe uma folga de 5% nas bordas, com nada importante cortado.", ...(comTexto ? ["As letras precisam ser lidas na tela de um celular."] : [])],
    ...fazer.map((i) => {
      const r = roteiros[i.n];
      return [`IMAGEM ${i.n}: ${i.nome.toUpperCase()}`, `Serve para: ${i.objetivo}`, ...composicao(i.n, r), ...textoDaImagem(i.n, r)];
    }),
    ["REGRAS DO TEXTO", "- Português do Brasil. Copie o que está entre aspas letra por letra, com todos os acentos e o ç.", "- Não escreva nenhuma outra palavra, número ou selo. As aspas não aparecem na imagem."],
    ["NUNCA", ...PROIBIDO.map((p) => `- ${p}`), ...(fazer.some((i) => i.n === 1) ? ["- Na imagem 1: qualquer texto, ícone, pessoa ou cenário. O Mercado Livre recusa."] : [])],
    [SUFIXO],
    [`Antes de entregar cada imagem, confira: o produto é igual ao da foto, os acentos estão certos e não há nada a mais escrito. ${total === 1 ? "Pode fazer." : `Pode começar pela imagem ${fazer[0]?.n} e seguir até a ${fazer.at(-1)?.n}.`}`],
  ];
  return blocos.map((b) => b.join("\n")).join("\n\n");
}
