import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { anuncioDaLinha, urlDeItens } from "./itens-em-lote";

describe("leitura de anúncios em lote", () => {
  it("usa a rota nova, com os campos pedidos dentro do body", () =>
    expect(urlDeItens(["MLB1", "MLB2"], "id,status")).toBe("https://api.mercadolibre.com/items/bulk?ids=MLB1,MLB2&attributes=body.id,body.status"));
  it("aceita a resposta nova, a antiga e a sem código", () => {
    const body = { id: "MLB1" };
    for (const linha of [{ status_code: 200, body }, { code: 200, body }, { body }]) expect(anuncioDaLinha(linha)).toBe(body);
  });
  it("anúncio que falhou ou veio sem id não vira anúncio zerado", () => {
    expect(anuncioDaLinha({ status_code: 404, body: { id: "MLB1" } })).toBeNull();
    expect(anuncioDaLinha({ body: {} as { id?: string } })).toBeNull();
    expect(anuncioDaLinha(null)).toBeNull();
  });
  it("ninguém volta pra rota desligada (a trava de devolução é a exceção conhecida: escreve no ML)", () => {
    const usam: string[] = [];
    const varrer = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) varrer(p);
        else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) && readFileSync(p, "utf8").includes("/items?ids=${")) usam.push(p);
      }
    };
    varrer("lib"); varrer("app");
    expect(usam).toEqual(["lib/ml/trava-devolucao.ts"]);
  });
});
