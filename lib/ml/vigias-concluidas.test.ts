import { describe, expect, it } from "vitest";
import { concluirVigiasAgendadas } from "./vigias-concluidas";
import type { EnvioFullML } from "@/lib/domain/envios-full-ml";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** A vigia de data concluída quando o envio é agendado — contra o banco em memória, dados fictícios. */
const AGORA = Date.parse("2026-12-24T15:30:00-03:00");

const envio = (id: string, coletaEm: string | null, statusML = "ready_to_ship"): EnvioFullML => ({
  id, statusML, subStatusML: "", coletaEm, editarAte: coletaEm ? "2026-12-29T23:59:00-03:00" : null, recebidoEm: null,
  declarado: 240, recebido: 0, aVenda: 0, produtos: [], custo: null, atualizadoNoML: null, detalheLido: false,
});

const vigia = (id: string, limite = "", extra: Record<string, unknown> = {}) => ({
  inboundId: id, ativa: true, criadoEm: 1, limite, estado: "sem_datas", iphone: { estado: "datas_depois", em: 1, trecho: "" }, ...extra,
});

describe("vigia concluída na leitura dos envios", () => {
  it("o #85551147: agendado pra 30/12 com limite 31/12 — sai da vigia e fica como concluída", async () => {
    const banco = bancoDeMemoria({ full_agenda_vigias: { "85551147": vigia("85551147", "2026-12-31"), _extensao: { conferidoEm: 1 } } });
    const r = await concluirVigiasAgendadas(banco.db, [envio("85551147", "2026-12-30T18:00:00-03:00")], AGORA);
    expect(r).toEqual(["85551147"]);
    expect(banco.col("full_agenda_vigias").get("85551147")).toMatchObject({
      ativa: false, concluida: { em: AGORA, coleta: "2026-12-30", coletaEm: "2026-12-30T18:00:00-03:00" }, alarme: { silenciadoEm: AGORA },
    });
    // O "conferido às" da extensão não é vigia: fica como estava.
    expect(banco.col("full_agenda_vigias").get("_extensao")).toEqual({ conferidoEm: 1 });
  });

  it("agendou depois do limite: segue vigiando (pra reagendar)", async () => {
    const banco = bancoDeMemoria({ full_agenda_vigias: { "85551147": vigia("85551147", "2026-12-28") } });
    expect(await concluirVigiasAgendadas(banco.db, [envio("85551147", "2026-12-30T18:00:00-03:00")], AGORA)).toEqual([]);
    expect(banco.col("full_agenda_vigias").get("85551147")).toMatchObject({ ativa: true });
  });

  it("ainda sem coleta, ou envio que a leitura não trouxe: nada muda", async () => {
    const banco = bancoDeMemoria({ full_agenda_vigias: { a: vigia("80000001"), b: vigia("80000002") } });
    expect(await concluirVigiasAgendadas(banco.db, [envio("80000001", null)], AGORA)).toEqual([]);
    expect(banco.col("full_agenda_vigias").get("a")).toMatchObject({ ativa: true });
    expect(banco.col("full_agenda_vigias").get("b")).toMatchObject({ ativa: true });
  });

  it("a concluída some depois de 7 dias; antes disso, fica", async () => {
    const banco = bancoDeMemoria({ full_agenda_vigias: {
      velha: { inboundId: "80000003", ativa: false, concluida: { em: AGORA - 8 * 86_400_000, coleta: "2026-12-16" } },
      nova: { inboundId: "80000004", ativa: false, concluida: { em: AGORA - 2 * 86_400_000, coleta: "2026-12-23" } },
    } });
    await concluirVigiasAgendadas(banco.db, [], AGORA);
    expect(banco.col("full_agenda_vigias").has("velha")).toBe(false);
    expect(banco.col("full_agenda_vigias").has("nova")).toBe(true);
  });
});
