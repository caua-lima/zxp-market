#!/usr/bin/env node
/**
 * Gera os arquivos da marca VAZXPRESS a partir da ARTE OFICIAL (PNG quadrado).
 *
 *   node scripts/gerar-marca-vazxpress.mjs "<LOGO VAZXPRESS.png>" ["<VAZXPRESS NATAL.png>"]
 *
 * ─── RECORTE, NÃO REDESENHO ─────────────────────────────────────────────
 *
 * A arte oficial é um raster com o fundo azul-noite embutido. Nada aqui
 * traça um vetor aproximado: o símbolo e o logo são RECORTADOS da arte, e o
 * fundo é retirado pela luminância (o V branco, o X e a curva azuis são
 * claros; o fundo é quase preto). A borda suavizada vira transparência
 * parcial, com a cor original recuperada — o V continua branco, a curva
 * continua inteira e o cruzamento dela com as letras não muda.
 *
 * Saídas (todas reproduzíveis a partir das mesmas artes):
 *   public/marca/vazxpress/vx-simbolo-{160,480}.webp   símbolo VX sem lettering
 *   public/marca/vazxpress/vazxpress-logo-{640,1200}.webp  logo completo
 *   public/marca/vazxpress/vazxpress-natal-1200.webp   variante sazonal (só se a 2ª arte vier)
 *   lib/marca-vx-dados.ts   o símbolo em PNG base64 + assinatura, pros ícones
 *                           gerados em runtime (favicon, PWA, Apple, badge)
 *   lib/marca.ts            reescreve ASSINATURA_VX e as proporções
 *
 * Depois: node scripts/gerar-favicon.mjs (o /favicon.ico é arquivo estático).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const [, , arteNormal, arteNatal] = process.argv;
if (!arteNormal) {
  console.error('uso: node scripts/gerar-marca-vazxpress.mjs "<LOGO VAZXPRESS.png>" ["<VAZXPRESS NATAL.png>"]');
  process.exit(1);
}

const SAIDA = new URL("../public/marca/vazxpress/", import.meta.url);
mkdirSync(SAIDA, { recursive: true });

/** Fundo dominante da arte (amostrado longe das letras). */
const FUNDO = [1, 3, 14];
/** Abaixo disto é fundo (inclui o halo frio atrás do X, que chega a ~47). */
const LIMIAR_FUNDO = 56;
/** Acima disto é traço cheio. */
const LIMIAR_CHEIO = 112;
/** O lettering VAZXPRESS começa abaixo desta linha (fração da altura). */
const CORTE_DO_LETTERING = 0.635;

function fnv1a(buf) {
  let h = 0x811c9dc5;
  for (let i = 0; i < buf.length; i++) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** RGBA sem fundo: a cor do traço com a cobertura no alfa. */
async function semFundo(caminho) {
  const { data, info } = await sharp(caminho).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const out = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const a0 = data[i * 4 + 3] / 255;
    // Achata sobre preto: a arte tem alfa ~0,95 no quadro inteiro.
    const c = [data[i * 4] * a0, data[i * 4 + 1] * a0, data[i * 4 + 2] * a0];
    const m = Math.max(c[0], c[1], c[2]);
    const a = Math.min(1, Math.max(0, (m - LIMIAR_FUNDO) / (LIMIAR_CHEIO - LIMIAR_FUNDO)));
    for (let k = 0; k < 3; k++) {
      const f = a >= 1 ? c[k] : a > 0 ? (c[k] - (1 - a) * FUNDO[k]) / a : 0;
      out[i * 4 + k] = Math.round(Math.min(255, Math.max(0, f)));
    }
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return { data: out, W, H };
}

/** Menor caixa com alfa > 0 dentro de [y0, y1). */
function caixa({ data, W }, y0, y1) {
  let x0 = W, x1 = -1, ya = y1, yb = -1;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < ya) ya = y;
        if (y > yb) yb = y;
      }
    }
  }
  return { left: x0, top: ya, width: x1 - x0 + 1, height: yb - ya + 1 };
}

function comFolga(c, f, W, H) {
  const dx = Math.round(c.width * f), dy = Math.round(c.height * f);
  const left = Math.max(0, c.left - dx), top = Math.max(0, c.top - dy);
  return { left, top, width: Math.min(W - left, c.width + 2 * dx), height: Math.min(H - top, c.height + 2 * dy) };
}

const arte = await semFundo(arteNormal);
const bruto = sharp(arte.data, { raw: { width: arte.W, height: arte.H, channels: 4 } });

const caixaSimbolo = comFolga(caixa(arte, 0, Math.round(arte.H * CORTE_DO_LETTERING)), 0.015, arte.W, arte.H);
const caixaLogo = comFolga(caixa(arte, 0, arte.H), 0.02, arte.W, arte.H);

async function recorte(c, largura, nome) {
  const buf = await bruto.clone().extract(c).resize({ width: largura, kernel: "lanczos3" }).webp({ quality: 92, alphaQuality: 100, effort: 6 }).toBuffer();
  writeFileSync(new URL(nome, SAIDA), buf);
  const m = await sharp(buf).metadata();
  console.log(`${nome}: ${m.width}×${m.height}, ${(buf.length / 1024).toFixed(1)} KB`);
  return m;
}

const s160 = await recorte(caixaSimbolo, 160, "vx-simbolo-160.webp");
await recorte(caixaSimbolo, 480, "vx-simbolo-480.webp");
const l640 = await recorte(caixaLogo, 640, "vazxpress-logo-640.webp");
await recorte(caixaLogo, 1200, "vazxpress-logo-1200.webp");

// Ícones: PNG do símbolo, largo o bastante pro 512 com respiro.
const png = await bruto.clone().extract(caixaSimbolo).resize({ width: 420, kernel: "lanczos3" }).png({ compressionLevel: 9 }).toBuffer();
const meta = await sharp(png).metadata();
const assinatura = fnv1a(png);
writeFileSync(
  new URL("../lib/marca-vx-dados.ts", import.meta.url),
  `/**
 * GERADO por scripts/gerar-marca-vazxpress.mjs — não editar à mão.
 *
 * O símbolo VX recortado da arte oficial (sem o lettering e sem o fundo), em
 * PNG, pros ícones gerados em runtime. Fica num módulo separado de
 * lib/marca.ts porque aquele vai pro navegador e este não precisa ir: só as
 * rotas de ícone, o gerador do favicon e os testes leem os bytes.
 *
 * \`ASSINATURA_VX\` é o hash dos bytes: entra em VERSAO_DOS_ICONES, então
 * trocar a arte troca a URL de todos os ícones.
 */
export const VX_SIMBOLO_PNG_BASE64 = "${png.toString("base64")}";
export const VX_SIMBOLO_LARGURA = ${meta.width};
export const VX_SIMBOLO_ALTURA = ${meta.height};
export const ASSINATURA_VX = "${assinatura}";
`,
);
// A assinatura e a proporção também vivem em lib/marca.ts (que vai pro
// navegador e não pode importar os bytes): reescreve as duas linhas.
const caminhoMarca = new URL("../lib/marca.ts", import.meta.url);
const marca = readFileSync(caminhoMarca, "utf8")
  .replace(/export const ASSINATURA_VX = "[0-9a-f]{8}";/, `export const ASSINATURA_VX = "${assinatura}";`)
  .replace(/export const PROPORCAO_SIMBOLO_VX = [0-9.]+;/, `export const PROPORCAO_SIMBOLO_VX = ${(meta.height / meta.width).toFixed(4)};`)
  .replace(/export const PROPORCAO_LOGO_VX = [0-9.]+;/, `export const PROPORCAO_LOGO_VX = ${(l640.height / l640.width).toFixed(4)};`);
writeFileSync(caminhoMarca, marca);
console.log(`lib/marca-vx-dados.ts: ${meta.width}×${meta.height}, ${(png.length / 1024).toFixed(1)} KB, assinatura ${assinatura}`);
console.log(`proporções — símbolo ${(s160.height / s160.width).toFixed(4)}, logo ${(l640.height / l640.width).toFixed(4)}`);

if (arteNatal) {
  // A variante sazonal fica COM o fundo dela (a touca tem sombras escuras que
  // o recorte por luminância comeria). Quem usa aplica uma máscara radial e
  // ela se funde no fundo da tela; o quadrado não aparece.
  const buf = await sharp(arteNatal).extract({ left: 100, top: 200, width: 1054, height: 790 }).resize({ width: 1200 }).webp({ quality: 88, effort: 6 }).toBuffer();
  writeFileSync(new URL("vazxpress-natal-1200.webp", SAIDA), buf);
  console.log(`vazxpress-natal-1200.webp: ${(buf.length / 1024).toFixed(1)} KB`);
}
