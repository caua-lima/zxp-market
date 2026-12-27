import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { podeCapacidade, type Capacidade } from "@/lib/domain/capacidades";
import type { Papel } from "@/lib/domain/types";

/** As rotas do robô com o portão de verdade: só Master, e pergunta torta não chega no Mercado Livre. */
const quem = { papel: "owner" as Papel };
vi.mock("@/lib/api-auth", () => ({
  requireAccess: async (_req: Request, o: { capacidade: Capacidade }) =>
    podeCapacidade(quem.papel, undefined, o.capacidade) ? { email: "a@x.com", papel: quem.papel, tenantId: "t" } : NextResponse.json({ error: "forbidden" }, { status: 403 }),
}));
const lerPromocoes = vi.fn(), lerMargem = vi.fn(), lerAds = vi.fn();
vi.mock("@/lib/robo/promocoes", () => ({ lerPromocoesDoRobo: (...a: unknown[]) => lerPromocoes(...a) }));
vi.mock("@/lib/robo/margem", () => ({ lerMargemDoRobo: (...a: unknown[]) => lerMargem(...a) }));
vi.mock("@/lib/robo/ads", () => ({ lerAdsDoRobo: (...a: unknown[]) => lerAds(...a) }));
const promocoes = (await import("./promocoes/route")).GET, margem = (await import("./margem/route")).GET, ads = (await import("./ads/route")).GET;
const pedir = (f: (r: Request) => Promise<Response>, q = "") => f(new Request(`http://x/api/robo${q}`));

beforeEach(() => {
  quem.papel = "owner"; vi.clearAllMocks();
  lerPromocoes.mockResolvedValue({ ok: true, anuncios: [] }); lerMargem.mockResolvedValue({ ok: true, margem: {} }); lerAds.mockResolvedValue({ ok: true, ads: {} });
});

describe("rotas do robô", () => {
  it("só Master", async () => {
    for (const papel of ["equipe", "member"] as Papel[]) {
      quem.papel = papel;
      for (const f of [promocoes, margem, ads]) expect((await pedir(f, "?dia=2026-03-20")).status).toBe(403);
    }
    expect(lerPromocoes).not.toHaveBeenCalled();
  });
  it("promoções: preço sem produto e preço inválido não leem nada", async () => {
    expect((await pedir(promocoes, "?preco=19.9")).status).toBe(400);
    expect((await pedir(promocoes, "?q=caneca&preco=abc")).status).toBe(400);
    expect(lerPromocoes).not.toHaveBeenCalled();
    expect((await pedir(promocoes, "?q=caneca&preco=19.9&canal=full")).status).toBe(200);
    expect(lerPromocoes).toHaveBeenCalledWith("t", { q: "caneca", canal: "full", preco: 19.9, forcar: false });
  });
  it("margem: só dia de verdade", async () => {
    for (const d of ["", "?dia=ontem", "?dia=2026-13-40"]) expect((await pedir(margem, d)).status).toBe(400);
    expect((await pedir(margem, "?dia=2026-03-20")).status).toBe(200);
  });
  it("falha de leitura vira uma frase", async () => {
    lerMargem.mockResolvedValue({ ok: false, texto: "Tente de novo." });
    const r = await pedir(margem, "?dia=2026-03-20");
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ details: "Tente de novo." });
  });
});
