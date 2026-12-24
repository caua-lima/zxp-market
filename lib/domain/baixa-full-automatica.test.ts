import { describe, expect, it } from "vitest";
import {
  AUTOR_DA_BAIXA, aindaNoAnuncio, avisoDaBaixaAutomatica, avisoDeBaixaParada, planejarLancamentoAutomatico,
} from "./baixa-full-automatica";
import { idDaBaixa, idDoComplemento, type BaixaPendente } from "./envios-full-ml";

// Dados fictícios: um sabor com o par Full + Agências, como o Menta Stronger.
const AGORA = Date.parse("2026-12-24T15:00:00-03:00");
const full = { id: "ms-full", name: "Menta Stronger", qtdLocal: 0, custoMedio: 13.18 };
const agencias = { id: "ms-ag", name: "Menta Stronger Agências", qtdLocal: 190, custoMedio: 13.18 };

const baixa = (over: Partial<BaixaPendente> = {}): BaixaPendente => ({
  inboundId: "84644748", productId: "ms-full", itemId: "MLB4662183905", titulo: "Menta Stronger",
  enviado: 180, recebido: 180, alvo: 180, automatica: true, baixado: 0, falta: 180,
  idLancamento: idDaBaixa("84644748", "ms-full"), ...over,
});

describe("o que a baixa automática grava no livro", () => {
  it("o mesmo trâmite do botão: transferência Agências → Full e a saída pro Full, com os mesmos ids", () => {
    const r = planejarLancamentoAutomatico({ baixa: baixa(), data: "2026-12-21", full, irmao: agencias, agora: AGORA });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [s, e, saida] = r.lancamento.movimentos;
    const base = idDaBaixa("84644748", "ms-full");
    // trazerDasAgencias usa idBase `full-${idLancamento}` → pernas tr-full-…-s / -e.
    expect(s).toMatchObject({ id: `tr-full-${base}-s`, productId: "ms-ag", tipo: "ajuste", quantidade: -180, data: "2026-12-21", transferenciaId: `full-${base}`, transferenciaCom: "ms-full" });
    expect(e).toMatchObject({ id: `tr-full-${base}-e`, productId: "ms-full", tipo: "entrada", quantidade: 180, custoUnit: 13.18, transferenciaCom: "ms-ag" });
    expect(saida).toMatchObject({ id: base, productId: "ms-full", tipo: "saida_full", quantidade: 180, data: "2026-12-21" });
    expect(saida.obs).toBe("Envio Full #84644748 · baixa automática: 180 enviadas, ML recebeu 180");
    expect(r.lancamento.trazido).toBe(180);
    // Um registro de auditoria por movimento, no id que o app usa.
    expect(r.lancamento.auditoria.map((a) => a.id)).toEqual([`mov_tr-full-${base}-s_r1`, `mov_tr-full-${base}-e_r1`, `mov_${base}_r1`]);
    expect(r.lancamento.auditoria.every((a) => a.por === AUTOR_DA_BAIXA && a.acao === "criar" && a.entidade === "movimento" && a.em === AGORA)).toBe(true);
    // Nada de undefined (o Firestore recusa).
    for (const m of r.lancamento.movimentos) expect(Object.values(m).some((v) => v === undefined)).toBe(false);
  });

  it("o livro do Full já tinha unidades em casa: só vem das Agências o que falta", () => {
    const r = planejarLancamentoAutomatico({ baixa: baixa(), data: "2026-12-21", full: { ...full, qtdLocal: 30 }, irmao: agencias, agora: AGORA });
    expect(r.ok && r.lancamento.trazido).toBe(150);
    expect(r.ok && r.lancamento.movimentos[0].quantidade).toBe(-150);
    expect(r.ok && r.lancamento.movimentos[2].quantidade).toBe(180);
  });

  it("o Full já tinha tudo: nenhuma transferência, só a saída", () => {
    const r = planejarLancamentoAutomatico({ baixa: baixa(), data: "2026-12-21", full: { ...full, qtdLocal: 200 }, irmao: agencias, agora: AGORA });
    expect(r.ok && r.lancamento.movimentos.map((m) => m.tipo)).toEqual(["saida_full"]);
    expect(r.ok && r.lancamento.trazido).toBe(0);
  });

  it("falta estoque em casa: para e diz quanto há (não deixa negativo)", () => {
    const r = planejarLancamentoAutomatico({ baixa: baixa(), data: "2026-12-21", full, irmao: { ...agencias, qtdLocal: 100 }, agora: AGORA });
    expect(r).toEqual({ ok: false, codigo: "em-casa", motivo: "Só há 100 un em casa em “Menta Stronger Agências” — não dá pra transferir 180." });
  });

  it("produto sem cadastro de Agências: sai do estoque de casa do próprio produto, se houver", () => {
    const so = { id: "varal", name: "Varal", qtdLocal: 75 };
    const b = baixa({ productId: "varal", falta: 40, enviado: 40, recebido: 40, alvo: 40, idLancamento: idDaBaixa("84644748", "varal") });
    const ok = planejarLancamentoAutomatico({ baixa: b, data: "2026-12-21", full: so, irmao: null, agora: AGORA });
    expect(ok.ok && ok.lancamento.movimentos.map((m) => [m.tipo, m.quantidade])).toEqual([["saida_full", 40]]);
    const pouco = planejarLancamentoAutomatico({ baixa: b, data: "2026-12-21", full: { ...so, qtdLocal: 10 }, irmao: null, agora: AGORA });
    expect(pouco).toEqual({ ok: false, codigo: "em-casa", motivo: "Só há 10 un em casa em “Varal” e o envio levou 40." });
  });

  it("complemento depois de uma baixa à mão parcial: só o que falta, no id do complemento", () => {
    const b = baixa({ baixado: 169, falta: 11, recebido: 178, idLancamento: idDoComplemento("84644748", "ms-full", 180) });
    const r = planejarLancamentoAutomatico({ baixa: b, data: "2026-12-21", full, irmao: agencias, agora: AGORA });
    const saida = r.ok ? r.lancamento.movimentos.at(-1)! : null;
    expect(saida).toMatchObject({ id: idDoComplemento("84644748", "ms-full", 180), quantidade: 11 });
    expect(saida?.obs).toBe("Envio Full #84644748 · baixa automática: complemento de +11 até as 180 enviadas (já baixadas 169)");
  });

  it("recusa linha sem nada a baixar ou de outro produto", () => {
    expect(planejarLancamentoAutomatico({ baixa: baixa({ falta: 0 }), data: "2026-12-21", full, irmao: agencias, agora: AGORA }).ok).toBe(false);
    expect(planejarLancamentoAutomatico({ baixa: baixa(), data: "2026-12-21", full: { ...full, id: "outro" }, irmao: agencias, agora: AGORA }).ok).toBe(false);
  });
});

describe("o anúncio de agência: a automática não mexe, só avisa", () => {
  it("a reserva do envio já tirou as unidades do anúncio: nada a conferir", () => {
    expect(aindaNoAnuncio(180, [{ quantidade: 180, anuncioJaBaixado: true }])).toBe(0);
  });
  it("sem reserva (ou reserva que não desceu o anúncio): todas as que vieram das Agências", () => {
    expect(aindaNoAnuncio(180, [])).toBe(180);
    expect(aindaNoAnuncio(180, [{ quantidade: 180 }])).toBe(180);
    expect(aindaNoAnuncio(180, [{ quantidade: 140, anuncioJaBaixado: true }])).toBe(40);
  });
});

describe("os avisos", () => {
  it("baixa lançada: o que saiu, uma chave por lançamento", () => {
    const a = avisoDaBaixaAutomatica("84644748", "2026-12-21", [
      { idLancamento: idDaBaixa("84644748", "ms-full"), nome: "Menta Stronger", quantidade: 180, enviado: 180, recebido: 180, complemento: false, noAnuncio: 0 },
    ]);
    expect(a.titulo).toBe("Baixa automática · envio #84644748");
    expect(a.corpo).toBe("180 Menta Stronger saíram do estoque de casa (coleta 21/12).");
    expect(a.chave).toBe("full_baixa:84644748:ms-full");
  });

  it("dois produtos, um com unidade não registrada pelo ML e anúncio a conferir", () => {
    const a = avisoDaBaixaAutomatica("85551147", "2026-12-30", [
      { idLancamento: idDaBaixa("85551147", "ml"), nome: "Menta Limão", quantidade: 180, enviado: 180, recebido: 178, complemento: false, noAnuncio: 0 },
      { idLancamento: idDaBaixa("85551147", "tr"), nome: "Tradicional", quantidade: 60, enviado: 60, recebido: 60, complemento: false, noAnuncio: 60, nomeDoAnuncio: "Tradicional Agências" },
    ]);
    expect(a.corpo).toBe("180 Menta Limão e 60 Tradicional saíram do estoque de casa (coleta 30/12)."
      + " O ML registrou 178 de 180 Menta Limão: confira o envio e cobre do ML o que faltar."
      + " Confira no ML o anúncio de agência: Tradicional Agências pode ainda ter 60 un dessas.");
    expect(a.chave).toBe("full_baixa:85551147:ml+tr");
  });

  it("complemento tem chave própria (avisa de novo, uma vez)", () => {
    const a = avisoDaBaixaAutomatica("84644748", "2026-12-21", [
      { idLancamento: idDoComplemento("84644748", "ms-full", 180), nome: "Menta Stronger", quantidade: 11, enviado: 180, recebido: 180, complemento: true, noAnuncio: 0 },
    ]);
    expect(a.corpo).toBe("+11 Menta Stronger (complemento) saíram do estoque de casa (coleta 21/12).");
    expect(a.chave).toBe("full_baixa:84644748:ms-full-ate-180");
  });

  it("baixa parada: diz o que fazer, uma chave por envio, produto e motivo", () => {
    const a = avisoDeBaixaParada("84644748", "ms-full", "Menta Stronger Agências", "em-casa", "Só há 100 un em casa em “Menta Stronger Agências” — não dá pra transferir 180.");
    expect(a.titulo).toBe("Baixa automática parada · envio #84644748");
    expect(a.corpo).toContain("Lance no Estoque a compra que falta: a baixa sai sozinha na próxima leitura dos envios.");
    expect(a.chave).toBe("full_baixa:84644748:ms-full:parada:em-casa");
  });
});
