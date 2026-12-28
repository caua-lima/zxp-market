import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nomesDosProdutos } from "./nomes";

const lerAds = vi.fn();
vi.mock("./leitura", () => ({ lerAds: () => lerAds() }));
beforeEach(() => { vi.useFakeTimers(); lerAds.mockReset().mockResolvedValue({ estoques: [{ produto: "Caneca", canal: "full" }, { produto: "Caneca", canal: "agencias" }, { produto: "Tigela", canal: "full" }] }); });
afterEach(() => vi.useRealTimers());

describe("os nomes dos produtos", () => {
  it("já chegaram: responde na hora e não lê nada", async () => {
    const dizer = vi.fn();
    expect(await nomesDosProdutos(() => ["Garfo"], dizer)).toEqual(["Garfo"]);
    expect(dizer).not.toHaveBeenCalled();
    expect(lerAds).not.toHaveBeenCalled();
  });
  it("chegam enquanto ele espera: usa os do Estoque", async () => {
    let nomes: string[] | null = null;
    const dizer = vi.fn(), r = nomesDosProdutos(() => nomes, dizer);
    await vi.advanceTimersByTimeAsync(500);
    nomes = ["Garfo"];
    await vi.advanceTimersByTimeAsync(200);
    expect(await r).toEqual(["Garfo"]);
    expect(dizer).toHaveBeenCalledWith("Carregando os produtos…");
    expect(lerAds).not.toHaveBeenCalled();
  });
  it("não chegam, ou o Estoque falhou: usa os da leitura do Ads, sem repetir", async () => {
    const r = nomesDosProdutos(() => null);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await r).toEqual(["Caneca", "Tigela"]);
    expect(await nomesDosProdutos(() => [])).toEqual(["Caneca", "Tigela"]);
    expect(lerAds).toHaveBeenCalledTimes(2);
  });
  it("nada respondeu: volta vazio", async () => {
    lerAds.mockResolvedValue(null);
    const r = nomesDosProdutos(() => null);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await r).toEqual([]);
  });
});
