import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A volta inteira da extensão (background.js › conferir), com Chrome, Mercado
 * Livre e app de mentira: o que faz o PC bipar e notificar quando o envio tem
 * dia limite. A decisão do celular é do servidor (app/api/widget/widget.test.ts).
 */
const ID = "84700001";
const APP = "https://app.test/api/widget/vigias?t=zw_x";
const nada = { addListener: () => {} };

const guardado: Record<string, unknown> = {};
const mundo = { datas: [] as string[], limites: {} as Record<string, string>, silenciados: [] as string[], bipando: false, avisos: [] as string[], lotes: [] as { estado: string; trecho: string }[] };

const chromeFalso = {
  storage: { local: {
    get: async (k: string | string[]) => Object.fromEntries([k].flat().filter((x) => x in guardado).map((x) => [x, structuredClone(guardado[x])])),
    set: async (o: object) => { Object.assign(guardado, structuredClone(o)); },
  } },
  runtime: {
    getManifest: () => ({ version: "0" }), getURL: (x: string) => x,
    getContexts: async () => (mundo.bipando ? [{}] : []),
    onInstalled: nada, onStartup: nada, onMessage: nada,
  },
  offscreen: { createDocument: async () => { mundo.bipando = true; }, closeDocument: async () => { mundo.bipando = false; } },
  notifications: { create: (_id: string, o: { title: string; message: string }) => { mundo.avisos.push(`${o.title} | ${o.message}`); }, onClicked: nada },
  alarms: { get: async () => ({}), create: async () => {}, onAlarm: nada },
  tabs: { onUpdated: nada, create: () => {} },
  action: { setBadgeText: () => {}, setBadgeBackgroundColor: () => {} },
};

const resposta = (corpo: unknown, url = "") => ({ ok: true, status: 200, url, json: async () => corpo });
async function rede(url: string, o?: { body?: string }) {
  if (url.startsWith("https://vendedores.mercadolivre.com.br")) {
    return resposta({ availability: [{ address: { id: 33, errors: [] }, schedule_slots: mundo.datas.map((date) => ({ date, available_slots: [{ from: "08:00" }] })) }] }, url);
  }
  const corpo = o?.body ? JSON.parse(o.body) : null;
  if (corpo?.lote) mundo.lotes.push(...corpo.lote);
  return resposta({ ids: [ID], limites: mundo.limites, silenciados: mundo.silenciados });
}

let conferir: () => Promise<unknown>;
const volta = async (datas: string[], silenciados: string[] = []) => {
  mundo.datas = datas;
  mundo.silenciados = silenciados;
  mundo.avisos.length = 0;
  mundo.lotes.length = 0;
  const p = conferir();
  await vi.advanceTimersByTimeAsync(10_000); // a segunda pergunta espera 3 s
  await p;
};

beforeAll(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("chrome", chromeFalso);
  vi.stubGlobal("fetch", rede);
  ({ conferir } = (await import("../../extensao-vigia-full/background.js")) as { conferir: () => Promise<unknown> });
});
afterAll(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
beforeEach(() => {
  for (const k of Object.keys(guardado)) delete guardado[k];
  Object.assign(guardado, { endereco: APP, enderecosColeta: ["33"], pulso: false });
  mundo.bipando = false;
  mundo.limites = { [ID]: "2026-12-28" };
});

describe("extensão com dia limite 28/12: quando o PC bipa", () => {
  it("só 06/01: não bipa nem notifica, e conta ao app o que viu", async () => {
    await volta(["2027-01-06"], [ID]);
    expect(mundo.bipando).toBe(false);
    expect(mundo.avisos).toEqual([]);
    expect(mundo.lotes).toMatchObject([{ estado: "datas_depois", trecho: expect.stringContaining("2027-01-06") }]);
  });

  it("depois abre 26/12: bipa e notifica só o dia que serve, mesmo tendo sido calado pelo 06/01", async () => {
    await volta(["2027-01-06"], [ID]);
    await volta(["2026-12-26", "2027-01-06"]);
    expect(mundo.bipando).toBe(true);
    expect(mundo.avisos).toHaveLength(1);
    expect(mundo.avisos[0]).toContain("Datas: 26/12.");
    // a vaga boa some e sobra só 06/01: para de bipar
    await volta(["2027-01-06"], [ID]);
    expect(mundo.bipando).toBe(false);
  });

  it("parou o alarme no app: não volta a bipar enquanto a mesma vaga estiver aberta", async () => {
    await volta(["2026-12-26"]);
    await volta(["2026-12-26"], [ID]);
    expect(mundo.bipando).toBe(false);
    await volta(["2026-12-26"], [ID]);
    expect(mundo.bipando).toBe(false);
    expect(mundo.avisos).toEqual([]);
  });

  it("com só 06/01 aberto, não fala com o app a cada volta (a cota do banco)", async () => {
    await volta(["2027-01-06"], [ID]);
    await volta(["2027-01-06"], [ID]);
    expect(mundo.lotes).toEqual([]);
  });

  it("sem limite, 06/01 bipa como sempre", async () => {
    mundo.limites = {};
    await volta(["2027-01-06"]);
    expect(mundo.bipando).toBe(true);
    expect(mundo.avisos[0]).toContain("Datas: 06/01.");
  });
});
