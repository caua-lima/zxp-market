import { describe, expect, it } from "vitest";
import { achadosNoAr, depoisDaTroca, gruposPraCorrigir, juntarComAnterior, lerConferencia, type AnuncioNoAr, type ConferenciaNoAr } from "./no-ar";

const RUIM = "**Garrafa** térmica", BOA = "Garrafa térmica de inox, leve e firme.";
const anuncio = (n: number, extra: Partial<AnuncioNoAr> = {}): AnuncioNoAr => ({ mlb: `MLB${n}`, titulo: `Garrafa ${n}`, miniatura: "", link: "", pausado: false, full: false, marca: `m${n}`, achados: achadosNoAr(RUIM), catalogo: null, trocada: null, ...extra });
const conferencia = (...anuncios: AnuncioNoAr[]): ConferenciaNoAr => ({ em: 10, por: "dono@x.com", conferidos: 40, semLer: [], anuncios });

describe("descrições no ar", () => {
  it("aponta o que o comprador vê errado, e não cobra seção de anúncio que já vende", () => {
    expect(achadosNoAr(RUIM).map((a) => a.codigo)).toEqual(["descricao_marcacao"]);
    expect(achadosNoAr(BOA)).toEqual([]);
  });

  it("junta quem tem o mesmo texto e põe na frente o que está errado e vendendo", () => {
    const leve = achadosNoAr("Chá que ajuda a emagrecer.");
    const g = gruposPraCorrigir(conferencia(anuncio(1, { achados: leve }), anuncio(2, { pausado: true }), anuncio(3, { marca: "x", pausado: true }), anuncio(4, { marca: "x", full: true }), anuncio(5, { achados: [], trocada: { em: 1, por: "d" } })));
    expect(g.map((x) => [x.anuncios.map((a) => a.mlb), x.grave])).toEqual([[["MLB4", "MLB3"], true], [["MLB2"], true], [["MLB1"], false]]);
  });

  it("sem descrição não junta: são produtos diferentes, e cada um precisa da sua", () => {
    const vazio = { marca: "igual", achados: achadosNoAr("") };
    expect(gruposPraCorrigir(conferencia(anuncio(1, vazio), anuncio(2, vazio))).map((g) => g.anuncios.map((a) => a.mlb))).toEqual([["MLB1"], ["MLB2"]]);
    // No produto do catálogo o comprador vê a de lá: vale olhar, não é erro à vista.
    expect(gruposPraCorrigir(conferencia(anuncio(1, vazio), anuncio(2, { ...vazio, catalogo: "MLB17", achados: achadosNoAr("", "MLB17") }))).map((g) => g.grave)).toEqual([true, false]);
    // Promessa contra doença não trava o texto, mas é pra corrigir, não só olhar.
    expect(gruposPraCorrigir(conferencia(anuncio(3, { achados: achadosNoAr("Erva que previne gripe.") })))[0].grave).toBe(true);
  });

  it("trocar tira o erro da lista e deixa a volta", () => {
    const trocada = { em: 20, por: "dono@x.com" };
    const c = depoisDaTroca(conferencia(anuncio(1), anuncio(2)), { mlbs: ["MLB1"], texto: BOA, marca: "nova", trocada });
    expect(c.anuncios[0]).toMatchObject({ mlb: "MLB1", marca: "nova", achados: [], trocada });
    expect(gruposPraCorrigir(c).map((g) => g.anuncios[0].mlb)).toEqual(["MLB2"]);
    // Voltou ao texto antigo: o erro reaparece.
    expect(depoisDaTroca(c, { mlbs: ["MLB1"], texto: RUIM, marca: "m1", trocada: null }).anuncios[0]).toMatchObject({ achados: [{ codigo: "descricao_marcacao" }], trocada: null });
  });

  it("conferir de novo só lembra da troca se o texto no ar ainda é o mesmo", () => {
    const trocada = { em: 20, por: "d" }, antes = conferencia(anuncio(1, { marca: "nova", achados: [], trocada }), anuncio(2, { marca: "nova2", achados: [], trocada }));
    const depois = juntarComAnterior(conferencia(anuncio(1, { marca: "nova", achados: [] }), anuncio(2, { marca: "mexida no ML", achados: [] }), anuncio(3)), antes);
    expect(depois.anuncios.map((a) => [a.mlb, Boolean(a.trocada)])).toEqual([["MLB1", true], ["MLB3", false]]);
  });

  it("lê o que está guardado sem confiar no formato", () => {
    const c = conferencia(anuncio(1));
    expect(lerConferencia(JSON.parse(JSON.stringify(c)))).toEqual(c);
    expect(lerConferencia(undefined)).toBeNull();
    expect(lerConferencia({ em: 5, anuncios: [{ mlb: "x" }, null, { mlb: "MLB9" }] })?.anuncios).toEqual([{ mlb: "MLB9", titulo: "", miniatura: "", link: "", pausado: false, full: false, marca: "MLB9", achados: [], catalogo: null, trocada: null }]);
    const guardado = conferencia(anuncio(1, { catalogo: "MLB17", trocada: { em: 5, por: "d", semAntes: true } }));
    expect(lerConferencia(JSON.parse(JSON.stringify(guardado)))).toEqual(guardado);
  });
});
