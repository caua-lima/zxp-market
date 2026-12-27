import { describe, expect, it } from "vitest";
import { decidir, momentoDe, type CampanhaDoRobo } from "./regras-ads";
import { aindaVale, comRecados, conhecimento, ehDia, emOrdem, enxugar, lerCampanhaCitada, limparTexto, valePadrao, type Duvida, type Saber } from "./saber";

/** Loja inventada. */
const HOJE = "2026-03-20";
const campanha = (id: string): CampanhaDoRobo => ({
  id, nome: id, canal: "full", status: "ativa", produtos: ["Caneca"], roasObjetivo: 10, verbaDiaria: 50, gasto: 100, cliques: 200, vendasDiretas: 20, receitaDireta: 1000, lucroDireto: 20, margemDireta: 2,
  gastoMedioPorDia: 20, lucroDeUmaVenda: 10, diasDeProduto: 200, estoque: [], mudouRoas: null, mudouVerba: null, faltaOntem: false,
} as unknown as CampanhaDoRobo);
const saber = (x: Partial<Saber>): Saber => ({ id: "s", pergunta: "p", resposta: "r", por: "Dono", em: 1, ...x });
const duvida = (id: string, em: number, x: Partial<Duvida> = {}): Duvida => ({ id, pergunta: id, de: { email: "a@x.com", nome: "A" }, em, aba: "ads", situacao: "aberta", ...x });

describe("o que o dono ensinou", () => {
  it("vale até o dia que ele disse, inclusive", () => {
    expect([aindaVale({}, HOJE), aindaVale({ ate: HOJE }, HOJE), aindaVale({ ate: "2026-03-19" }, HOJE)]).toEqual([true, true, false]);
  });
  it("recado de campanha não responde pergunta de qualquer um", () => {
    const tudo = [saber({ id: "geral" }), saber({ id: "dela", campanha: { id: "c1", nome: "C1" } }), saber({ id: "velho", ate: "2026-03-01" })];
    expect(conhecimento(tudo, HOJE).map((s) => s.id)).toEqual(["geral"]);
  });
  it("recado que segura manda mais que a regra; o outro só aparece na ficha", () => {
    const [a, b, c] = comRecados([campanha("c1"), campanha("c2"), campanha("c3")], [
      saber({ campanha: { id: "c1", nome: "C1" }, resposta: "Estou testando a foto nova.", segurar: true, ate: "2026-03-25" }),
      saber({ campanha: { id: "c2", nome: "C2" }, resposta: "Chega mais na terça.", ate: "2026-03-25" }),
      saber({ campanha: { id: "c3", nome: "C3" }, resposta: "Venceu.", segurar: true, ate: "2026-03-01" }),
    ], HOJE);
    const m = momentoDe(HOJE, 14);
    expect(decidir(campanha("c1"), m).grupo).toBe("mexer");
    expect(decidir(a, m)).toMatchObject({ grupo: "deixar", titulo: "Não mexa até 25/03", porque: 'Recado do Cauã: "Estou testando a foto nova."' });
    expect(decidir(b, m).grupo).toBe("mexer");
    expect(decidir(b, m).avisos).toContain("O Cauã disse (vale até 25/03): Chega mais na terça.");
    expect(c).toEqual(campanha("c3"));
  });
});

describe("dúvidas", () => {
  it("quem espera há mais tempo vem primeiro, e só as fechadas saem do histórico", () => {
    const fechadas = Array.from({ length: 80 }, (_, i) => duvida(`f${i}`, i, { situacao: "respondida", respondidaEm: i }));
    const lista = enxugar([...fechadas, duvida("nova", 900), duvida("velha", 100)]);
    expect(lista.slice(0, 3).map((d) => d.id)).toEqual(["velha", "nova", "f79"]);
    expect(lista).toHaveLength(62);
    expect(emOrdem([])).toEqual([]);
  });
  it("sugere quanto a resposta vale: campanha, sempre, ou só agora quando fala de hoje", () => {
    expect(valePadrao({ pergunta: "posso subir?", campanha: { id: "1", nome: "C" } })).toBe("campanha");
    expect(valePadrao({ pergunta: "Posso fazer kit?" })).toBe("sempre");
    for (const p of ["O caminhão vem hoje?", "Mando agora?", "E amanhã, o que eu faço?", "a entrega desta semana chegou?"]) expect(valePadrao({ pergunta: p }), p).toBe("so_esta");
  });
});

describe("o que chega da tela", () => {
  it("texto limpo e curto", () => {
    expect(limparTexto("  oi \t  tudo\r\n\n\n\nbem  ", 100)).toBe("oi tudo\n\nbem");
    expect(limparTexto("abcdef", 3)).toBe("abc");
    expect(limparTexto({ a: 1 }, 10)).toBe("");
  });
  it("campanha e dia só do formato certo", () => {
    expect(lerCampanhaCitada({ id: "123", nome: " Caneca  Full " })).toEqual({ id: "123", nome: "Caneca Full" });
    for (const v of [null, {}, { id: "a/b", nome: "x" }, { id: "1", nome: "" }, "1"]) expect(lerCampanhaCitada(v)).toBeUndefined();
    expect([ehDia("2026-03-20"), ehDia("2026-13-40"), ehDia("ontem"), ehDia(3)]).toEqual([true, false, false, false]);
  });
});
