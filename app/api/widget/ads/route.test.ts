import { beforeEach, describe, expect, it, vi } from "vitest";

/** A porta das sugestões para a extensão: código de Master, e a mesma decisão do robô. */
const dono = vi.hoisted(() => ({ atual: null as null | { email: string; tenantId: string | null; papel: string } }));
const lerAds = vi.fn();
vi.mock("@/lib/widget-acesso", () => ({ acessoDoWidget: async () => dono.atual }));
vi.mock("@/lib/robo/ads", () => ({ lerAdsDoRobo: (...a: unknown[]) => lerAds(...a) }));
vi.mock("@/lib/robo/saber", () => ({ lerTudoQueSabe: async () => ({ saber: [], duvidas: [], professor: null, treino: true }) }));
vi.mock("@/lib/robo/historico", () => ({ historicoDoRobo: async () => { throw new Error("sem banco"); } }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => ({}) }));
vi.mock("@/lib/firebase/contexto-tenant", () => ({ comTenant: (_t: string, f: () => unknown) => f() }));
const { REGRAS_ADS } = await import("@/lib/domain/robo/regras-ads");
const { GET } = await import("./route");
const pedir = (q = "") => GET(new Request(`https://dash.test/api/widget/ads?t=x${q}`));

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "segredo-de-teste"); lerAds.mockReset();
  dono.atual = { email: "a@x.test", tenantId: "t1", papel: "owner" };
  lerAds.mockResolvedValue({ ok: true, ads: { hoje: "2026-03-20", de: "2026-03-16", ate: "2026-03-20", hora: 14, lidoEm: 123, faltaOntem: false, regras: REGRAS_ADS, estoques: [], campanhas: [] } });
});

describe("sugestões do Ads para a extensão", () => {
  it("código torto é 401, e quem não é Master é 403, sem ler nada", async () => {
    dono.atual = null;
    expect((await pedir()).status).toBe(401);
    for (const papel of ["partner", "member"]) { dono.atual = { email: "b@x.test", tenantId: null, papel }; expect((await pedir()).status).toBe(403); }
    expect(lerAds).not.toHaveBeenCalled();
  });

  it("lê por dentro com o segredo do servidor e a empresa do código, e não devolve o segredo", async () => {
    const r = await pedir("&forcar=1"), texto = await r.text(), [interno, empresa, opcoes] = lerAds.mock.calls[0] as [Request, string, { forcar: boolean }];
    expect(r.status).toBe(200);
    expect([interno.headers.get("authorization"), interno.headers.get("x-zxp-tenant"), empresa, opcoes.forcar]).toEqual(["Bearer segredo-de-teste", "t1", "t1", true]);
    expect(JSON.parse(texto)).toEqual({ em: 123, dias: REGRAS_ADS.dias, resumo: "Nenhuma para mexer agora.", treino: true, campanhas: {} });
    expect(texto).not.toContain("segredo");
  });

  it("sem leitura do ML vira erro, e não lista vazia", async () => {
    lerAds.mockResolvedValue({ ok: false, texto: "x" });
    expect((await pedir()).status).toBe(502);
  });
});
