import { describe, expect, it } from "vitest";
import { origemDoApp } from "./origem-do-app";

const doDeploy = new Request("https://zxp-market-abc123-time.vercel.app/api/ml/resumo-manha");
const producao = { VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "app.exemplo.com" };

describe("origemDoApp", () => {
  it("em produção usa o endereço público, não o do deploy (que pede login)", () => {
    expect(origemDoApp(doDeploy, producao)).toBe("https://app.exemplo.com");
    expect(origemDoApp(doDeploy, { ...producao, APP_URL: "https://loja.exemplo.com/" })).toBe("https://loja.exemplo.com");
  });
  it("APP_URL malformada não é usada", () => {
    expect(origemDoApp(doDeploy, { ...producao, APP_URL: "loja" })).toBe("https://app.exemplo.com");
  });
  it("fora da produção, ou sem saber o endereço, vale o da requisição", () => {
    expect(origemDoApp(new Request("http://localhost:3000/api/x"), {})).toBe("http://localhost:3000");
    expect(origemDoApp(doDeploy, { VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL: "app.exemplo.com" })).toBe("https://zxp-market-abc123-time.vercel.app");
    expect(origemDoApp(doDeploy, { VERCEL_ENV: "production" })).toBe("https://zxp-market-abc123-time.vercel.app");
  });
});
