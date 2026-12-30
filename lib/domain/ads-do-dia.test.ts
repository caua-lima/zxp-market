import { describe, expect, it } from "vitest";
import { contarDoDia, pioresPrimeiro } from "./ads-do-dia";

const c = (id: string, cost: number, lucroAposAds: number | null, margem: number | null, receita = 100) => ({ id, cost, lucroAposAds, margem, receita });
const LISTA = [c("boa", 5, 20, 20), c("parada", 0, null, null, 0), c("perde pouco", 5, -2, -2), c("no alvo", 5, 10, 10), c("vendeu sem gastar", 0, 30, 30), c("perde muito", 9, -9, null, 0), c("baixa", 5, 4, 4), c("sem custo", 5, null, null)];

describe("a lista de um dia", () => {
  it("vem do pior para o melhor, e quem não gastou fica no fim", () => {
    expect(pioresPrimeiro(LISTA, 10).map((x) => x.id)).toEqual(["perde muito", "perde pouco", "sem custo", "baixa", "no alvo", "boa", "vendeu sem gastar", "parada"]);
  });
  it("conta cada situação", () => {
    expect(contarDoDia(LISTA, 10)).toEqual({ prejuizo: 2, semconta: 1, baixa: 1, boa: 2, semgasto: 2 });
  });
});
