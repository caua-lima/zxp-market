import { describe, expect, it } from "vitest";
import { estadoDoMini, metaDoMini, partesDoRitmo, partesDoValor, tamanhoDoMini, VENCIDO_MS } from "./ao-vivo-mini";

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
  it("progresso normal, com a legenda do alvo em reais inteiros", () => {
    expect(metaDoMini(m, 454)).toMatchObject({ tipo: "progresso", texto: "45%", preenchimento: 45.4, rotulo: "Meta de hoje · R$ 1.000" });
    expect(metaDoMini({ ...m, alvo: 4987.35 }, 454)).toMatchObject({ rotulo: "Meta de hoje · R$ 4.987" });
  });
  it("203%: o texto diz 203%, a barra para em 100%", () => {
    const r = metaDoMini({ ...m, pct: 203, batida: true }, 2030);
    expect(r).toMatchObject({ tipo: "progresso", texto: "203%", preenchimento: 100, batida: true });
    expect(r && r.acessivel).toContain("203%");
  });
  it("em degraus: a legenda diz qual meta vale agora e o leitor de tela ouve a que já foi batida", () => {
    const degraus = [{ num: 1 }, { num: 2 }, { num: 3 }];
    const r = metaDoMini({ ...m, alvo: 2500, pct: 68, metaIndex: 2, degraus, batidos: 1 }, 1700);
    expect(r).toMatchObject({ tipo: "progresso", rotulo: "Meta 2 de hoje · R$ 2.500", texto: "68%" });
    expect(r && r.acessivel).toContain("Meta 1 de hoje já batida");
    const r3 = metaDoMini({ ...m, alvo: 3333, pct: 50, metaIndex: 3, degraus, batidos: 2 }, 1700);
    expect(r3 && r3.acessivel).toContain("Metas 1 e 2 de hoje já batidas");
  });

  it("uma meta só no mês: a legenda continua 'Meta de hoje'", () => {
    expect(metaDoMini({ ...m, degraus: [{ num: 1 }], batidos: 0 }, 454)).toMatchObject({ rotulo: "Meta de hoje · R$ 1.000" });
  });

  it("mês já batido: a conquista, sem dividir por zero", () => {
    expect(metaDoMini({ ...m, alvo: 0, pct: Infinity, mesBatido: true, metaIndex: 2 }, 500)).toEqual({ tipo: "conquista", texto: "Meta 2 do mês batida ✓", acessivel: "Meta 2 do mês batida ✓" });
  });
});

describe("partes do texto", () => {
  it("valor: R$ pequeno, número grande", () => {
    expect(partesDoValor("R$ 3.842,50")).toEqual({ moeda: "R$", numero: "3.842,50" });
    expect(partesDoValor("R$ •••")).toEqual({ moeda: "R$", numero: "•••" });
  });
  it("ritmo: o destaque e o resto, em todos os formatos de ritmoVsOntem", () => {
    expect(partesDoRitmo("↑ 18% vs ontem até 15:42")).toEqual({ destaque: "↑ 18%", resto: "vs ontem até 15:42" });
    expect(partesDoRitmo("↓ 5% vs ontem até 09:10")).toEqual({ destaque: "↓ 5%", resto: "vs ontem até 09:10" });
    expect(partesDoRitmo("novo vs ontem até 08:00")).toEqual({ destaque: "novo", resto: "vs ontem até 08:00" });
    expect(partesDoRitmo("= igual a ontem até 10:00")).toEqual({ destaque: "= igual", resto: "a ontem até 10:00" });
  });
});
