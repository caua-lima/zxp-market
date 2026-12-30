import { describe, expect, it } from "vitest";
import { idDaCampanha, lerValor, ondeFaltam, situacaoDa, valorNovo } from "../../extensao-vigia-full/sugestao-ads.js";

describe("sugestão do robô na tela de campanhas do ML", () => {
  it("acha o número da campanha no link, e só nele", () => {
    expect(idDaCampanha("https://vendedores.mercadolivre.com.br/publicidade/product-ads/admin/campaigns/1234567/dashboard?navigate_to=x")).toBe("1234567");
    expect(idDaCampanha("https://vendedores.mercadolivre.com.br/publicidade/product-ads/admin/campaigns?status=A")).toBeNull();
    expect(idDaCampanha("/product-ads/admin/sales/campaigns/create")).toBeNull();
  });

  it("lê o valor do jeito que o ML escreve", () => {
    expect(["18.9x", "13x", "14,51x", "R$ 30", "R$ 1.200", "R$ 1.200,50", "—", ""].map(lerValor)).toEqual([18.9, 13, 14.51, 30, 1200, 1200.5, null, null]);
  });

  it("some quando a pessoa já mudou", () => {
    const s = { grupo: "mexer", campo: "roas", de: 16.9, para: 18.4 };
    expect([16.9, 18.4, 17.9, null].map((v) => situacaoDa(s, v))).toEqual(["fazer", "feito", "mudou", "fazer"]);
    expect(situacaoDa({ grupo: "esperar" }, 16.9)).toBe("so_texto");
  });

  it("mostra o número como se digita", () => {
    expect([valorNovo("roas", 18.4), valorNovo("roas", 18), valorNovo("verba", 45), valorNovo("verba", 32.5)].map((x) => x.replace(/\u00a0/g, " "))).toEqual(["18,4", "18,0", "R$ 45", "R$ 32,50"]);
  });

  it("conta o que falta aqui e nas outras páginas", () => {
    const c = { a: { grupo: "mexer" }, b: { grupo: "mexer" }, c: { grupo: "deixar" }, d: { grupo: "mexer" } };
    expect(ondeFaltam(c, { a: "fazer", b: "feito", c: "so_texto" })).toBe("Nesta página: 1 para fazer. Fora dela: 1.");
    expect(ondeFaltam(c, { a: "feito", b: "feito", d: "feito" })).toBe("Nada para fazer agora.");
  });
});
