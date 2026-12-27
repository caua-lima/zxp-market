#!/usr/bin/env node
/**
 * Gera os ícones da extensão do Chrome (barra, avisos do computador e telas do ML)
 * a partir do MESMO desenho do ícone do app (lib/marca.ts). Os da pasta eram o "Z"
 * dourado de antes da identidade VAZXPRESS.
 *
 *   node scripts/gerar-icone-extensao.mjs
 *
 * A extensão é só da operação, então aqui é sempre o VX. Rodar depois de mudar a marca:
 * lib/domain/marca-extensao.test.ts falha se os arquivos não forem o desenho atual.
 */
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { svgAppIconVx } from "../lib/marca.ts";
import { VX_SIMBOLO_PNG_BASE64 } from "../lib/marca-vx-dados.ts";

const desenho = Buffer.from(svgAppIconVx(`data:image/png;base64,${VX_SIMBOLO_PNG_BASE64}`));
for (const [arquivo, px] of [["icone.png", 128], ["icone-48.png", 48], ["icone-32.png", 32], ["icone-16.png", 16]]) {
  writeFileSync(new URL(`../extensao-vigia-full/${arquivo}`, import.meta.url), await sharp(desenho, { density: 384 }).resize(px, px).png().toBuffer());
  console.log(`extensao-vigia-full/${arquivo}`);
}
