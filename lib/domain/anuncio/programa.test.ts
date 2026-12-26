import { describe, expect, it } from "vitest";
import { ID, PORTA, USO_DO_PLANO as USO_NO_PROGRAMA, VERSAO } from "@/programa-chatgpt/config.mjs";
import { emEventos } from "@/programa-chatgpt/openai-de-mentira.mjs";
import { lerPedido } from "@/programa-chatgpt/servidor.mjs";
import { ESQUEMA_DA_LEITURA, ESQUEMA_DO_ANUNCIO } from "./ia";
import { ESQUEMA_DA_PESQUISA } from "./pesquisa-web";
import { corpoDoPedido, lerRespostaDoPlano, lerSituacao, PROGRAMA, USO_DO_PLANO } from "./programa";

it("o Dash e o programa concordam em nome, porta, versão e endereço do uso", () => {
  expect(PROGRAMA).toEqual({ id: ID, endereco: `http://127.0.0.1:${PORTA}`, versao: VERSAO });
  expect(USO_DO_PLANO).toBe(USO_NO_PROGRAMA);
});

it("o programa entende todos os pedidos que o Dash faz", () => {
  for (const [nome, esquema] of [["leitura", ESQUEMA_DA_LEITURA], ["anuncio", ESQUEMA_DO_ANUNCIO], ["pesquisa", ESQUEMA_DA_PESQUISA]] as const) {
    const corpo = corpoDoPedido({ nome, pedido: "x", esquema, esforco: "medium", fotos: ["data:image/jpeg;base64,AAAA"], pesquisar: nome === "pesquisa" });
    expect(lerPedido(JSON.parse(JSON.stringify(corpo)))).toMatchObject({ nome, esquema, modelo: "gpt-6.2-sol", pesquisar: nome === "pesquisa" });
  }
});

describe("lerSituacao", () => {
  it.each([
    [{ programa: ID, versao: 1, login: "ligado" }, "ligado"], [{ programa: ID, versao: 2, login: "ligado" }, "ligado"], [{ programa: ID, versao: 1, login: "sem_plano" }, "sem_plano"], [{ programa: ID, versao: 1 }, "sem_login"],
    [{ programa: ID, versao: 0, login: "ligado" }, "velho"], [{ programa: ID }, "velho"], [{ programa: "outro", versao: 1, login: "ligado" }, "fechado"], [null, "fechado"], ["oi", "fechado"],
  ])("%j → %s", (bruto, esperado) => expect(lerSituacao(bruto)).toBe(esperado));
});

describe("lerRespostaDoPlano", () => {
  const resposta = (json: unknown, paginas: string[] = []) => ({ ok: true, resposta: (emEventos(json, { paginas }).at(-1) as { response: unknown }).response });
  it("tira o JSON e as páginas que o ChatGPT abriu", () => {
    expect(lerRespostaDoPlano(resposta({ dados: [] }, ["https://loja.com.br/a"]))).toEqual({ json: { dados: [] }, buscas: 1, paginas: ["https://loja.com.br/a"] });
  });
  it("o motivo do programa passa inteiro", () => {
    expect(lerRespostaDoPlano({ ok: false, erro: { codigo: "limite_do_plano", texto: "Chegou no limite." } })).toEqual({ codigo: "limite_do_plano", falha: "Chegou no limite." });
  });
  it("cortada, recusada ou sem sentido não vira anúncio", () => {
    expect(lerRespostaDoPlano({ ok: true, resposta: { status: "incomplete", output: [] } })).toMatchObject({ codigo: "indisponivel" });
    expect(lerRespostaDoPlano({ ok: true, resposta: { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] } })).toMatchObject({ codigo: "bloqueada" });
    for (const b of [null, {}, "x", { ok: true }]) expect(lerRespostaDoPlano(b)).toHaveProperty("falha");
  });
});
