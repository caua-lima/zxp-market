import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { falhou } from "@/lib/domain/anuncio/tarefas";

type Programa = (typeof import("./programa"))["programa"];
let programa: Programa, guardado: Map<string, string>, regra: string, estado: () => Promise<unknown>;
const buscar = vi.fn();
const LIGADO = { programa: "programa-do-dash", versao: 1, login: "ligado" };
const PEDIDO = { nome: "anuncio", pedido: "x", esquema: {}, esforco: "low" as const, fotos: [] };

beforeEach(async () => {
  guardado = new Map(); regra = "granted"; estado = async () => LIGADO;
  buscar.mockReset().mockImplementation(async (url: string) => { if (!url.endsWith("/estado")) throw new Error("não esperado"); const e = await estado(); return { json: async () => e }; });
  vi.stubGlobal("fetch", buscar);
  vi.stubGlobal("localStorage", { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v), removeItem: (k: string) => void guardado.delete(k) });
  vi.stubGlobal("navigator", { permissions: { query: async () => { if (regra === "sem_regra") throw new TypeError("nome desconhecido"); return { state: regra }; } } });
  vi.resetModules();
  ({ programa } = await import("./programa"));
});
afterEach(() => vi.unstubAllGlobals());

describe("procurar o programa", () => {
  it("quem nunca ligou não vê pergunta nenhuma do navegador", async () => {
    await programa.procurar();
    expect(buscar).not.toHaveBeenCalled();
    expect(programa.ler()).toBe("desligado");
  });

  it("ligou uma vez, da próxima acha sozinho", async () => {
    await programa.procurar(true);
    expect(programa.ler()).toBe("ligado");
    vi.resetModules();
    const outra = (await import("./programa")).programa;
    await outra.procurar();
    expect(outra.ligado()).toBe(true);
  });

  it("a permissão foi tirada no navegador: não pergunta de novo sem clique", async () => {
    await programa.procurar(true);
    buscar.mockClear(); regra = "prompt";
    await programa.procurar();
    expect(buscar).not.toHaveBeenCalled();
    expect(programa.ler()).toBe("desligado");
  });

  it("bloqueado, fechado, sem login e outro programa na porta viram situações diferentes", async () => {
    regra = "denied"; estado = async () => { throw new TypeError("Failed to fetch"); }; await programa.procurar(true); expect(programa.ler()).toBe("bloqueado");
    regra = "sem_regra"; await programa.procurar(true); expect(programa.ler()).toBe("fechado");
    estado = async () => ({ ...LIGADO, login: "sem_login" }); await programa.procurar(true); expect(programa.ler()).toBe("sem_login");
    estado = async () => ({ ola: 1 }); await programa.procurar(true); expect(programa.ler()).toBe("fechado");
  });

  it("se o programa respondeu, vale a resposta, diga a permissão o que disser", async () => {
    regra = "denied";
    await programa.procurar(true);
    expect(programa.ligado()).toBe(true);
  });

  it("procurar e não achar não conta como ligado neste navegador", async () => {
    estado = async () => { throw new TypeError("Failed to fetch"); };
    await programa.procurar(true);
    expect(guardado.size).toBe(0);
  });

  it("desligar aqui esquece este navegador", async () => {
    await programa.procurar(true);
    programa.desligar();
    buscar.mockClear();
    await programa.procurar();
    expect([programa.ler(), buscar.mock.calls.length]).toEqual(["desligado", 0]);
  });
});

describe("pedir", () => {
  it("manda pro programa e devolve o que o ChatGPT respondeu", async () => {
    buscar.mockResolvedValue({ json: async () => ({ ok: true, resposta: { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: '{"a":1}' }] }] } }) });
    expect(await programa.responder(PEDIDO)).toEqual({ json: { a: 1 }, buscas: 0, paginas: [] });
    expect(buscar.mock.calls[0][0]).toBe("http://127.0.0.1:47823/responder");
    expect(JSON.parse(buscar.mock.calls[0][1].body)).toEqual({ ...PEDIDO, modelo: "gpt-6.2-sol" });
  });

  it("programa fechou no meio: diz isso, e a tela para de oferecer", async () => {
    await programa.procurar(true);
    buscar.mockRejectedValue(new TypeError("Failed to fetch"));
    const r = await programa.responder(PEDIDO);
    expect(falhou(r) && r.codigo).toBe("programa_fechado");
    await vi.waitFor(() => expect(programa.ler()).toBe("fechado"));
  });

  it("login vencido no meio muda a situação; limite do plano, não", async () => {
    await programa.procurar(true);
    buscar.mockResolvedValue({ json: async () => ({ ok: false, erro: { codigo: "limite_do_plano", texto: "Limite." } }) });
    expect(await programa.responder(PEDIDO)).toEqual({ codigo: "limite_do_plano", falha: "Limite." });
    expect(programa.ler()).toBe("ligado");
    buscar.mockResolvedValue({ json: async () => ({ ok: false, erro: { codigo: "sem_login", texto: "Entre." } }) });
    await programa.responder(PEDIDO);
    expect(programa.ler()).toBe("sem_login");
  });
});
