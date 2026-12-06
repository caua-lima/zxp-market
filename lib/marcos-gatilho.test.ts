import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/marcos-run", () => ({ verificarMarcos: vi.fn() }));
vi.mock("@/lib/empresas", () => ({ cabecalhoDaEmpresaAtual: () => ({}) }));

const { decidirAvaliacaoDeMarcos, faturamentoAvaliado, RECONCILIACAO_MARCOS_MS } = await import("./marcos-gatilho");

const AGORA = 1_800_000_000_000;
const resultado = (pendentes: string[]) => ({ pendentes } as never);

describe("gatilho durável dos marcos (N02)", () => {
  it("anotação pendente do webhook manda avaliar, mesmo com avaliação recente", () => {
    expect(decidirAvaliacaoDeMarcos({ pendente: true, pedidoEm: AGORA - 1000, avaliadoEm: AGORA - 60_000 }, AGORA))
      .toEqual({ avaliar: true, motivo: "gatilho" });
  });
  it("sem anotação, a reconciliação roda quando a última avaliação passou do intervalo", () => {
    expect(decidirAvaliacaoDeMarcos({ avaliadoEm: AGORA - RECONCILIACAO_MARCOS_MS }, AGORA).motivo).toBe("reconciliacao");
    expect(decidirAvaliacaoDeMarcos(null, AGORA).motivo).toBe("reconciliacao");
    expect(decidirAvaliacaoDeMarcos({ avaliadoEm: AGORA - 60_000 }, AGORA)).toEqual({ avaliar: false, motivo: "em_dia" });
  });
  it("avaliação em andamento (concessão viva) não é duplicada; concessão vencida é assumida", () => {
    expect(decidirAvaliacaoDeMarcos({ pendente: true, concessaoAte: AGORA + 1000 }, AGORA).motivo).toBe("em_andamento");
    expect(decidirAvaliacaoDeMarcos({ pendente: true, concessaoAte: AGORA - 1 }, AGORA).motivo).toBe("gatilho");
  });
  it("a anotação só baixa quando o faturamento foi de fato avaliado e publicado", () => {
    expect(faturamentoAvaliado(null)).toBe(false);
    expect(faturamentoAvaliado(resultado(["metricas"]))).toBe(false);
    expect(faturamentoAvaliado(resultado(["degraus"]))).toBe(false);
    expect(faturamentoAvaliado(resultado(["mes:2026-12"]))).toBe(false);
    expect(faturamentoAvaliado(resultado(["dia:2026-12-06"]))).toBe(false);
    // reputação e recordes não seguram a anotação: a reconciliação os cobre
    expect(faturamentoAvaliado(resultado(["reputacao:timeout", "recordes"]))).toBe(true);
    expect(faturamentoAvaliado(resultado([]))).toBe(true);
  });
});
