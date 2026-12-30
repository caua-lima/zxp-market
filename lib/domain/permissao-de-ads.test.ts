import { describe, expect, it } from "vitest";
import { escoposDoToken, permissaoDeAds } from "./token-ml";

describe("permissão de Publicidade que veio no acesso", () => {
  it.each([
    ["offline_access read write", "nao_sei"], [null, "nao_sei"],
    ["read write urn:ml:mktp:orders-shipments:/read-write", "sem"],
    ["read urn:ml:mktp:ads:/read-only", "leitura"],
    ["read urn:ml:mktp:ads:/read-write", "escrita"],
  ] as const)("%s", (escopos, esperado) => expect(permissaoDeAds(escopos)).toBe(esperado));

  it("resposta sem scope não apaga o que já se sabia", () => {
    expect(escoposDoToken({})).toEqual({});
    expect(escoposDoToken({ scope: " read write " })).toEqual({ escopos: "read write" });
  });
});
