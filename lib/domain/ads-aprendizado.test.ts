import { describe, expect, it } from "vitest";
import { aprendizadoDaCampanha, detectarAlteracoes, idDaAlteracao, lerDataDoMl, type CampanhaAgora, type FotoCampanha } from "./ads-aprendizado";

const H = 3_600_000;
const D = 24 * H;
const agora = Date.parse("2026-12-23T15:00:00.000Z");

describe("aprendizado da campanha (7 dias depois de alterar)", () => {
  it("alterada há 2 dias: estabiliza em 5, como o painel do ML", () => {
    const a = aprendizadoDaCampanha(agora - 2 * D, agora)!;
    expect(a.diasRestantes).toBe(5);
    expect(a.diasDesde).toBe(2);
    expect(a.estabilizaEm).toBe(agora + 5 * D);
  });

  it("parte de um dia conta como um dia inteiro que falta", () => {
    expect(aprendizadoDaCampanha(agora - 2 * D - 5 * H, agora)!.diasRestantes).toBe(5);
    expect(aprendizadoDaCampanha(agora - 6 * D - 23 * H, agora)!.diasRestantes).toBe(1);
    expect(aprendizadoDaCampanha(agora - 10 * 60_000, agora)!.diasRestantes).toBe(7);
  });

  it("7 dias ou mais: estável", () => {
    expect(aprendizadoDaCampanha(agora - 7 * D, agora)).toBeNull();
    expect(aprendizadoDaCampanha(agora - 30 * D, agora)).toBeNull();
  });

  it("sem data ou data no futuro: não afirma nada", () => {
    expect(aprendizadoDaCampanha(0, agora)).toBeNull();
    expect(aprendizadoDaCampanha(undefined, agora)).toBeNull();
    expect(aprendizadoDaCampanha(agora + H, agora)).toBeNull();
  });

  it("lê a data do jeito que o ML manda", () => {
    expect(lerDataDoMl("2026-12-20T20:35:01.000Z")).toBe(Date.parse("2026-12-20T20:35:01.000Z"));
    expect(lerDataDoMl("")).toBe(0);
    expect(lerDataDoMl("ontem")).toBe(0);
    expect(lerDataDoMl(null)).toBe(0);
  });
});

const foto = (o: Partial<FotoCampanha> = {}): FotoCampanha => ({
  nome: "Bobina - Full", atualizadaEm: agora - 20 * D, orcamento: 20, roas: 12.9, status: "active", estrategia: "PROFITABILITY", ...o,
});
const agoraC = (o: Partial<FotoCampanha> = {}): CampanhaAgora => ({ id: "8399150", ...foto(o) });

describe("registro automático do que mudou", () => {
  it("nada mudou: nenhum registro", () => {
    const r = detectarAlteracoes({ "8399150": foto() }, [agoraC()], agora);
    expect(r.alteracoes).toEqual([]);
  });

  it("orçamento e ROAS mudaram: um registro por campo, com antes e depois, na hora que o ML diz", () => {
    const quando = agora - 2 * D;
    const r = detectarAlteracoes({ "8399150": foto() }, [agoraC({ atualizadaEm: quando, orcamento: 30, roas: 14.5 })], agora);
    expect(r.alteracoes.map((a) => [a.tipo, a.valorAnterior, a.valorNovo, a.createdAt])).toEqual([
      ["orcamento", "R$ 20/dia", "R$ 30/dia", quando],
      ["roas_alvo", "12,9x", "14,5x", quando],
    ]);
    expect(r.foto["8399150"].orcamento).toBe(30);
  });

  it("pausou: registro de status em português", () => {
    const r = detectarAlteracoes({ "8399150": foto() }, [agoraC({ atualizadaEm: agora - H, status: "paused" })], agora);
    expect(r.alteracoes).toHaveLength(1);
    expect(r.alteracoes[0]).toMatchObject({ tipo: "status", valorAnterior: "ativa", valorNovo: "pausada" });
  });

  it("data mudou sem campo lido mudar (anúncio entrou/saiu): registro 'Outro'", () => {
    const r = detectarAlteracoes({ "8399150": foto() }, [agoraC({ atualizadaEm: agora - H })], agora);
    expect(r.alteracoes).toHaveLength(1);
    expect(r.alteracoes[0]).toMatchObject({ tipo: "outro", campo: "config", createdAt: agora - H });
  });

  it("campo mudou e a data não: registra com a hora de agora", () => {
    const r = detectarAlteracoes({ "8399150": foto() }, [agoraC({ orcamento: 25 })], agora);
    expect(r.alteracoes[0]).toMatchObject({ tipo: "orcamento", createdAt: agora });
  });

  it("campanha nova pro Dash e aprendendo: registra a configuração atual, sem inventar o antes", () => {
    const r = detectarAlteracoes({}, [agoraC({ atualizadaEm: agora - 2 * D, orcamento: 20 })], agora);
    expect(r.alteracoes).toHaveLength(1);
    expect(r.alteracoes[0]).toMatchObject({ tipo: "outro", campo: "inicio", valorNovo: "R$ 20/dia · ROAS alvo 12,9x · ativa" });
    expect(r.alteracoes[0].valorAnterior).toBeUndefined();
  });

  it("campanha nova pro Dash e estável: só guarda a foto", () => {
    const r = detectarAlteracoes({}, [agoraC()], agora);
    expect(r.alteracoes).toEqual([]);
    expect(r.foto["8399150"]).toBeDefined();
  });

  it("campanha que não veio na lista mantém a foto (a volta dela não vira alteração)", () => {
    const r = detectarAlteracoes({ "1": foto({ nome: "Outra" }), "8399150": foto() }, [agoraC()], agora);
    expect(r.foto["1"]).toBeDefined();
  });

  it("duas mudanças 'Outro' no mesmo instante têm ids diferentes; a mesma mudança lida duas vezes, o mesmo id", () => {
    const r = detectarAlteracoes({ "8399150": foto() }, [agoraC({ atualizadaEm: agora - H, estrategia: "INCREASE", nome: "Bobina Full" })], agora);
    const ids = r.alteracoes.map(idDaAlteracao);
    expect(new Set(ids).size).toBe(2);
    const outra = detectarAlteracoes({ "8399150": foto() }, [agoraC({ atualizadaEm: agora - H, estrategia: "INCREASE", nome: "Bobina Full" })], agora + 5_000);
    expect(outra.alteracoes.map(idDaAlteracao)).toEqual(ids);
  });
});
