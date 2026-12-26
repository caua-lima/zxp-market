import { describe, expect, it } from "vitest";
import { emPedacos, lerImagem } from "./arquivo-imagem";

const png = (l: number, a: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, l >> 8, l & 255, 0, 0, a >> 8, a & 255, 8, 2, 0]);
/** JPEG com um bloco APP0 antes do tamanho, como as câmeras gravam. */
const jpeg = (l: number, a: number, sof = 0xc0) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xff, sof, 0, 17, 8, a >> 8, a & 255, l >> 8, l & 255, 3, 0, 0, 0, 0, 0]);

describe("lerImagem", () => {
  it("lê tipo e tamanho de PNG e JPEG (comum e progressivo)", () => {
    expect(lerImagem(png(1200, 1536))).toEqual({ mime: "image/png", largura: 1200, altura: 1536 });
    expect(lerImagem(jpeg(1200, 1536))).toEqual({ mime: "image/jpeg", largura: 1200, altura: 1536 });
    expect(lerImagem(jpeg(800, 600, 0xc2))).toEqual({ mime: "image/jpeg", largura: 800, altura: 600 });
  });
  it("recusa o que não é imagem, mesmo com nome de imagem", () => {
    for (const t of ["<svg onload=alert(1)>", "<!doctype html><script>", "GIF89a", ""]) expect(lerImagem(new TextEncoder().encode(t))).toBeNull();
    expect(lerImagem(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(lerImagem(png(0, 100))).toBeNull();
  });
});

describe("emPedacos", () => {
  it("corta sem perder byte", () => {
    const b = Uint8Array.from({ length: 25 }, (_, i) => i);
    const p = emPedacos(b, 10);
    expect(p.map((x) => x.length)).toEqual([10, 10, 5]);
    expect(p.flatMap((x) => [...x])).toEqual([...b]);
  });
});
