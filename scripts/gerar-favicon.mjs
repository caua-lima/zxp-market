#!/usr/bin/env node
/**
 * Gera app/favicon.ico a partir do MESMO desenho de lib/marca.ts — o da
 * marca da instalação (VAZXPRESS no modo raiz, neutra no multiempresa).
 *
 *   node scripts/gerar-favicon.mjs
 *
 * O /favicon.ico é arquivo estático (convenção do Next) e não pode ser gerado
 * em runtime como os outros ícones. Por isso ele ficou para trás: ainda era a
 * variante invertida (fundo dourado, Z escuro) de uma identidade anterior.
 * Rodar este script depois de mudar a marca; lib/marca-favicon.test.ts falha
 * se o arquivo não corresponder ao desenho atual.
 *
 * ICO com três PNGs embutidos (16, 32, 48) — formato aceito por todo
 * navegador atual.
 */
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { marcaDaInstalacao, svgAppIconVx, svgFavicon } from "../lib/marca.ts";
import { VX_SIMBOLO_PNG_BASE64 } from "../lib/marca-vx-dados.ts";

// A marca da INSTALAÇÃO (lib/marca.ts): raiz = VAZXPRESS; multiempresa =
// identidade neutra. Na virada pro modo multiempresa, rode de novo com
// NEXT_PUBLIC_ZXP_MODO_DADOS=tenant — este arquivo é estático e não muda sozinho.
const desenho = marcaDaInstalacao() === "vazxpress"
  ? svgAppIconVx(`data:image/png;base64,${VX_SIMBOLO_PNG_BASE64}`)
  : svgFavicon();

const tamanhos = [16, 32, 48];
const pngs = await Promise.all(
  tamanhos.map((t) => sharp(Buffer.from(desenho), { density: 384 }).resize(t, t).png().toBuffer()),
);

const cabecalho = Buffer.alloc(6);
cabecalho.writeUInt16LE(0, 0); // reservado
cabecalho.writeUInt16LE(1, 2); // tipo: ícone
cabecalho.writeUInt16LE(pngs.length, 4);
let deslocamento = 6 + 16 * pngs.length;
const entradas = pngs.map((png, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(tamanhos[i] % 256, 0);
  e.writeUInt8(tamanhos[i] % 256, 1);
  e.writeUInt8(0, 2); // paleta
  e.writeUInt8(0, 3);
  e.writeUInt16LE(1, 4); // planos
  e.writeUInt16LE(32, 6); // bits por pixel
  e.writeUInt32LE(png.length, 8);
  e.writeUInt32LE(deslocamento, 12);
  deslocamento += png.length;
  return e;
});
writeFileSync(new URL("../app/favicon.ico", import.meta.url), Buffer.concat([cabecalho, ...entradas, ...pngs]));
console.log(`app/favicon.ico (${marcaDaInstalacao()}): ${tamanhos.join(", ")} px`);
