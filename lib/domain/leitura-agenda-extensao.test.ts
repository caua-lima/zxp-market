import { describe, expect, it } from "vitest";
import { caminhoDasDatasDaColeta, ESCOLHA_O_ENDERECO, estadoComLimite as estadoNaExtensao, lerRespostaDaColeta, temHorarioLivre } from "../../extensao-vigia-full/leitura.js";
import { proximoHorario } from "../../extensao-vigia-full/horario.js";
import { datasAteOLimite, datasDoTrecho, estadoComLimite, extensaoCalada, limiteValido } from "./agenda-full";

/**
 * O formato real de schedule-availability?shipment_type=pickup (03/11/2026):
 * três endereços; o antigo, em outra cidade, com horário; os dois em uso, sem.
 */
const end = (id: number, rua: string, numero: string, cidade: string) => ({ id, street_name: rua, street_number: numero, city_name: cidade });
const RESPOSTA = {
  availability_ref_id: "abc",
  availability: [
    { address: { ...end(11, "Rua Antiga", "136", "São Paulo"), errors: [] }, schedule_slots: [{ date: "2026-11-05T00:00:00.000-03:00", available_slots: [{ slot_id: "x", from: "08:00", to: "12:00" }] }] },
    { address: { ...end(22, "Rua Um", "173", "Mogi Guaçu"), errors: ["address_slots_not_available"] }, schedule_slots: [] },
    { address: { ...end(33, "Rua Dois", "81", "Mogi Guaçu"), errors: ["address_slots_not_available"] }, schedule_slots: [] },
  ],
};
const COM_DATA_NO_MEU = {
  availability: [
    { address: { ...end(33, "Rua Dois", "81", "Mogi Guaçu"), errors: [] }, schedule_slots: [{ date: "2026-11-07T00:00:00.000-03:00", available_slots: [{ slot_id: "y" }] }] },
  ],
};
const URL_API = "https://vendedores.mercadolivre.com.br/api/shipping/inbounds/80517703/appointment-v2/schedule-availability?shipment_type=pickup";

describe("lerRespostaDaColeta (extensão do Chrome — só a coleta, só nos endereços marcados)", () => {
  it("pergunta sempre a coleta (pickup), nunca as outras formas", () => {
    expect(caminhoDasDatasDaColeta(80517703)).toBe("/api/shipping/inbounds/80517703/appointment-v2/schedule-availability?shipment_type=pickup");
  });

  it("horário só no endereço antigo de outra cidade: NÃO é data pra quem marcou o seu (o alarme falso de 03/11)", () => {
    expect(lerRespostaDaColeta(200, URL_API, RESPOSTA, ["33"])).toMatchObject({ estado: "sem_datas", trecho: "sem horário na coleta (endereço escolhido)" });
    expect(lerRespostaDaColeta(200, URL_API, RESPOSTA, ["22", "33"]).estado).toBe("sem_datas");
  });

  it("horário no endereço marcado: data de verdade, com o dia", () => {
    expect(lerRespostaDaColeta(200, URL_API, COM_DATA_NO_MEU, ["33"])).toMatchObject({
      estado: "datas", datas: ["2026-11-07"],
    });
    // O trecho leva o dia e o primeiro horário como o ML mandou (pra explicar um alarme, se tocar à toa).
    expect(lerRespostaDaColeta(200, URL_API, COM_DATA_NO_MEU, ["33"]).trecho).toMatch(/^com horário: coleta no endereço escolhido · 2026-11-07 · \{/);
  });

  it("nenhum endereço marcado: não toca e pede pra escolher, listando os endereços", () => {
    const r = lerRespostaDaColeta(200, URL_API, RESPOSTA, []);
    expect(r.estado).toBe("indefinido");
    expect(r.trecho).toBe(ESCOLHA_O_ENDERECO);
    expect(r.enderecos).toEqual([
      { id: "11", rotulo: "Rua Antiga 136 · São Paulo" },
      { id: "22", rotulo: "Rua Um 173 · Mogi Guaçu" },
      { id: "33", rotulo: "Rua Dois 81 · Mogi Guaçu" },
    ]);
  });

  it("o endereço marcado sumiu da resposta: não toca", () => {
    expect(lerRespostaDaColeta(200, URL_API, RESPOSTA, ["99"]).estado).toBe("indefinido");
  });

  it("caiu no login: pede pra entrar no ML", () => {
    expect(lerRespostaDaColeta(200, "https://www.mercadolivre.com.br/login/identification?x=1", null, ["33"]).estado).toBe("login");
    expect(lerRespostaDaColeta(401, URL_API, null, ["33"]).estado).toBe("login");
    expect(lerRespostaDaColeta(403, URL_API, null, ["33"]).estado).toBe("login");
  });

  it("erro do ML ou resposta estranha: indefinido (nunca alarme falso, nunca 'sem data' inventado)", () => {
    expect(lerRespostaDaColeta(404, URL_API, null, ["33"])).toMatchObject({ estado: "indefinido", trecho: "o ML respondeu 404" });
    expect(lerRespostaDaColeta(500, URL_API, COM_DATA_NO_MEU, ["33"]).estado).toBe("indefinido");
    expect(lerRespostaDaColeta(200, URL_API, null, ["33"]).estado).toBe("indefinido");
    expect(lerRespostaDaColeta(200, URL_API, { erro: "x" }, ["33"]).estado).toBe("indefinido");
  });
});

describe("temHorarioLivre (as datas de verdade, de schedule-availability)", () => {
  it("coleta liberada, centros próximos sem data: NÃO tem horário (o print de 03/11)", () => {
    const resposta = {
      availability_ref_id: "abc",
      availability: [{ address: { id: 1, errors: ["address_slots_not_available"] }, schedule_slots: [] }],
    };
    expect(temHorarioLivre(resposta)).toEqual({ livre: false, datas: [], amostra: "" });
    expect(temHorarioLivre({ availability: [{ address: { id: 1, errors: [] }, schedule_slots: [{ date: "2026-11-05", node_id: "BRSP06", available_slots: [] }] }] }).livre).toBe(false);
  });

  it("coleta com horário livre num dia: tem data (e diz qual)", () => {
    const resposta = {
      availability: [{
        address: { id: 1, errors: [] },
        schedule_slots: [
          { date: "2026-11-06T00:00:00.000-03:00", node_id: "BRSP06", available_slots: [{ from: "08:00", to: "12:00", charges: { amount: 0 } }] },
          { date: "2026-11-05T00:00:00.000-03:00", node_id: "BRSP06", available_slots: [] },
        ],
      }],
    };
    expect(temHorarioLivre(resposta)).toMatchObject({ livre: true, datas: ["2026-11-06"] });
    expect(temHorarioLivre(resposta).amostra).toBe('{"from":"08:00","to":"12:00","charges":{"amount":0}}');
  });

  it("ftl/ftlp/supplier (por centro) também vale", () => {
    const resposta = [{ node: { id: "BRSP06" }, schedule_slots: [{ date: "2026-11-10", available_slots: [{ id: "s1" }] }] }];
    expect(temHorarioLivre(resposta).livre).toBe(true);
  });

  it("resposta vazia ou estranha: não tem horário", () => {
    for (const r of [null, undefined, {}, [], "erro", { availability: null }]) expect(temHorarioLivre(r).livre).toBe(false);
  });
});

describe("proximoHorario (extensão do Chrome)", () => {
  // 28/10/2026 no horário de Brasília (UTC-3)
  const as = (h: number, m: number, s = 0) => Date.UTC(2026, 9, 28, h + 3, m, s);

  it("de 2 em 2: ligou 12:01:08, próxima 12:02:00; depois 12:04, 12:06…", () => {
    expect(proximoHorario(2, as(12, 1, 8))).toBe(as(12, 2));
    expect(proximoHorario(2, as(12, 2, 0))).toBe(as(12, 4));
    expect(proximoHorario(2, as(12, 3, 50))).toBe(as(12, 4));
    expect(proximoHorario(2, as(12, 58, 30))).toBe(as(13, 0));
  });

  it("o Chrome acordou um tiquinho antes do horário: não confere duas vezes", () => {
    expect(proximoHorario(2, as(12, 3, 59))).toBe(as(12, 6));
  });

  it("com data aberta, todo minuto cheio", () => {
    expect(proximoHorario(1, as(21, 47, 12))).toBe(as(21, 48));
  });
});

describe("extensão calada: o cartão avisa que ninguém está olhando", () => {
  it("fala de 10 em 10 min; passou de 15 (ou nunca falou), está parada", () => {
    const agora = 1_797_994_800_000;
    expect(extensaoCalada(agora - 10 * 60_000, agora)).toBe(false);
    expect(extensaoCalada(agora - 16 * 60_000, agora)).toBe(true);
    expect(extensaoCalada(undefined, agora)).toBe(true);
  });
});

describe("dia limite: só toca com vaga até aquele dia", () => {
  it("o app lê os dias do trecho que a extensão de verdade escreve, sem pegar datas do horário", () => {
    const comHorario = { availability: [{ address: { ...end(33, "Rua Dois", "81", "Mogi Guaçu"), errors: [] }, schedule_slots: [
      { date: "2027-01-06T00:00:00.000-03:00", available_slots: [{ from: "2026-12-01T08:00" }] },
      { date: "2026-12-28T00:00:00.000-03:00", available_slots: [{ from: "2026-12-01T08:00" }] },
    ] }] };
    const { trecho } = lerRespostaDaColeta(200, URL_API, comHorario, ["33"]);
    expect(datasDoTrecho(trecho)).toEqual(["2026-12-28", "2027-01-06"]);
    expect(datasDoTrecho("sem horário na coleta (endereço escolhido)")).toEqual([]);
    expect(datasDoTrecho(undefined)).toEqual([]);
  });

  it("limite 28/12: 28/12 toca, 29/12 e 06/01 não; e o app e a extensão dão a mesma resposta", () => {
    const casos: [string[], string, string][] = [
      [["2027-01-06"], "2026-12-28", "datas_depois"],
      [["2026-12-29"], "2026-12-28", "datas_depois"],
      [["2026-12-28"], "2026-12-28", "datas"],
      [["2026-12-24", "2027-01-06"], "2026-12-28", "datas"],
      [["2027-01-06"], "", "datas"], // sem limite: qualquer data
      [[], "2026-12-28", "datas"], // tem vaga, mas o dia não veio: melhor tocar que perder
    ];
    for (const [datas, limite, esperado] of casos) {
      expect(estadoComLimite(datas, limite)).toBe(esperado);
      expect(estadoNaExtensao("datas", datas, limite)).toBe(esperado);
    }
    for (const e of ["sem_datas", "login", "indefinido"]) expect(estadoNaExtensao(e, [], "2026-12-28")).toBe(e);
  });

  it("no aviso só entram os dias que servem", () => {
    expect(datasAteOLimite(["2026-12-24", "2027-01-06"], "2026-12-28")).toEqual(["2026-12-24"]);
    expect(datasAteOLimite(["2026-12-24", "2027-01-06"], "")).toHaveLength(2);
  });

  it("limite: dia de verdade ou vazio; o resto é recusado", () => {
    expect(limiteValido("2026-12-28")).toBe("2026-12-28");
    for (const vazio of ["", null, undefined]) expect(limiteValido(vazio)).toBe("");
    for (const torto of ["28/12", "2026-02-31", "2026-13-01", "amanhã"]) expect(limiteValido(torto)).toBeNull();
  });
});
