import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { detectarAlteracoes, type FotoCampanha } from "@/lib/domain/ads-aprendizado";
import { podeCapacidade, type Capacidade } from "@/lib/domain/capacidades";
import type { AdsAlteracao, Papel } from "@/lib/domain/types";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** Do toque no botão até o Mercado Livre e o histórico, com um ML de mentira. */
vi.mock("server-only", () => ({}));
const TIME = {
  "dono@x.test": { email: "dono@x.test", role: "owner", displayName: "Cauã Exemplo" },
  "lu@x.test": { email: "lu@x.test", role: "owner", displayName: "Luiza Exemplo" },
  "bia@x.test": { email: "bia@x.test", role: "partner", displayName: "Bia" },
};
let banco = bancoDeMemoria({});
const quem = { email: "dono@x.test" as keyof typeof TIME };
vi.mock("@/lib/api-auth", () => ({ requireAccess: async (_r: Request, o: { capacidade: Capacidade }) => podeCapacidade(TIME[quem.email].role as Papel, undefined, o.capacidade) ? { email: quem.email, papel: "owner", tenantId: "t" } : NextResponse.json({ error: "forbidden" }, { status: 403 }) }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => banco.db }));
vi.mock("@/lib/empresas", () => ({ caminhoDoTime: () => "controleAcesso" }));
vi.mock("@/app/api/ml/token", () => ({ getMlAccessToken: async () => "token", getMlTokenData: async () => ({ escopos }) }));
const publicar = vi.fn(async (..._a: unknown[]) => ({ created: true }));
vi.mock("@/lib/notification-dispatch", () => ({ criarEventoEPublicar: (...a: unknown[]) => publicar(...a), especDoPush: (...a: unknown[]) => a }));

type C = { id: string; name: string; roas_target: number; budget: number; status: string; strategy: string; last_updated: string };
let escopos: string | null = null;
let ml: C[] = [], responder: (id: string, corpo: Record<string, number>) => Response | null = () => null;
const puts: { url: string; corpo: Record<string, number> }[] = [];
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
vi.mock("@/lib/ml/fetch-ml", () => ({ fetchML: async (url: string, init: RequestInit = {}) => {
  if (init.method === "PUT") {
    const corpo = JSON.parse(String(init.body)), id = url.split("/").at(-1)!;
    puts.push({ url: url.replace("https://api.mercadolibre.com", ""), corpo });
    const r = responder(id, corpo);
    if (r) return r;
    Object.assign(ml.find((c) => c.id === id)!, corpo, { last_updated: "2026-03-20T14:00:05-03:00" });
    return json({});
  }
  if (url.includes("/advertisers?")) return json({ advertisers: [{ advertiser_id: 7, site_id: "MLB" }] });
  return json({ results: ml, paging: { total: ml.length } });
} }));

const { POST } = await import("./route");
const mandar = async (corpo: object) => { const r = await POST(new Request("http://x/", { method: "POST", body: JSON.stringify(corpo) })); return { status: r.status, j: await r.json() }; };
const roas = (id: string, de: number, para: number) => ({ id, nome: "x", campo: "roas", de, para }), verba = (id: string, de: number, para: number) => ({ id, nome: "x", campo: "verba", de, para });
const historico = async () => (await banco.db.collection("ads_alteracoes").get()).docs.map((d) => d.data() as unknown as AdsAlteracao);

beforeEach(() => {
  const c = (id: string, name: string): C => ({ id, name, roas_target: 16.9, budget: 30, status: "active", strategy: "PROFITABILITY", last_updated: "2026-03-10T10:00:00-03:00" });
  ml = [c("11", "Campanha Caneca"), c("12", "Campanha Tigela")];
  responder = () => null; puts.length = 0; publicar.mockClear(); quem.email = "dono@x.test";
  const foto = { nome: "Campanha Caneca", atualizadaEm: Date.parse("2026-03-10T10:00:00-03:00"), orcamento: 30, roas: 16.9, status: "active", estrategia: "PROFITABILITY" };
  banco = bancoDeMemoria({ controleAcesso: TIME, ads_campanhas_foto: { atual: { em: 1, campanhas: { "11": foto } } }, ads_alteracoes: { v: { id: "v", campaignId: "11", productId: "p1", productName: "Caneca", createdAt: 1 } } });
  vi.useFakeTimers({ now: Date.parse("2026-03-20T14:00:00-03:00"), toFake: ["Date"] });
});

describe("mudar o Ads pelo Dash", () => {
  it("muda só o campo pedido, confere e guarda com o nome de quem mudou", async () => {
    const r = await mandar({ mudancas: [roas("11", 16.9, 17.9)], motivo: "robo" });
    expect(r.j).toMatchObject({ resultados: [{ id: "11", nome: "Campanha Caneca", situacao: "feito", texto: "Mudou no Mercado Livre: agora está em 17,9." }] });
    expect(puts).toEqual([{ url: "/marketplace/advertising/MLB/product_ads/campaigns/11", corpo: { roas_target: 17.9 } }]);
    expect((await historico()).find((e) => e.id !== "v")).toMatchObject({ campaignId: "11", productId: "p1", productName: "Caneca", tipo: "roas_alvo", valorAnterior: "16,9x", valorNovo: "17,9x", valores: { de: 16.9, para: 17.9 }, origem: "dash", createdByName: "Cauã Exemplo" });
    expect(publicar).not.toHaveBeenCalled();
    // A próxima leitura da aba não registra a mesma mudança de novo, nem quando o ML anda a data depois.
    const foto = (await banco.db.collection("ads_campanhas_foto").doc("atual").get()).data()!.campanhas as Record<string, FotoCampanha>;
    const agora = { id: "11", nome: "Campanha Caneca", orcamento: 30, roas: 17.9, status: "active", estrategia: "PROFITABILITY" }, em = Date.parse("2026-03-20T14:00:05-03:00");
    const a = detectarAlteracoes(foto, [{ ...agora, atualizadaEm: em }], em + 60_000);
    expect(a.alteracoes).toEqual([]);
    expect(detectarAlteracoes(a.foto, [{ ...agora, atualizadaEm: em + 60_000 }], em + 90_000).alteracoes).toEqual([]);
    // Leitura velha que chega atrasada também não vira "voltou atrás".
    expect(detectarAlteracoes(foto, [{ ...agora, roas: 16.9, atualizadaEm: Date.parse("2026-03-10T10:00:00-03:00") }], em).alteracoes).toEqual([]);
    // Mudança nova no ML continua sendo registrada.
    expect(detectarAlteracoes(foto, [{ ...agora, roas: 18.4, atualizadaEm: em + 3_600_000 }], em + 3_600_000).alteracoes).toMatchObject([{ campo: "roas", valorAnterior: "17,9x", valorNovo: "18,4x" }]);
  });

  it("ROAS e verba da mesma campanha vão numa gravação só, e duas campanhas em duas", async () => {
    const r = await mandar({ mudancas: [roas("11", 16.9, 17.4), verba("11", 30, 40), verba("12", 30, 20)], motivo: "mao" });
    expect(r.j.resultados.map((x: { situacao: string }) => x.situacao)).toEqual(["feito", "feito", "feito"]);
    expect(puts.map((p) => p.corpo)).toEqual([{ roas_target: 17.4, budget: 40 }, { budget: 20 }]);
    expect((await historico()).filter((e) => e.origem === "dash")).toHaveLength(3);
  });

  it("campanha que já mudou no ML não é atropelada", async () => {
    ml[0].roas_target = 20; ml[1].roas_target = 17.9;
    const r = await mandar({ mudancas: [roas("11", 16.9, 17.9), roas("12", 16.9, 17.9)], motivo: "robo" });
    expect(r.j.resultados.map((x: { situacao: string }) => x.situacao)).toEqual(["recusado", "ja_estava"]);
    expect(puts).toEqual([]);
  });

  it("sem permissão: tenta os dois endereços da primeira campanha, para e diz o que ligar", async () => {
    responder = () => json({ message: "forbidden", code: "PA_X" }, 403);
    const r = await mandar({ mudancas: [roas("11", 16.9, 17.9), roas("12", 16.9, 17.9)], motivo: "robo" });
    expect(puts.map((p) => p.url.split("/").at(-1))).toEqual(["11", "11"]);
    expect(r.j.aviso).toContain("conecte a conta de novo");
    escopos = "offline_access urn:ml:mktp:ads:/read-write";
    expect((await mandar({ mudancas: [roas("11", 16.9, 17.9)], motivo: "robo" })).j.aviso).toContain("já tem a permissão");
    escopos = null;
    expect(r.j.resultados[0].texto).toBe("O Mercado Livre não deixou o Dash mudar. Resposta dele: 403, forbidden · PA_X.");
    expect(r.j.resultados.map((x: { situacao: string }) => x.situacao)).toEqual(["recusado", "nao_tentou"]);
    expect((await historico()).filter((e) => e.origem === "dash")).toEqual([]);
  });

  it("endereço que não existe tenta o outro; valor recusado mostra o motivo do ML", async () => {
    responder = (id, corpo) => { if (puts.at(-1)!.url.startsWith("/marketplace")) return json({}, 404); Object.assign(ml.find((c) => c.id === id)!, corpo); return json({}); };
    expect((await mandar({ mudancas: [roas("11", 16.9, 17.9)], motivo: "robo" })).j.resultados[0].situacao).toBe("feito");
    expect(puts.map((p) => p.url)).toEqual(["/marketplace/advertising/MLB/product_ads/campaigns/11", "/advertising/MLB/product_ads/campaigns/11"]);
    responder = () => json({ message: "budget below minimum" }, 400);
    expect((await mandar({ mudancas: [verba("12", 30, 20)], motivo: "mao" })).j.resultados[0]).toMatchObject({ situacao: "recusado", texto: "O Mercado Livre recusou: budget below minimum" });
  });

  it("o endereço internacional recusa e o do país aceita: muda", async () => {
    responder = (id, corpo) => { if (puts.at(-1)!.url.startsWith("/marketplace")) return json({ message: "no write" }, 401); Object.assign(ml.find((c) => c.id === id)!, corpo); return json({}); };
    const r = await mandar({ mudancas: [roas("11", 16.9, 17.9)], motivo: "robo" });
    expect(r.j.resultados[0].situacao).toBe("feito");
    expect(r.j.aviso).toBeUndefined();
  });

  it("aceitou e não mudou: não diz que está feito", async () => {
    responder = () => json({});
    expect((await mandar({ mudancas: [roas("11", 16.9, 17.9)], motivo: "robo" })).j.resultados[0].situacao).toBe("sem_confirmar");
    expect((await historico()).filter((e) => e.origem === "dash")).toEqual([]);
  });

  it("salto grande pede certeza; desfazer não", async () => {
    expect(await mandar({ mudancas: [verba("11", 30, 300)], motivo: "mao" })).toMatchObject({ status: 409, j: { error: "falta_certeza" } });
    expect(puts).toEqual([]);
    expect((await mandar({ mudancas: [verba("11", 30, 300)], motivo: "mao", certeza: true })).j.resultados[0].situacao).toBe("feito");
    expect((await mandar({ mudancas: [verba("11", 300, 30)], motivo: "desfazer" })).j.resultados[0].situacao).toBe("feito");
  });

  it("a Luiza em treinamento confirma que falou, e o dono é avisado", async () => {
    quem.email = "lu@x.test";
    const p = { mudancas: [roas("11", 16.9, 17.9)], motivo: "robo" };
    expect(await mandar(p)).toMatchObject({ status: 409, j: { error: "falta_falar" } });
    expect(puts).toEqual([]);
    expect((await mandar({ ...p, falei: true })).j.resultados[0].situacao).toBe("feito");
    expect(publicar.mock.calls.map((c) => [c[0], c[2]])).toMatchObject([[{ type: "ads_changed", title: "Luiza mudou uma campanha no Ads", body: "Campanha Caneca. ROAS objetivo: de 16,9 para 17,9", deepLink: "/?tab=ads" }, { audiencia: ["dono@x.test"] }]]);
  });

  it("quem não é Master não muda nada", async () => {
    quem.email = "bia@x.test";
    expect((await mandar({ mudancas: [roas("11", 16.9, 17.9)], motivo: "robo" })).status).toBe(403);
    expect(puts).toEqual([]);
  });
});
