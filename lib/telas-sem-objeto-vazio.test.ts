import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `{x && ( {/* comentário *\/} )}` não é "nada": parênteses em volta de só um
 * comentário viram um OBJETO vazio, o React não desenha objeto e a tela
 * inteira cai (React #31). Foi o que derrubou a aba Ads em 29/11/2026, quando
 * um painel foi trocado por um comentário. tsc e eslint não pegam.
 */
const RUIM = /(&&|\?|:)\s*\(\s*\{\/\*(?:(?!\*\/)[\s\S])*\*\/\}\s*\)/;

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("telas", () => {
  it("o padrão ruim é reconhecido", () => {
    expect(RUIM.test('{vista === "x" && (\n  {/* saiu */}\n)}')).toBe(true);
    expect(RUIM.test('{vista === "x" && (\n  <div>{/* nota */}</div>\n)}')).toBe(false);
  });
  it("nenhuma tela tem um bloco condicional só com comentário", () => {
    const ruins = [...arquivos("components"), ...arquivos("app")].filter((f) => RUIM.test(readFileSync(f, "utf8")));
    expect(ruins).toEqual([]);
  });
});
