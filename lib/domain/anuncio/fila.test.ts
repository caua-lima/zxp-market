import { describe, expect, it } from "vitest";
import { criarFila } from "./fila";

const respirar = () => new Promise((ok) => setTimeout(ok, 0));

describe("fila de imagens", () => {
  it("roda no máximo o combinado, e a próxima entra quando uma acaba ou falha", async () => {
    const fila = criarFila<number>(2), soltar: Record<number, (falha?: boolean) => void> = {};
    for (const n of [1, 2, 3, 4]) fila.pedir(n, () => new Promise((ok, erro) => { soltar[n] = (falha) => (falha ? erro(new Error("x")) : ok()); }));
    expect(fila.ler()).toEqual({ rodando: [1, 2], esperando: [3, 4] });
    soltar[1](true); await respirar();
    expect(fila.ler()).toEqual({ rodando: [2, 3], esperando: [4] });
    soltar[2](); soltar[3](); await respirar(); soltar[4](); await respirar();
    expect(fila.ler()).toEqual({ rodando: [], esperando: [] });
  });
  it("pedido repetido não entra duas vezes, e dá pra desistir do que não começou", async () => {
    const fila = criarFila<number>(1); let vezes = 0, soltar = () => {};
    const fazer = () => { vezes++; return new Promise<void>((ok) => { soltar = ok; }); };
    fila.pedir(1, fazer); fila.pedir(1, fazer); fila.pedir(2, fazer); fila.pedir(2, fazer);
    expect(fila.ler()).toEqual({ rodando: [1], esperando: [2] });
    fila.limpar(); soltar(); await respirar();
    expect(vezes).toBe(1);
  });
});
