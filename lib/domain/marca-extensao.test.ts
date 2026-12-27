import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { C, COR_DA_MARGEM, chip, rgb } from "../../extensao-vigia-full/marca.js";
import { svgDoDesenho } from "../icone-desenho";

const PASTA = "extensao-vigia-full";
const ler = (arquivo: string) => readFileSync(`${PASTA}/${arquivo}`, "utf8");
const telas = readdirSync(PASTA).filter((f) => /\.(js|html)$/.test(f));
const coresDe = (texto: string) => (texto.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((c) => c.toUpperCase());

describe("a extensão usa a identidade VAZXPRESS", () => {
  it("toda cor da paleta dela é um token do Dash", () => {
    const doDash = new Set(coresDe(readFileSync("app/globals.css", "utf8").split("/* ===")[0]));
    for (const [nome, cor] of Object.entries(C)) expect(doDash.has(cor.toUpperCase()), `${nome} ${cor}`).toBe(true);
  });

  it("nenhuma tela tem cor fora da paleta (nem a dourada antiga, nem a do ML)", () => {
    const paleta = new Set(Object.values(C).map((c) => c.toUpperCase()));
    for (const f of telas) expect(coresDe(ler(f)).filter((c) => !paleta.has(c)), f).toEqual([]);
    // As curtas (#fff, #333) escapariam da regra acima.
    for (const f of telas) expect(ler(f).match(/(?:background|color|border)[^;"'`]*#[0-9a-fA-F]{3}\b(?![0-9a-fA-F])/g) ?? [], f).toEqual([]);
  });

  it("a etiqueta diz a situação pela cor, sempre no fundo da marca", () => {
    expect(COR_DA_MARGEM).toEqual({ saudavel: C.sucesso, atencao: C.atencao, prejuizo: C.erro });
    expect(chip(C.erro)).toContain(`background:${C.superficie};color:${C.erro}`);
    expect(rgb("#41DFB2")).toBe("65,223,178");
  });

  it("os arquivos que o manifest promete existem, e a página do ML pode carregar a marca e o logo", () => {
    const m = JSON.parse(ler("manifest.json"));
    const icones = [...Object.values(m.icons), ...Object.values(m.action.default_icon)] as string[];
    for (const i of icones) expect(readdirSync(PASTA), i).toContain(i);
    expect(m.web_accessible_resources[0].resources).toEqual(expect.arrayContaining(["margem-promocao.js", "marca.js", "icone.png"]));
    expect(m.name).toMatch(/^VAZXPRESS/);
  });

  it("o ícone é o desenho ATUAL do app (rode node scripts/gerar-icone-extensao.mjs)", async () => {
    const cru = (b: Buffer) => sharp(b).ensureAlpha().raw().toBuffer();
    const tem = await cru(readFileSync(`${PASTA}/icone.png`));
    const quer = await cru(await sharp(Buffer.from(svgDoDesenho("app", "vazxpress")), { density: 384 }).resize(128, 128).png().toBuffer());
    expect(tem.length).toBe(quer.length);
    let diferentes = 0;
    for (let i = 0; i < tem.length; i++) if (Math.abs(tem[i] - quer[i]) > 48) diferentes++;
    expect(diferentes).toBeLessThan(tem.length / 200);
  });
});
