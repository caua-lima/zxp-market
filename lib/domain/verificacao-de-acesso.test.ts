import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ehRecusa, esperaDepoisDaFalha, verificarAteResponder } from "./verificacao-de-acesso";

const semConexao = Object.assign(new Error("client is offline"), { code: "unavailable" });
const recusado = Object.assign(new Error("Missing or insufficient permissions"), { code: "permission-denied" });

describe("ehRecusa", () => {
  it("só o banco dizendo não é recusa", () => {
    expect(ehRecusa(recusado)).toBe(true);
    for (const e of [semConexao, new Error("x"), { code: "resource-exhausted" }, { code: "unauthenticated" }, null, undefined, "permission-denied"]) expect(ehRecusa(e)).toBe(false);
  });
});

describe("esperaDepoisDaFalha", () => {
  it("cresce e para em 30 s", () => {
    expect([1, 2, 3, 4, 5, 6, 99].map(esperaDepoisDaFalha)).toEqual([2000, 4000, 8000, 15000, 30000, 30000, 30000]);
    expect(esperaDepoisDaFalha(0)).toBe(2000);
  });
});

describe("verificarAteResponder", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const montar = (conferir: () => Promise<boolean>, confirmarRecusa = vi.fn(async () => true)) => {
    const aoRecusar = vi.fn(), aoFalhar = vi.fn(), aoTentar = vi.fn();
    return { v: verificarAteResponder({ conferir, confirmarRecusa, aoRecusar, aoFalhar, aoTentar }), confirmarRecusa, aoRecusar, aoFalhar, aoTentar };
  };

  it("sem conexão: avisa, tenta de novo sozinho e para quando responde", async () => {
    const conferir = vi.fn().mockRejectedValueOnce(semConexao).mockRejectedValueOnce(semConexao).mockResolvedValue(true);
    const m = montar(conferir);
    await vi.advanceTimersByTimeAsync(0);
    expect(m.aoFalhar).toHaveBeenLastCalledWith(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(m.aoFalhar).toHaveBeenLastCalledWith(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(conferir).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(conferir).toHaveBeenCalledTimes(3);
    expect(m.aoRecusar).not.toHaveBeenCalled();
    expect(m.confirmarRecusa).not.toHaveBeenCalled(); // quem entrou não custa pergunta nenhuma ao servidor
    expect(m.aoTentar).toHaveBeenCalledTimes(2);
  });

  it.each([["o banco recusou", () => Promise.reject(recusado)], ["não achou o cadastro", () => Promise.resolve(false)]])("%s e o servidor também: nega e não insiste", async (_, resposta) => {
    const conferir = vi.fn(resposta);
    const m = montar(conferir);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(m.aoRecusar).toHaveBeenCalledTimes(1);
    expect(m.aoFalhar).not.toHaveBeenCalled();
    m.v.agora();
    expect(conferir).toHaveBeenCalledTimes(1);
  });

  it.each([["o banco recusou", () => Promise.reject(recusado)], ["não achou o cadastro", () => Promise.resolve(false)]])("%s mas o servidor diz que tem acesso: não barra, confere de novo", async (_, resposta) => {
    const conferir = vi.fn().mockImplementationOnce(resposta).mockResolvedValue(true);
    const m = montar(conferir, vi.fn(async () => false));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(m.aoRecusar).not.toHaveBeenCalled();
    expect(m.aoFalhar).toHaveBeenCalledTimes(1);
    expect(conferir).toHaveBeenCalledTimes(2);
  });

  it("sem resposta do servidor ninguém é barrado", async () => {
    const m = montar(vi.fn(async () => false), vi.fn().mockRejectedValue(new Error("504")));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(m.aoRecusar).not.toHaveBeenCalled();
    expect(m.aoFalhar.mock.calls.length).toBeGreaterThan(1);
  });

  it("\"tentar agora\" adianta a tentativa sem dobrar", async () => {
    let soltar: () => void = () => {};
    const conferir = vi.fn().mockRejectedValueOnce(semConexao).mockImplementation(() => new Promise<boolean>((r) => { soltar = () => r(true); }));
    const m = montar(conferir);
    await vi.advanceTimersByTimeAsync(0);
    m.v.agora(); m.v.agora();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(conferir).toHaveBeenCalledTimes(2);
    soltar();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(conferir).toHaveBeenCalledTimes(2);
  });

  it("saiu da conta no meio: não avisa nem tenta mais", async () => {
    let falhar: (e: unknown) => void = () => {};
    const conferir = vi.fn().mockImplementation(() => new Promise<boolean>((_, r) => { falhar = r; }));
    const m = montar(conferir);
    m.v.parar();
    falhar(semConexao);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.aoFalhar).not.toHaveBeenCalled();
    expect(conferir).toHaveBeenCalledTimes(1);
  });
});
