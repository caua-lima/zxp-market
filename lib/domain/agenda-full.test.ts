import { describe, expect, it } from "vitest";
import { concluidaVisivel, conclusaoDaVigia, datasPorExtenso, inboundValido } from "./agenda-full";

describe("inboundValido e datasPorExtenso", () => {
  it("aceita '#80517703' e recusa lixo", () => {
    expect(inboundValido("#80517703")).toBe("80517703");
    expect(inboundValido(" 80517703 ")).toBe("80517703");
    for (const ruim of ["", "abc", "123", "1/2", "8051770312345678"]) expect(inboundValido(ruim)).toBeNull();
  });
  it("texto curto das datas", () => {
    expect(datasPorExtenso(["2026-10-30"])).toBe("30/10");
    expect(datasPorExtenso(["2026-10-30", "2026-10-31", "2026-11-03"])).toBe("30/10, 31/10 e 03/11");
    expect(datasPorExtenso(["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"])).toBe("01/11, 02/11, 03/11 e 04/11 (+1)");
  });
});

describe("vigia concluída: o envio foi agendado (pedido do dono, 24/12/2026)", () => {
  it("sem dia limite, qualquer coleta marcada conclui", () => {
    expect(conclusaoDaVigia("", "agendado", "2026-12-30")).toBe("2026-12-30");
    expect(conclusaoDaVigia("", "travado", "2027-01-06")).toBe("2027-01-06");
  });

  it("o #85551147: coleta 30/12 com limite 31/12 conclui", () => {
    expect(conclusaoDaVigia("2026-12-31", "agendado", "2026-12-30")).toBe("2026-12-30");
    expect(conclusaoDaVigia("2026-12-30", "agendado", "2026-12-30")).toBe("2026-12-30");
  });

  it("agendou DEPOIS do limite (só pra garantir): segue vigiando uma data até o limite", () => {
    expect(conclusaoDaVigia("2026-12-28", "agendado", "2027-01-06")).toBeNull();
  });

  it("sem coleta marcada, cancelado ou vencido: não conclui", () => {
    expect(conclusaoDaVigia("", "rascunho", null)).toBeNull();
    expect(conclusaoDaVigia("", "cancelado", "2026-12-30")).toBeNull();
    expect(conclusaoDaVigia("", "vencido", "2026-12-30")).toBeNull();
    expect(conclusaoDaVigia("", "agendado", null)).toBeNull();
  });

  it("recebendo ou finalizado também conta como agendado (a coleta aconteceu)", () => {
    expect(conclusaoDaVigia("", "recebendo", "2026-12-21")).toBe("2026-12-21");
    expect(conclusaoDaVigia("", "finalizado", "2026-12-21")).toBe("2026-12-21");
  });

  it("a linha 'Concluída' fica 7 dias", () => {
    const em = Date.parse("2026-12-24T15:00:00-03:00");
    expect(concluidaVisivel(em, em + 6 * 86_400_000)).toBe(true);
    expect(concluidaVisivel(em, em + 7 * 86_400_000)).toBe(false);
    expect(concluidaVisivel(undefined, em)).toBe(false);
  });
});
