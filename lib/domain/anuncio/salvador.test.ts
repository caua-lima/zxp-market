import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aplicarMudancas, lerRascunho, type Rascunho } from "./rascunho";
import { criarSalvador, NaoAdianta, somarMudancas } from "./salvador";
import type { PedidoDeMudanca } from "./juntar";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const base = lerRascunho("abcdefgh12", { produto: { nome: "Garrafa" }, rev: 1 });

/** Um servidor de mentira: guarda o anúncio e o que recebeu; `trava` segura a resposta. */
function montar() {
  const recebidos: PedidoDeMudanca[] = [];
  const s = { atual: base as Rascunho, falha: null as Error | null, trava: null as Promise<void> | null };
  const salvador = criarSalvador({
    inicial: base, pode: { preco: true }, esperaMs: 500,
    enviar: async (m) => { recebidos.push(m); if (s.trava) await s.trava; if (s.falha) throw s.falha; s.atual = { ...aplicarMudancas(s.atual, m, { preco: true }), rev: s.atual.rev + 1 }; return s.atual; },
  });
  return { salvador, recebidos, s };
}
const passar = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("salvar sozinho", () => {
  it("mostra na hora e manda uma vez só, com tudo que foi digitado", async () => {
    const { salvador, recebidos } = montar();
    salvador.mudar({ campos: { nome: "Garrafa T" } });
    salvador.mudar({ campos: { nome: "Garrafa Té" } });
    salvador.mudar({ campos: { marca: "Marca" }, titulo: "Título" });
    expect(salvador.ler()).toMatchObject({ situacao: "salvando", anuncio: { titulo: "Título", produto: { nome: "Garrafa Té", marca: "Marca" } } });
    expect(recebidos).toHaveLength(0);
    await passar(500);
    expect(recebidos).toEqual([{ campos: { nome: "Garrafa Té", marca: "Marca" }, titulo: "Título" }]);
    expect(salvador.ler().situacao).toBe("salvo");
  });

  it("o que foi digitado durante o salvamento não se perde nem some da tela", async () => {
    const { salvador, recebidos, s } = montar();
    let soltar = () => {};
    s.trava = new Promise((ok) => { soltar = ok; });
    salvador.mudar({ titulo: "Um" });
    await passar(500);
    salvador.mudar({ titulo: "Um dois" });
    expect(salvador.ler().anuncio.titulo).toBe("Um dois");
    s.trava = null; soltar();
    await passar(0);
    expect(salvador.ler().anuncio.titulo).toBe("Um dois"); // a resposta velha não apaga o que está na tela
    await passar(500);
    expect(recebidos).toEqual([{ titulo: "Um" }, { titulo: "Um dois" }]);
    expect(salvador.ler().situacao).toBe("salvo");
  });

  it("sem internet: avisa, segura tudo e tenta de novo sozinho", async () => {
    const { salvador, recebidos, s } = montar();
    s.falha = new Error("Sem conexão.");
    salvador.mudar({ titulo: "Um" });
    await passar(500);
    expect(salvador.ler()).toMatchObject({ situacao: "falhou", erro: "Sem conexão.", anuncio: { titulo: "Um" } });
    s.falha = null;
    await passar(4_000);
    expect(recebidos).toHaveLength(2);
    expect(salvador.ler().situacao).toBe("salvo");
    expect(salvador.temPendencia()).toBe(false);
  });

  it("anúncio que não aceita mais mudança: para de tentar e diz por quê", async () => {
    const { salvador, recebidos, s } = montar();
    s.falha = new NaoAdianta("Este anúncio já foi publicado.");
    salvador.mudar({ titulo: "Um" });
    await passar(500);
    await passar(60_000);
    expect(recebidos).toHaveLength(1);
    expect(salvador.ler()).toMatchObject({ situacao: "parado", erro: "Este anúncio já foi publicado." });
    expect(await salvador.salvar()).toBe(false);
  });

  it("antes de chamar a IA, manda já o que falta e espera chegar", async () => {
    const { salvador, recebidos } = montar();
    salvador.mudar({ titulo: "Um" });
    expect(await salvador.salvar()).toBe(true);
    expect(recebidos).toEqual([{ titulo: "Um" }]);
    expect(await salvador.salvar()).toBe(true); // nada a mandar
    expect(recebidos).toHaveLength(1);
  });
});

describe("o que chega por fora", () => {
  it("entra por baixo do que ainda não foi salvo", () => {
    const { salvador } = montar();
    salvador.mudar({ campos: { nome: "Meu nome" } });
    salvador.receber({ ...base, rev: 5, produto: { ...base.produto, nome: "Nome da IA", descricaoVisual: "Cilindro prata" } });
    expect(salvador.ler().anuncio.produto).toMatchObject({ nome: "Meu nome", descricaoVisual: "Cilindro prata" });
  });
  it("resposta atrasada não volta a tela no tempo", () => {
    const { salvador } = montar();
    salvador.receber({ ...base, rev: 9, titulo: "Novo" });
    salvador.receber({ ...base, rev: 4, titulo: "Velho" });
    expect(salvador.ler().anuncio.titulo).toBe("Novo");
  });
  it("avisa quem está ouvindo, e para de avisar quem saiu", () => {
    const { salvador } = montar(), aviso = vi.fn();
    const sair = salvador.assinar(aviso);
    salvador.receber({ ...base, rev: 2 });
    sair();
    salvador.receber({ ...base, rev: 3 });
    expect(aviso).toHaveBeenCalledTimes(1);
  });
});

it("roteiros e escolhidas de imagens diferentes se somam", () => {
  expect(somarMudancas({ roteiros: { 2: { titulo: "A" } }, titulo: "x" }, { roteiros: { 3: { titulo: "B" } }, titulo: "y" })).toEqual({ roteiros: { 2: { titulo: "A" }, 3: { titulo: "B" } }, titulo: "y" });
});
