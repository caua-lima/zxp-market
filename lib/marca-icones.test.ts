import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  MARCA_DOURADO, MARCA_ONYX, VARIANTES_DE_ICONE, VERSAO_DOS_ICONES,
  svgAppIcon, svgBadge, svgFavicon, svgMaskable, urlDoIcone,
} from "./marca";
import { svgDoDesenho } from "./icone-desenho";
import { iconesDoManifest } from "./manifest-icones";
import { cacheDoIcone } from "./icone-resposta";

/**
 * Cada superfície da marca, testada em separado — e pelos PIXELS, não só pelo
 * texto do SVG. O favicon.ico antigo passava em qualquer teste de texto: ele
 * nem vinha do SVG, era um arquivo de outra identidade esquecido no repositório.
 */

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const perto = (a: number[], b: number[], tol = 40) => b.every((v, i) => Math.abs(a[i] - v) <= tol);

async function pixels(svg: string, tamanho: number) {
  const { data, info } = await sharp(Buffer.from(svg), { density: 300 }).resize(tamanho, tamanho).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4));
}

/** Os PNGs dentro do .ico, por tamanho. */
function pngsDoIco(buf: Buffer): Map<number, Buffer> {
  const n = buf.readUInt16LE(4);
  const m = new Map<number, Buffer>();
  for (let i = 0; i < n; i++) {
    const e = 6 + i * 16;
    const lado = buf.readUInt8(e) || 256;
    m.set(lado, buf.subarray(buf.readUInt32LE(e + 12), buf.readUInt32LE(e + 12) + buf.readUInt32LE(e + 8)));
  }
  return m;
}

describe("favicon.ico (aba do navegador, endereço fixo)", () => {
  /**
   * Arquivo estático gerado por scripts/gerar-favicon.mjs com o desenho da
   * marca da INSTALAÇÃO (modo raiz = VAZXPRESS). Comparado pixel a pixel com
   * o desenho atual: um .ico esquecido de outra identidade falha aqui.
   */
  it("é o desenho ATUAL da instalação (VX no modo raiz), pixel a pixel", async () => {
    const png = pngsDoIco(readFileSync("app/favicon.ico")).get(32);
    expect(png, "o .ico precisa ter 32×32 (rode node scripts/gerar-favicon.mjs)").toBeTruthy();
    const { data } = await sharp(png!).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const esperado = await pixels(svgDoDesenho("app", "vazxpress"), 32);
    let diferentes = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const a = Array.from(data.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 3));
      if (!perto(a, esperado(x, y).slice(0, 3), 48)) diferentes++;
    }
    expect(diferentes, "pixels fora do desenho atual").toBeLessThan(32);
  });
  it("tem 16, 32 e 48 px", () => {
    expect([...pngsDoIco(readFileSync("app/favicon.ico")).keys()].sort((a, b) => a - b)).toEqual([16, 32, 48]);
  });
  it("favicon PNG e ícone do app são o mesmo desenho", () => {
    expect(svgFavicon()).toBe(svgAppIcon());
  });
});

/** Pixel claro o bastante pra ser traço do símbolo (V branco, X e curva azuis), não fundo. */
const ehTraco = (p: number[]) => Math.max(p[0], p[1], p[2]) > 150;
const ehBranco = (p: number[]) => p[0] > 210 && p[1] > 210 && p[2] > 210;
const ehAzulVx = (p: number[]) => p[2] > 200 && p[0] < 60 && p[1] > 90 && p[1] < 200;

describe("ícones VAZXPRESS (modo raiz)", () => {
  it("app: fundo azul-noite, V branco e X azul presentes", async () => {
    const px = await pixels(svgDoDesenho("app", "vazxpress"), 200);
    const fundo = px(100, 14);
    expect(fundo[2]).toBeGreaterThan(fundo[0]);
    expect(Math.max(...fundo.slice(0, 3))).toBeLessThan(80);
    let brancos = 0, azuis = 0;
    for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
      const p = px(x, y);
      if (ehBranco(p)) brancos++;
      if (ehAzulVx(p)) azuis++;
    }
    expect(brancos, "o V branco").toBeGreaterThan(800);
    expect(azuis, "o X e a curva azuis").toBeGreaterThan(1500);
  });
  it("app: cantos arredondados transparentes (raio 44)", async () => {
    const px = await pixels(svgDoDesenho("app", "vazxpress"), 200);
    expect(px(1, 1)[3]).toBe(0);
    expect(px(198, 198)[3]).toBe(0);
  });
  it("maskable: fundo sangra até a borda", async () => {
    const px = await pixels(svgDoDesenho("maskable", "vazxpress"), 200);
    for (const [x, y] of [[0, 0], [199, 0], [0, 199], [199, 199]]) expect(px(x, y)[3]).toBe(255);
  });
  it("maskable: o símbolo inteiro cabe no círculo seguro (raio 40%)", async () => {
    const px = await pixels(svgDoDesenho("maskable", "vazxpress"), 200);
    let fora = 0;
    for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
      if (ehTraco(px(x, y)) && Math.hypot(x - 100, y - 100) > 80) fora++;
    }
    expect(fora).toBe(0);
  });
  it("badge: transparente, silhueta branca, nada encostando na borda", async () => {
    const px = await pixels(svgDoDesenho("badge", "vazxpress"), 96);
    expect(px(2, 2)[3]).toBe(0);
    let brancos = 0;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
      const p = px(x, y);
      if (p[3] > 200) {
        brancos++;
        expect(p.slice(0, 3)).toEqual([255, 255, 255]);
      }
    }
    expect(brancos).toBeGreaterThan(400);
    for (let i = 0; i < 96; i++) for (const [x, y] of [[i, 0], [i, 95], [0, i], [95, i]]) expect(px(x, y)[3]).toBe(0);
  });
  it("modo multiempresa usa a identidade neutra nos ícones", () => {
    expect(svgDoDesenho("app", "zxp")).toBe(svgAppIcon());
    expect(svgDoDesenho("maskable", "zxp")).toBe(svgMaskable());
    expect(svgDoDesenho("badge", "zxp")).toBe(svgBadge());
  });
});

describe("maskable ZXP (identidade neutra, Android)", () => {
  it("fundo sangra até a borda — quem arredonda é o sistema", async () => {
    const px = await pixels(svgMaskable(), 200);
    for (const [x, y] of [[0, 0], [199, 0], [0, 199], [199, 199]]) expect(perto(px(x, y), rgb(MARCA_ONYX))).toBe(true);
  });
  it("o Z inteiro cabe no círculo seguro (raio 40%): nada é cortado por máscara redonda", async () => {
    const px = await pixels(svgMaskable(), 200);
    let fora = 0;
    for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
      if (perto(px(x, y), rgb(MARCA_DOURADO), 60) && Math.hypot(x - 100, y - 100) > 80) fora++;
    }
    expect(fora).toBe(0);
  });
});

describe("badge ZXP (identidade neutra, notificação no Android)", () => {
  it("fundo transparente e traço branco — o Android usa só o alfa", async () => {
    const px = await pixels(svgBadge(), 96);
    expect(px(2, 2)[3]).toBe(0);
    expect(px(48, 48)[3]).toBeGreaterThan(200); // a diagonal passa no centro
    expect(px(48, 48).slice(0, 3)).toEqual([255, 255, 255]);
  });
  it("nenhuma ponta do Z encosta na borda (seria cortada)", async () => {
    const px = await pixels(svgBadge(), 96);
    for (let i = 0; i < 96; i++) for (const [x, y] of [[i, 0], [i, 95], [0, i], [95, i]]) expect(px(x, y)[3]).toBe(0);
  });
});

describe("versão dos ícones", () => {
  it("é um hash do desenho: estável entre chamadas e com 8 dígitos hex", () => {
    expect(VERSAO_DOS_ICONES).toMatch(/^[0-9a-f]{8}$/);
  });
  it("toda URL de ícone leva a versão", () => {
    for (const nome of Object.keys(VARIANTES_DE_ICONE) as (keyof typeof VARIANTES_DE_ICONE)[]) {
      expect(urlDoIcone(nome)).toBe(`/icone/${nome}?v=${VERSAO_DOS_ICONES}`);
    }
  });
  it("versão atual: cache de um ano; sem versão ou versão velha: cache curto", () => {
    expect(cacheDoIcone(VERSAO_DOS_ICONES)).toContain("immutable");
    expect(cacheDoIcone(null)).toContain("must-revalidate");
    expect(cacheDoIcone("00000000")).toContain("must-revalidate");
  });
});

describe("ícones do manifest", () => {
  const icones = iconesDoManifest();
  it("any e maskable em entradas separadas, 192 e 512 de cada", () => {
    expect(icones.filter((i) => i.purpose === "any").map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    expect(icones.filter((i) => i.purpose === "maskable").map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
  });
  it("todos versionados", () => {
    for (const i of icones) expect(i.src).toContain(`?v=${VERSAO_DOS_ICONES}`);
  });
});
