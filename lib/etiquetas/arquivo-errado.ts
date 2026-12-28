/**
 * ARQUIVO NA ABA ERRADA (pedido do dono, 28/12/2026).
 *
 * O ML baixa três ZPL que se confundem: a etiqueta de PRODUTO do Full (a
 * pequena, 40×25), a dos VOLUMES do Full (a grande, do lado de fora da caixa) e
 * a de VENDA das Agências (a grande, com o comprador). Na aba errada:
 *
 *  - volumes ou venda na aba Produtos do Full: era barrado, mas numa linha
 *    miúda que falava em "QR code" e não dizia qual arquivo abrir;
 *  - produto na aba Agências: passava SEM AVISO e com o Imprimir ligado — 25
 *    etiquetas grandes, cada uma com as pequenas espremidas no canto.
 *
 * Quem decide é o CONTEÚDO, não o nome do arquivo (dá pra renomear).
 * Puro e autossuficiente (sem `@/`).
 */

import { MOTIVO_PDF, type ArquivoIgnorado, type LeituraDeArquivos, type TextoZpl } from "./arquivos";
import { lerEtiquetasDeProduto, type EtiquetaDeProduto } from "./produto-full";

export type TipoDeArquivo = "produto" | "volumes" | "venda" | "pdf" | "outro";

/**
 * O Code 128 da etiqueta de produto leva o código do Full: 4 letras e 5 números
 * (YPKI71718), com uma folga caso o ML mude o tamanho. O do envio é só número.
 */
const CODIGO_DO_FULL = /\^BC[^\^]*\^FD(?:>[0-9:;<=>])?[A-Z]{3,5}\d{4,6}\^FS/;
/** Da etiqueta de volume (medido em 28/12/2026): a palavra no rodapé e o tipo de embalagem dentro do QR. */
const MARCA_DE_VOLUME = /\^FDVOLUMES\^FS|"container_type"/;

/** As duas grandes têm QR code; a de produto não tem. */
export function tipoDoZpl(texto: string): Exclude<TipoDeArquivo, "pdf"> {
  if (/\^BQ/.test(texto)) return MARCA_DE_VOLUME.test(texto) ? "volumes" : "venda";
  return CODIGO_DO_FULL.test(texto) ? "produto" : "outro";
}

/** Um arquivo que não serve na aba onde foi aberto. `texto` vai junto pra outra aba abrir sem escolher de novo. */
export type Barrado<T extends TipoDeArquivo = TipoDeArquivo> = { nome: string; tipo: T; motivo?: string; texto?: string };
type ForaDoProduto = Exclude<TipoDeArquivo, "produto">;
type ForaDoEnvio = Exclude<TipoDeArquivo, "volumes" | "venda">;

const doIgnorado = (i: ArquivoIgnorado): Barrado<"pdf" | "outro"> => ({ nome: i.nome, tipo: i.motivo === MOTIVO_PDF ? "pdf" : "outro", motivo: i.motivo });

const O_QUE_E: Record<ForaDoProduto, string> = {
  volumes: "é o dos volumes (a etiqueta grande, da caixa)",
  venda: "é o das vendas (a etiqueta grande, das Agências)",
  pdf: "é PDF, e aqui só entra ZPL",
  outro: "não é etiqueta de produto",
};

export type LeituraDaAbaProduto = {
  etiquetas: EtiquetaDeProduto[];
  arquivos: string[];
  avisos: string[];
  /** Preenchido só quando NADA serviu: é o aviso grande. Com etiqueta pra imprimir, vira linha em `avisos`. */
  barrados: Barrado<ForaDoProduto>[];
};

/** O que a aba Produtos do Full aproveita dos arquivos abertos. */
export function lerParaAbaProduto({ textos, ignorados }: LeituraDeArquivos): LeituraDaAbaProduto {
  const etiquetas: EtiquetaDeProduto[] = [];
  const arquivos: string[] = [];
  const avisos: string[] = [];
  const barrados: Barrado<ForaDoProduto>[] = [];
  for (const t of textos) {
    const tipo = tipoDoZpl(t.texto);
    const lida = tipo === "volumes" || tipo === "venda" ? null : lerEtiquetasDeProduto(t.texto);
    if (!lida?.etiquetas.length) { barrados.push({ nome: t.nome, tipo: tipo === "produto" ? "outro" : tipo, texto: t.texto }); continue; }
    arquivos.push(t.nome);
    avisos.push(...lida.avisos.map((a) => `${t.nome}: ${a}`));
    for (const e of lida.etiquetas) etiquetas.push({ ...e, ordem: etiquetas.length });
  }
  barrados.push(...ignorados.map(doIgnorado));
  if (!etiquetas.length) return { etiquetas, arquivos, avisos, barrados };
  avisos.push(...barrados.map((b) => `${b.nome}: ficou de fora — ${O_QUE_E[b.tipo]}.`));
  return { etiquetas, arquivos, avisos, barrados: [] };
}

/** O que a aba Agências aproveita: tudo que é ZPL, menos a etiqueta de produto. */
export function lerParaAbaEnvio({ textos, ignorados }: LeituraDeArquivos): LeituraDeArquivos & { barrados: Barrado<ForaDoEnvio>[] } {
  const daqui = textos.filter((t) => tipoDoZpl(t.texto) !== "produto");
  const deProduto = textos.filter((t) => tipoDoZpl(t.texto) === "produto");
  if (daqui.length) {
    const motivo = "é etiqueta de produto — abra na aba Produtos do Full";
    return { textos: daqui, ignorados: [...ignorados, ...deProduto.map((t) => ({ nome: t.nome, motivo }))], barrados: [] };
  }
  return { textos: [], ignorados: [], barrados: [...deProduto.map((t) => ({ ...t, tipo: "produto" as const })), ...ignorados.map(doIgnorado)] };
}

/** Os barrados que a outra aba consegue abrir. */
export function textosPraOutraAba(barrados: readonly Barrado[]): TextoZpl[] {
  return barrados.flatMap((b) => (b.texto && b.tipo !== "outro" ? [{ nome: b.nome, texto: b.texto }] : []));
}

/** O pedaço do nome que identifica o arquivo certo — é o que a pessoa procura na pasta Downloads. */
export const NOME_DO_CERTO = "Etiquetas-de-produto";

/** O aviso grande: o que é o arquivo aberto e qual é o certo. */
export type TextoDoAviso = { titulo: string; explica: string; certo: string };

const ONDE_PEGAR = `O certo tem ${NOME_DO_CERTO} no nome. Se não achar, baixe de novo no Mercado Livre, em ZPL e 4x2.5 cm.`;
const E_PDF = { titulo: "Arquivo errado: este é um PDF", explica: "O Dash só consegue ler as etiquetas em ZPL." };

export const AVISO_NA_ABA_PRODUTO: Record<ForaDoProduto, TextoDoAviso> = {
  volumes: {
    titulo: "Arquivo errado: este é o dos volumes",
    explica: "É a etiqueta grande, que vai do lado de fora da caixa. Aqui entra só a pequena, que vai em cada produto.",
    certo: ONDE_PEGAR,
  },
  venda: {
    titulo: "Arquivo errado: este é o das vendas",
    explica: "É a etiqueta grande das Agências, com o endereço do comprador. Aqui entra só a pequena, que vai em cada produto do Full.",
    certo: ONDE_PEGAR,
  },
  pdf: { ...E_PDF, certo: "No Mercado Livre, baixe de novo e escolha ZPL e 4x2.5 cm." },
  outro: {
    titulo: "Arquivo errado: não achei etiqueta de produto nele",
    explica: "Aqui entra só o arquivo das etiquetas pequenas do Full, as que vão em cada produto.",
    certo: ONDE_PEGAR,
  },
};

export const AVISO_NA_ABA_ENVIO: Record<ForaDoEnvio, TextoDoAviso> = {
  // O arquivo pode estar certo e só a aba errada (é a primeira que abre): dizer
  // "arquivo errado" faria a pessoa sair procurando outro.
  produto: {
    titulo: "Aba errada: este é o arquivo das etiquetas de produto",
    explica: "É a etiqueta pequena do Full. Nesta aba ela sairia espremida no canto da etiqueta grande.",
    certo: "Clique no botão azul: ele abre este mesmo arquivo na aba certa.",
  },
  pdf: { ...E_PDF, certo: "No Mercado Livre, baixe as etiquetas de novo e escolha ZPL." },
  outro: {
    titulo: "Arquivo errado: não achei etiqueta nele",
    explica: "Aqui entra o arquivo de etiquetas das vendas que o Mercado Livre baixa em ZPL.",
    certo: "Escolha outro ou baixe de novo no Mercado Livre, em ZPL.",
  },
};
