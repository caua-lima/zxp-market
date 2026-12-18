import { describe, expect, it } from "vitest";
import { estadoDoMini, metaDoMini, tamanhoDoMini, VENCIDO_MS } from "./ao-vivo-mini";

// 18/12/2026 14:00 em Brasília.
const AGORA = Date.parse("2026-12-18T17:00:00.000Z");
const base = { dia: "2026-12-18", fonte: "ml" as const, atualizadoEm: AGORA - 20_000, agora: AGORA, conexao: "ok" as const };

describe("tamanho da janela destacada", () => {
  it("compacto, padrão e amplo pelo tamanho real", () => {
    expect(tamanhoDoMini(288, 158)).toBe("compacto");
    expect(tamanhoDoMini(340, 230)).toBe("padrao");
    expect(tamanhoDoMini(404, 284)).toBe("amplo");
    expect(tamanhoDoMini(600, 180)).toBe("compacto"); // baixa demais pros contadores
    expect(tamanhoDoMini(300, 400)).toBe("compacto"); // estreita demais
  });
});

describe("estado escrito no selo", () => {
  it("ao vivo, com dado recente do ML", () => {
    expect(estadoDoMini(base)).toMatchObject({ rotulo: "Ao vivo", mostrarValores: true, detalhe: null });
  });
  it("fonte do banco: 'Último sync' com horário", () => {
    expect(estadoDoMini({ ...base, fonte: "banco" })).toMatchObject({ rotulo: "Último sync", detalhe: "às 13:59" });
  });
  it("sem rede: diz, e mantém o último número do dia", () => {
    expect(estadoDoMini({ ...base, conexao: "sem-rede" })).toMatchObject({ rotulo: "Sem rede", mostrarValores: true });
  });
  it("ML sem confirmação há mais de 180 s: 'Desatualizado' com horário", () => {
    expect(estadoDoMini({ ...base, atualizadoEm: AGORA - VENCIDO_MS - 1 })).toMatchObject({ rotulo: "Desatualizado", detalhe: "às 13:56" });
    expect(estadoDoMini({ ...base, atualizadoEm: AGORA - VENCIDO_MS + 1000 }).rotulo).toBe("Ao vivo");
  });
  it("meia-noite em Brasília: ontem não aparece como hoje", () => {
    const meiaNoite = Date.parse("2026-12-19T03:00:30.000Z");
    expect(estadoDoMini({ ...base, agora: meiaNoite, atualizadoEm: meiaNoite - 60_000 })).toMatchObject({ rotulo: "Novo dia", mostrarValores: false });
  });
});

describe("linha da meta", () => {
  const m = { alvo: 1000, pct: 45.4, batida: false, mesBatido: false, metaIndex: 1 };
  it("sem meta: sem linha", () => {
    expect(metaDoMini(null, 100)).toBeNull();
    expect(metaDoMini(undefined, 100)).toBeNull();
  });
  it("progresso normal", () => {
    expect(metaDoMini(m, 454)).toMatchObject({ tipo: "progresso", texto: "45%", preenchimento: 45.4 });
  });
  it("203%: o texto diz 203%, a barra para em 100%", () => {
    const r = metaDoMini({ ...m, pct: 203, batida: true }, 2030);
    expect(r).toMatchObject({ tipo: "progresso", texto: "203%", preenchimento: 100, batida: true });
    expect(r && r.acessivel).toContain("203%");
  });
  it("mês já batido: a conquista, sem dividir por zero", () => {
    expect(metaDoMini({ ...m, alvo: 0, pct: Infinity, mesBatido: true, metaIndex: 2 }, 500)).toEqual({ tipo: "conquista", texto: "Meta 2 do mês batida ✓", acessivel: "Meta 2 do mês batida ✓" });
  });
});
