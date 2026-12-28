import type { Firestore } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ml/ads", () => ({}));
vi.mock("@/lib/ml/getToken", () => ({}));
vi.mock("@/lib/ml/orders", () => ({}));
vi.mock("@/lib/ml/vendas-por-anuncio", () => ({}));
const { guardarAntigas, historicoDoRobo } = await import("./historico");
const { somarDias } = await import("@/lib/domain/periodos");

/** Uma loja inventada: 40 dias de Ads, e a campanha teve o ROAS subido no dia 20. */
const HOJE = "2030-10-11", COMECO = somarDias(HOJE, -40), em = (dia: string, hora = "20:00") => Date.parse(`${dia}T${hora}:00-03:00`), SUBIU = somarDias(COMECO, 20), agora = em(HOJE, "09:00");
let banco: ReturnType<typeof bancoDeMemoria>, db: Firestore;

beforeEach(async () => {
  banco = bancoDeMemoria({}); db = banco.db as unknown as Firestore;
  const meses: Record<string, Record<string, string>> = {};
  for (let i = 0; i < 40; i++) {
    const dia = somarDias(COMECO, i), gasto = i > 20 ? 5 : 20;
    (meses[dia.slice(0, 7)] ??= {})[dia] = JSON.stringify({ em: agora, c: { c1: [gasto, 40, 900, 100, 5, 100, 5] }, a: { MLB1: ["c1", gasto, 100] }, v: { MLB1: [100, 15, 5, "p1", 14] }, f: {} });
  }
  for (const [mes, dias] of Object.entries(meses)) await db.collection("ads_diario").doc(mes).set({ dias, nomes: { c1: "Chá - Full" } });
  await db.collection("ads_campanhas_foto").doc("atual").set({ em: em(SUBIU), campanhas: { c1: { nome: "Chá - Full", orcamento: 30, roas: 14, status: "active", estrategia: "", atualizadaEm: 0 } } });
});

describe("o histórico pronto do robô", () => {
  it("monta uma vez e depois é só ler: abrir o robô custa dois documentos", async () => {
    const h = await historicoDoRobo(db, { hoje: HOJE, agora });
    expect(h.h).toMatchObject({ de: COMECO, ate: somarDias(HOJE, -1), mudancas: [] });
    const antes = banco.leituras();
    expect(await historicoDoRobo(db, { hoje: HOJE, agora })).toEqual(h);
    expect(banco.leituras() - antes).toBe(2);
  });
  it("dia sem a tarifa ainda falta completar, mas já serve para o resto", async () => {
    const antes = (await historicoDoRobo(db, { hoje: HOJE, agora })).faltam, mes = db.collection("ads_diario").doc(HOJE.slice(0, 7)), { dias } = (await mes.get()).data() as { dias: Record<string, string> }, ontem = somarDias(HOJE, -1);
    await mes.set({ dias: { ...dias, [ontem]: JSON.stringify({ ...JSON.parse(dias[ontem]), v: { MLB1: [100, 15, 5, "p1"] } }) }, nomes: {} });
    const r = await historicoDoRobo(db, { hoje: HOJE, agora, refazer: true });
    expect([r.faltam, r.h!.ate]).toEqual([antes + 1, ontem]);
  });
  it("campanha mudou depois do resumo: refaz na hora", async () => {
    await historicoDoRobo(db, { hoje: HOJE, agora });
    await db.collection("ads_alteracoes").doc("x").set({ id: "x", campaignId: "c1", campaignName: "Chá - Full", productId: "p1", productName: "Chá", tipo: "roas_alvo", valorAnterior: "12x", valorNovo: "14x", nota: "", createdBy: "automatico", createdAt: em(SUBIU) });
    expect((await historicoDoRobo(db, { hoje: HOJE, agora })).h!.mudancas).toHaveLength(0);
    const foto = db.collection("ads_campanhas_foto").doc("atual");
    await foto.set({ ...(await foto.get()).data(), em: agora + 1000 });
    const { h } = await historicoDoRobo(db, { hoje: HOJE, agora: agora + 2000 });
    expect(h!.mudancas.map((m) => [m.de, m.para, m.veredito])).toEqual([[12, 14, "certo"]]);
  });
  it("traz as de antes do Dash, e colar de novo não repete", async () => {
    const [a, m, d] = SUBIU.split("-"), linha = `${d}/${m}/${a} 20:00 · Chá - Full · ROAS · 12 → 14`;
    for (let i = 0; i < 2; i++) expect(await guardarAntigas(db, linha)).toEqual({ naoEntendi: [], guardadas: 1 });
    const r = await historicoDoRobo(db, { hoje: HOJE, agora, refazer: true });
    expect(r.antigas).toBe(1);
    expect(r.h!.mudancas).toHaveLength(1);
    expect(r.h!.campanhas.c1.fases.map((f) => f.roas)).toEqual([12, 14]);
  });
  it("uma linha que não dá para entender e nada é guardado", async () => {
    expect(await guardarAntigas(db, "21/09/2030 20:00 · Chá - Full · ROAS · 12 → 14\n22/09/2030 20:00 · Outra · ROAS · 12 → 14")).toEqual({ naoEntendi: ["22/09/2030 20:00 · Outra · ROAS · 12 → 14"], guardadas: 0 });
    expect((await historicoDoRobo(db, { hoje: HOJE, agora })).antigas).toBe(0);
  });
});
