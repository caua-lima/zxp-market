import { describe, expect, it } from "vitest";
import { estadoDoWorker } from "./estado-worker";

describe("estadoDoWorker (N06)", () => {
  it("tudo completo é ok", () => {
    expect(estadoDoWorker({ full: "ok", inbox: "ok", marcos: "ok", entregas: "ok" })).toBe("ok");
  });
  it("varredura essencial quebrada é falha, mesmo com o resto ok", () => {
    expect(estadoDoWorker({ full: "ok", inbox: "falha", marcos: "ok", entregas: "ok" })).toBe("falha");
    expect(estadoDoWorker({ full: "ok", inbox: "ok", marcos: "ok", entregas: "falha" })).toBe("falha");
  });
  it("Full falhando entra na conta: parcial, não ok", () => {
    expect(estadoDoWorker({ full: "falha", inbox: "ok", marcos: "ok", entregas: "ok" })).toBe("parcial");
  });
  it("marcos adiados por falta de tempo são parcial", () => {
    expect(estadoDoWorker({ full: "ok", inbox: "ok", marcos: "adiada", entregas: "ok" })).toBe("parcial");
  });
  it("nada rodou é falha", () => {
    expect(estadoDoWorker({})).toBe("falha");
    expect(estadoDoWorker({ full: "falha", marcos: "falha" })).toBe("falha");
  });
});
