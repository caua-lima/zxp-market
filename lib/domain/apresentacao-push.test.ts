import { describe, expect, it } from "vitest";
import { decidirExibicao, identidadeDaApresentacao, registrarExibido } from "./apresentacao-push";

/** Como em deep-link.test: roda a versão reconstruída do TEXTO, que é o que vai pro Service Worker. */
const daTexto = <T extends (...a: never[]) => unknown>(fn: T): T => new Function(`return (${fn.toString()})`)() as T;
const decidir = daTexto(decidirExibicao);
const registrar = daTexto(registrarExibido);
const identidade = daTexto(identidadeDaApresentacao);

const T = 1_800_000_000_000;

describe("apresentação do push no aparelho (N08)", () => {
  it("primeira vez: exibe", () => {
    expect(decidir({ eventId: "sale_paid:1", expiraEm: String(T + 60_000) }, T, {})).toBe("exibir");
  });

  it("mesma identidade e revisão já exibida: repetida — mesmo depois de a pessoa ter dispensado", () => {
    const exibidos = registrar({}, identidade({ eventId: "sale_paid:1" }), T);
    expect(decidir({ eventId: "sale_paid:1" }, T + 5_000, exibidos)).toBe("repetida");
  });

  it("resumo atualizado é revisão nova, não duplicata", () => {
    const exibidos = registrar({}, identidade({ eventId: "resumo:j1:fechamento", revisao: "5" }), T);
    expect(decidir({ eventId: "resumo:j1:fechamento", revisao: "7" }, T, exibidos)).toBe("exibir");
    expect(decidir({ eventId: "resumo:j1:fechamento", revisao: "5" }, T, exibidos)).toBe("repetida");
  });

  it("prazo absoluto vencido: vencida (com tolerância de relógio)", () => {
    expect(decidir({ eventId: "x", expiraEm: String(T) }, T + 60_000, {})).toBe("exibir");
    expect(decidir({ eventId: "x", expiraEm: String(T) }, T + 3 * 60_000, {})).toBe("vencida");
  });

  it("sem identidade (teste, formato antigo): exibe sempre", () => {
    expect(decidir({}, T, { "#1": T })).toBe("exibir");
    expect(identidade({})).toBe("");
  });

  it("o registro é podado por idade e por tamanho", () => {
    let ex: Record<string, number> = {};
    for (let i = 0; i < 300; i++) ex = registrar(ex, `e${i}#1`, T + i);
    expect(Object.keys(ex)).toHaveLength(200);
    expect(ex["e299#1"]).toBe(T + 299);
    const depois = registrar(ex, "novo#1", T + 4 * 24 * 3600 * 1000);
    expect(Object.keys(depois)).toEqual(["novo#1"]);
  });
});
