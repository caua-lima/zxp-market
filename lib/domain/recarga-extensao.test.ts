import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arquivosDoManifesto, decidirRecarga, lerManifesto } from "../../extensao-vigia-full/recarga.js";

const PASTA = "extensao-vigia-full/";
const textoDoManifesto = readFileSync(`${PASTA}manifest.json`, "utf8");

describe("a extensão se recarrega quando a pasta muda", () => {
  it("mesma versão: nada", () => {
    expect(decidirRecarga({ emUso: "2.9.8", noDisco: "2.9.8" })).toBe("nada");
  });

  it("versão nova: espera uma volta e recarrega na seguinte", () => {
    expect(decidirRecarga({ emUso: "2.9.8", noDisco: "2.10.0" })).toBe("esperar");
    expect(decidirRecarga({ emUso: "2.9.8", noDisco: "2.10.0", vistaAntes: "2.10.0" })).toBe("recarregar");
  });

  it("mudou de novo no meio: volta a esperar pela última", () => {
    expect(decidirRecarga({ emUso: "2.9.8", noDisco: "2.10.1", vistaAntes: "2.10.0" })).toBe("esperar");
  });

  it("versão voltou atrás no git também vale (só precisa ser diferente)", () => {
    expect(decidirRecarga({ emUso: "2.10.0", noDisco: "2.9.8", vistaAntes: "2.9.8" })).toBe("recarregar");
  });

  it("alarme do Full tocando ou janelinha aberta: não recarrega agora", () => {
    expect(decidirRecarga({ emUso: "2.9.8", noDisco: "2.10.0", vistaAntes: "2.10.0", ocupada: true })).toBe("esperar");
  });

  it("versão já tentada: não fica recarregando sem parar", () => {
    expect(decidirRecarga({ emUso: "2.9.8", noDisco: "2.10.0", vistaAntes: "2.10.0", tentada: "2.10.0" })).toBe("nada");
  });

  it("disco ilegível: nada", () => {
    expect(decidirRecarga({ emUso: "2.9.8", noDisco: null })).toBe("nada");
    expect(lerManifesto('{"version": "2.10.0", "backgr')).toBeNull();
    expect(lerManifesto('{"version": "2.10.0"}')).toBeNull();
    expect(lerManifesto("")).toBeNull();
  });
});

describe("arquivos conferidos antes de recarregar", () => {
  it("os do manifest de verdade, e todos existem na pasta", () => {
    const m = lerManifesto(textoDoManifesto)!;
    const arquivos = arquivosDoManifesto(m);
    expect(arquivos).toEqual(expect.arrayContaining(["background.js", "popup.html", "promocoes.js", "margem-anuncio.js", "margem-promocao.js"]));
    expect(arquivos.filter((a: string) => !existsSync(PASTA + a))).toEqual([]);
  });
});
