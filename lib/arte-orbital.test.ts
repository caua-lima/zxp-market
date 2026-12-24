import { describe, expect, it } from "vitest";
import { desenhoDaArte, type VarianteDaArte } from "./arte-orbital";

/**
 * A curva da marca, travada pela geometria — o que dá pra errar sem perceber
 * olhando uma tela só: desenho vazando da moldura (cortado num tamanho e não
 * em outro), nó demais, a parte de trás mais grossa que a frente.
 */

const VARIANTES: VarianteDaArte[] = ["mini", "lateral", "login", "boas-vindas"];
const numeros = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
const pares = (d: string) => {
  const n = numeros(d);
  const p: [number, number][] = [];
  for (let i = 0; i + 1 < n.length; i += 2) p.push([n[i], n[i + 1]]);
  return p;
};
/** Espessura aproximada de um crescente: maior distância entre pontos da ida e da volta no mesmo índice. */
function espessura(d: string) {
  const p = pares(d);
  const meio = Math.floor(p.length / 2);
  let max = 0;
  for (let i = 0; i < meio; i++) {
    const [a, b] = [p[i], p[p.length - 1 - i]];
    max = Math.max(max, Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  return max;
}

describe.each(VARIANTES)("arte da curva — %s", (v) => {
  const d = desenhoDaArte(v);
  const [x0, y0, w, h] = d.viewBox.split(" ").map(Number);

  it("é determinística (mesmo desenho no servidor e no navegador)", () => {
    expect(desenhoDaArte(v)).toEqual(d);
  });

  it("frente, trás, trilho e nós ficam dentro da moldura", () => {
    for (const caminho of [d.frente, d.tras ?? "", d.trilho]) {
      for (const [x, y] of pares(caminho)) {
        expect(x).toBeGreaterThanOrEqual(x0 - 0.5);
        expect(x).toBeLessThanOrEqual(x0 + w + 0.5);
        expect(y).toBeGreaterThanOrEqual(y0 - 0.5);
        expect(y).toBeLessThanOrEqual(y0 + h + 0.5);
      }
    }
    for (const n of d.nos) {
      expect(n.x - d.raioDoNo).toBeGreaterThanOrEqual(x0);
      expect(n.x + d.raioDoNo).toBeLessThanOrEqual(x0 + w);
      expect(n.y - d.raioDoNo).toBeGreaterThanOrEqual(y0);
      expect(n.y + d.raioDoNo).toBeLessThanOrEqual(y0 + h);
    }
  });

  it("no máximo três nós luminosos", () => {
    expect(d.nos.length).toBeGreaterThanOrEqual(1);
    expect(d.nos.length).toBeLessThanOrEqual(3);
  });

  it("a frente é o traço grosso; a parte de trás é fina (perspectiva)", () => {
    expect(d.tras, "toda variante tem a volta por trás").toBeTruthy();
    expect(espessura(d.frente)).toBeGreaterThan(espessura(d.tras!) * 2);
  });

  it("os caminhos são fechados e sem NaN", () => {
    for (const caminho of [d.frente, d.tras ?? "Z"]) {
      expect(caminho).toMatch(/Z\s*$/);
      expect(caminho).not.toContain("NaN");
    }
    expect(d.trilho).not.toContain("NaN");
  });
});
