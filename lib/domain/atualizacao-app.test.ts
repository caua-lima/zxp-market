import { describe, expect, it } from "vitest";
import { decidirAtualizacao } from "./atualizacao-app";

const base = { versaoCarregada: "abc", versaoPublicada: "def", editando: false, visivel: true, adiadaPelaPessoa: false };

describe("quando aplicar a versão nova", () => {
  it("mesma versão, ou servidor sem resposta: nada", () => {
    expect(decidirAtualizacao({ ...base, versaoPublicada: "abc" })).toBe("nada");
    expect(decidirAtualizacao({ ...base, versaoPublicada: null })).toBe("nada");
    expect(decidirAtualizacao({ ...base, versaoPublicada: "desconhecida" })).toBe("nada");
  });
  it("fora da tela e sem edição: recarrega sozinho", () => {
    expect(decidirAtualizacao({ ...base, visivel: false })).toBe("recarregar");
  });
  it("na tela: oferece, nunca recarrega debaixo do dedo", () => {
    expect(decidirAtualizacao(base)).toBe("oferecer");
  });
  it("editando: NUNCA recarrega, nem fora da tela — oferece pra depois de salvar", () => {
    expect(decidirAtualizacao({ ...base, editando: true })).toBe("oferecer_depois_de_salvar");
    expect(decidirAtualizacao({ ...base, editando: true, visivel: false })).toBe("oferecer_depois_de_salvar");
  });
  it("'Depois' cala o aviso, mas a atualização ainda entra quando o app sair da tela", () => {
    expect(decidirAtualizacao({ ...base, adiadaPelaPessoa: true })).toBe("nada");
    expect(decidirAtualizacao({ ...base, adiadaPelaPessoa: true, visivel: false })).toBe("recarregar");
    expect(decidirAtualizacao({ ...base, adiadaPelaPessoa: true, editando: true, visivel: false })).toBe("nada");
  });
  it("aba escondida com a janela destacada aberta: oferece, não recarrega (fecharia a janela)", () => {
    expect(decidirAtualizacao({ ...base, visivel: false, emUsoForaDaAba: true })).toBe("oferecer");
    expect(decidirAtualizacao({ ...base, visivel: false, emUsoForaDaAba: true, editando: true })).toBe("oferecer_depois_de_salvar");
    // Fechou a janela: volta ao comportamento normal.
    expect(decidirAtualizacao({ ...base, visivel: false, emUsoForaDaAba: false })).toBe("recarregar");
  });
  it("build local nunca dispara", () => {
    expect(decidirAtualizacao({ ...base, versaoCarregada: "local-123", visivel: false })).toBe("nada");
  });
});
