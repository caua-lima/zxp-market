/**
 * ETIQUETAS DE PRODUTO DO FULL (a pequena, de código de barras) → PDF no
 * tamanho do rolo. Pedido do dono (29/11/2026).
 *
 * ─── O QUE O ML ENTREGA ─────────────────────────────────────────────────
 *
 * Um .txt ZPL em que cada `^XA…^XZ` é UMA LINHA do rolo com DUAS etiquetas
 * lado a lado (medido no Envio-82975143: a coluna da direita começa 330
 * pontos à direita da esquerda = 41,25 mm a 203 dpi). A impressora do dono
 * imprime PDF, então cada coluna vira uma etiqueta independente de 40×25 mm
 * (320×200 pontos), desenhada pelo motor, e o PDF monta a linha do rolo com
 * as medidas do rolo DELE (largura, vão entre colunas e margem).
 *
 * Os campos são separados pela posição x (^FO) — não pela ordem — e a coluna
 * da direita é deslocada de volta pro zero. Nada do que o ML desenhou muda.
 *
 * Puro e autossuficiente (sem `@/`).
 */

export const ETIQUETA_L_MM = 40;
export const ETIQUETA_A_MM = 25;
/** Distância entre o começo das duas colunas no ZPL do ML, em pontos (203 dpi). */
export const PASSO_COLUNA_ML = 330;
/** x a partir do qual um campo é da coluna da direita (a esquerda termina em 316). */
const LIMITE_COLUNA = 320;

export type EtiquetaDeProduto = {
  /** Posição no arquivo (0, 1, 2…) — é a ordem de impressão. */
  ordem: number;
  /** ZPL independente de UMA etiqueta 40×25. */
  zpl: string;
  /** Código de barras do Full (ex.: QTPV71407). */
  codigo: string;
  sku: string;
  nome: string;
};

export type LeituraDeProduto = { etiquetas: EtiquetaDeProduto[]; avisos: string[] };

/** Texto de campo `^FH` ("Caf_C3_A9" → "Café"). */
export function decodificarFH(t: string): string {
  return String(t ?? "").replace(/((?:_[0-9A-Fa-f]{2})+)/g, (m) => {
    const bytes = m.split("_").filter(Boolean).map((h) => parseInt(h, 16));
    try { return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes)); } catch { return m; }
  });
}

/** Cada campo `^FO…^FS` com o seu x, na ordem em que aparece. */
function campos(bloco: string): { x: number; texto: string }[] {
  const out: { x: number; texto: string }[] = [];
  const re = /\^FO(\d+),(\d+)([\s\S]*?)\^FS/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(bloco))) out.push({ x: Number(m[1]), texto: m[0] });
  return out;
}

const moverX = (campo: string, x: number) => campo.replace(/^\^FO\d+,/, `^FO${Math.max(x, 0)},`);

/**
 * Onde o código de barras começa pra ficar CENTRADO nos 320 pontos: os códigos
 * do Full têm 9 caracteres e, com módulo 2, ocupam 268 pontos (medido no
 * render) → 26 de folga de cada lado (o mínimo pra leitura é 20). O ML desenha
 * a coluna direita com o código 10 pontos mais à esquerda (22 de um lado, 32
 * do outro); centralizar deixa as duas colunas iguais e aguenta um desalinhamento
 * de ±0,75 mm do rolo sem encostar na borda.
 */
const X_DO_CODIGO = 26;
const ehDoCodigo = (c: { texto: string }) => /\^BC|\^A0N,20,25/.test(c.texto);

function montar(lista: { x: number; texto: string }[], deslocar: number): { zpl: string; codigo: string; sku: string; nome: string } {
  const barras = lista.find((c) => /\^BC/.test(c.texto));
  // O número embaixo do código acompanha as barras (mesmo deslocamento).
  const centrar = barras ? X_DO_CODIGO - (barras.x - deslocar) : 0;
  const corpo = lista.map((c) => moverX(c.texto, c.x - deslocar + (ehDoCodigo(c) ? centrar : 0))).join("\n");
  const codigo = corpo.match(/\^BC[^\^]*\^FD(?:>[0-9:;<=>])?([^\^]*)\^FS/)?.[1]?.trim() ?? "";
  const sku = decodificarFH(corpo.match(/\^FDSKU:\s*([^\^]*)/)?.[1] ?? "").trim();
  // O nome é o primeiro texto em bloco (^FB) com letras.
  const nome = decodificarFH(
    [...corpo.matchAll(/\^FB[^\^]*(?:\^FH)?\^FD([^\^]*)\^FS/g)].map((x) => x[1]).find((t) => t.trim()) ?? "",
  ).trim();
  return { zpl: `^XA^CI28\n^LH0,0\n${corpo}\n^XZ`, codigo, sku, nome };
}

export function lerEtiquetasDeProduto(texto: string): LeituraDeProduto {
  const t = String(texto ?? "").replace(/^﻿/, "");
  const blocos = t.match(/\^XA[\s\S]*?\^XZ/g) ?? [];
  const etiquetas: EtiquetaDeProduto[] = [];
  const avisos: string[] = [];
  blocos.forEach((bloco, i) => {
    const todos = campos(bloco);
    const colunas = [
      todos.filter((c) => c.x < LIMITE_COLUNA),
      todos.filter((c) => c.x >= LIMITE_COLUNA),
    ];
    colunas.forEach((lista, col) => {
      if (!lista.length) return;
      const r = montar(lista, col === 0 ? 0 : PASSO_COLUNA_ML);
      if (!r.codigo) { avisos.push(`Linha ${i + 1}, coluna ${col + 1}: sem código de barras — ficou de fora.`); return; }
      etiquetas.push({ ordem: etiquetas.length, ...r });
    });
  });
  if (!etiquetas.length) {
    avisos.push(blocos.length ? "Não achei etiqueta de produto (código de barras Code 128) neste arquivo." : "Isto não parece ZPL.");
  }
  return { etiquetas, avisos };
}

/**
 * Arquivo de etiquetas de ENVIO (a grande, 100×150) tem QR code e vai na outra
 * aba. A de produto não tem QR — é como separo as duas.
 */
export function pareceEtiquetaDeEnvio(texto: string): boolean {
  return /\^BQ/.test(texto);
}

export type ResumoDoProduto = { sku: string; codigo: string; nome: string; quantidade: number };

export function resumoPorProduto(etiquetas: readonly EtiquetaDeProduto[]): ResumoDoProduto[] {
  const m = new Map<string, ResumoDoProduto>();
  for (const e of etiquetas) {
    const chave = `${e.codigo}|${e.sku}`;
    const atual = m.get(chave);
    if (atual) atual.quantidade += 1;
    else m.set(chave, { sku: e.sku, codigo: e.codigo, nome: e.nome, quantidade: 1 });
  }
  return [...m.values()];
}

// ── O rolo ─────────────────────────────────────────────────────────────

export type Rolo = {
  /** Largura total da fita (papel + etiquetas), em mm. */
  larguraMm: number;
  /** Vão entre a etiqueta esquerda e a direita, em mm. */
  vaoMm: number;
  /** Sobra à esquerda da primeira etiqueta, em mm. */
  margemEsqMm: number;
  /** 1 ou 2 etiquetas por linha. */
  colunas: 1 | 2;
};

/** Valores iniciais pro rolo 40×25 de 2 colunas — o dono ajusta com a linha de teste. */
export const ROLO_PADRAO: Rolo = { larguraMm: 85, vaoMm: 3, margemEsqMm: 1, colunas: 2 };

export function errosDoRolo(r: Rolo): string[] {
  const erros: string[] = [];
  const ocupado = r.margemEsqMm + r.colunas * ETIQUETA_L_MM + (r.colunas - 1) * r.vaoMm;
  if (!(r.larguraMm > 0) || r.vaoMm < 0 || r.margemEsqMm < 0) erros.push("As medidas precisam ser números positivos.");
  else if (ocupado > r.larguraMm + 0.001) {
    erros.push(`Não cabe: margem + etiquetas + vão = ${ocupado.toFixed(1).replace(".", ",")} mm, mais que a largura de ${String(r.larguraMm).replace(".", ",")} mm.`);
  }
  return erros;
}

/** x (mm) de cada coluna na linha do rolo. */
export function posicoesDasColunas(r: Rolo): number[] {
  return Array.from({ length: r.colunas }, (_, i) => r.margemEsqMm + i * (ETIQUETA_L_MM + r.vaoMm));
}

/** Etiquetas agrupadas em linhas do rolo, na ordem do arquivo. */
export function linhasDoRolo<T>(itens: readonly T[], colunas: 1 | 2): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < itens.length; i += colunas) out.push(itens.slice(i, i + colunas));
  return out;
}
