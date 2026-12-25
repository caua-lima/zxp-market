import { describe, expect, it } from "vitest";
import {
  conclusaoVisivel, diaBR, emObservacao, lerDevolucaoDoML, lerEnvio, lerHistorico, lerReclamacao, lerRevisoes, precisaConferir,
  resumoDoEstado, vereditoDaDevolucao, type EstadoNoML,
} from "./devolucao-no-ml";

/**
 * A volta sozinha ao estoque: o que conta é quando NÃO sobe. Respostas do ML
 * inventadas, no formato levantado em 24/12/2026.
 */
const AGORA = Date.parse("2026-12-26T15:00:00Z");
const MLB = "MLB5522858977";

const reclamacao = (status: string, acoes: { action: string; due_date?: string }[] = []) =>
  lerReclamacao(200, { id: 1, status, players: [{ role: "complainant", type: "buyer", available_actions: [] }, { role: "respondent", type: "seller", available_actions: acoes }] });
const devolucao = (status: string, envios: { status: string; type?: string; destino?: string; substatus?: string }[], orders?: unknown[]) =>
  lerDevolucaoDoML(200, {
    id: 77, status, related_entities: [],
    shipments: envios.map((e) => ({ shipment_id: 9, status: e.status, substatus: e.substatus, type: e.type ?? "return", destination: { name: e.destino ?? "seller_address" } })),
    ...(orders ? { orders } : {}),
  }, MLB);
const semConferencia = lerRevisoes(404, null);
const historico = (...acoes: string[]) => lerHistorico(200, acoes.map((a) => ({ action_name: a, player_role: "respondent" })));

describe("lendo o que o ML responde", () => {
  it("reclamação: as ações de conferência do vendedor e o prazo", () => {
    const r = reclamacao("opened", [{ action: "send_message_to_complainant" }, { action: "return_review_ok", due_date: "2026-12-29T23:59:00.000-03:00" }, { action: "return_review_fail", due_date: "2026-12-29T23:59:00.000-03:00" }]);
    expect(r).toEqual({ ok: true, status: "opened", acoesDoVendedor: ["send_message_to_complainant", "return_review_ok", "return_review_fail"], prazo: "2026-12-29T23:59:00.000-03:00" });
    expect(lerReclamacao(500, null).ok).toBe(false);
  });
  it("devolução: 404 é 'não tem', erro é 'não sei', e vem em data[] também", () => {
    expect(lerDevolucaoDoML(404, null, MLB)).toMatchObject({ ok: true, existe: false });
    expect(lerDevolucaoDoML(0, null, MLB)).toMatchObject({ ok: false, existe: false });
    const emLista = lerDevolucaoDoML(200, { data: [{ id: 5, status: "shipped", shipments: [{ status: "shipped", type: "return", destination: { name: "seller_address" } }] }] }, MLB);
    expect(emLista).toMatchObject({ ok: true, existe: true, id: "5", envios: [{ status: "shipped", destino: "seller_address" }] });
  });
  it("devolução: quantas DESTE anúncio voltam", () => {
    expect(devolucao("delivered", [], [{ item_id: MLB, return_quantity: 1, total_quantity: 2 }]).voltam).toBe(1);
    expect(devolucao("delivered", [], [{ item_id: "MLB999", return_quantity: 1 }]).voltam).toBe(0);
    expect(devolucao("delivered", []).voltam).toBeNull();
  });
  it("conferência e histórico: 404 é vazio; só as ações do vendedor contam", () => {
    expect(lerRevisoes(404, null)).toEqual({ ok: true, itens: [] });
    expect(lerRevisoes(200, { reviews: [{ resource_reviews: [{ seller_status: "failed", product_condition: "unsaleable", missing_quantity: 0 }] }] }).itens)
      .toEqual([{ status: "", condicao: "unsaleable", vendedor: "failed", faltando: 0 }]);
    expect(lerHistorico(200, [{ action_name: "return_review_fail", player_role: "mediator" }, { action_name: "return_review_ok", player_role: "respondent" }]).acoes).toEqual(["return_review_ok"]);
  });
  it("envio do pedido: a data em que voltou", () => {
    expect(lerEnvio(200, { status: "not_delivered", substatus: "returning_to_sender", status_history: { date_returned: null } })).toEqual({ ok: true, status: "not_delivered", substatus: "returning_to_sender", devolvidoEm: "" });
    expect(lerEnvio(200, { status: "not_delivered", status_history: { date_returned: "2026-12-26T10:00:00.000-03:00" } }).devolvidoEm).toBe("2026-12-26T10:00:00.000-03:00");
  });
  it("dia no horário de Brasília", () => {
    expect(diaBR("2026-12-29T23:59:00.000-03:00")).toBe("29/12");
    expect(diaBR("2026-12-30T01:00:00Z")).toBe("29/12");
    expect(diaBR("lixo")).toBe("");
  });
});

describe("devolução com reclamação", () => {
  it("voltando pelo correio: espera", () => {
    const v = vereditoDaDevolucao({ reclamacao: reclamacao("opened"), devolucao: devolucao("shipped", [{ status: "shipped" }]) }, AGORA);
    expect(v).toEqual({ tipo: "esperar", motivo: "o pacote está voltando pra você" });
  });
  it("chegou e a conferência está aberta: espera, com o prazo", () => {
    const v = vereditoDaDevolucao({
      reclamacao: reclamacao("opened", [{ action: "return_review_ok", due_date: "2026-12-29T23:59:00.000-03:00" }, { action: "return_review_fail" }]),
      devolucao: devolucao("delivered", [{ status: "delivered" }]), revisoes: semConferencia, historico: historico(),
    }, AGORA);
    expect(v).toEqual({ tipo: "esperar", motivo: "chegou aí — confira no ML até 29/12" });
  });
  it("prazo acabou e o ML encerrou: Chegou automático, todas as que estão a caminho", () => {
    const v = vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }]), revisoes: semConferencia, historico: historico() }, AGORA);
    expect(v).toEqual({ tipo: "chegou", quantidade: null, motivo: "o prazo de conferir acabou e o ML encerrou como recebida" });
  });
  it("você clicou 'tudo certo' e o ML encerrou: Chegou, com a quantidade que volta", () => {
    const v = vereditoDaDevolucao({
      reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }], [{ item_id: MLB, return_quantity: 1 }]),
      revisoes: lerRevisoes(200, { reviews: [{ resource_reviews: [{ seller_status: "success", product_condition: "saleable" }] }] }), historico: historico("return_review_ok"),
    }, AGORA);
    expect(v).toEqual({ tipo: "chegou", quantidade: 1, motivo: "você confirmou no ML que chegou certo" });
  });
  it("chegou mas o ML ainda não encerrou: espera", () => {
    const v = vereditoDaDevolucao({ reclamacao: reclamacao("opened"), devolucao: devolucao("delivered", [{ status: "delivered" }]), revisoes: semConferencia, historico: historico() }, AGORA);
    expect(v.tipo).toBe("esperar");
  });
  it("encerrada, mas a conferência não foi lida: NÃO sobe", () => {
    const v = vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }]), revisoes: lerRevisoes(503, null), historico: historico() }, AGORA);
    expect(v.tipo).toBe("esperar");
  });
  it("encerrada e só o histórico falhou: a conferência basta", () => {
    const v = vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }]), revisoes: semConferencia, historico: lerHistorico(0, null) }, AGORA);
    expect(v).toEqual({ tipo: "chegou", quantidade: null, motivo: "o ML encerrou a devolução como recebida" });
  });
  it("reclamação não lida: NÃO sobe", () => {
    const v = vereditoDaDevolucao({ reclamacao: lerReclamacao(0, null), devolucao: devolucao("closed", [{ status: "delivered" }]), revisoes: semConferencia, historico: historico() }, AGORA);
    expect(v).toEqual({ tipo: "esperar", motivo: "não consegui ler a reclamação no ML agora — tento de novo", semLeitura: true });
  });
  it("você marcou 'chegou com problema': problema, mesmo com a reclamação encerrada", () => {
    const porRevisao = vereditoDaDevolucao({
      reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }]),
      revisoes: lerRevisoes(200, { reviews: [{ resource_reviews: [{ seller_status: "failed", product_condition: "unsaleable" }] }] }), historico: historico(),
    }, AGORA);
    expect(porRevisao).toEqual({ tipo: "problema", motivo: "você marcou no ML que chegou com problema" });
    const porAcao = vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }]), revisoes: semConferencia, historico: historico("return_review_unified_fail") }, AGORA);
    expect(porAcao.tipo).toBe("problema");
  });
  it("produto sem condição de venda ou unidade faltando: problema", () => {
    const sem = (x: Record<string, unknown>) => vereditoDaDevolucao({
      reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }]),
      revisoes: lerRevisoes(200, { reviews: [{ resource_reviews: [x] }] }), historico: historico(),
    }, AGORA);
    expect(sem({ product_condition: "discard" })).toEqual({ tipo: "problema", motivo: "o ML registrou o produto sem condição de venda" });
    expect(sem({ missing_quantity: 1 })).toEqual({ tipo: "problema", motivo: "o ML registrou unidade faltando na devolução" });
  });
  it("entregue no depósito do ML não é 'chegou aí'", () => {
    const v = vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered", destino: "warehouse" }]), revisoes: semConferencia, historico: historico() }, AGORA);
    expect(v).toEqual({ tipo: "esperar", motivo: "o ML levou pro depósito dele pra conferir" });
  });
  it("este anúncio não está na devolução: não sobe", () => {
    const v = vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }], [{ item_id: "MLB999", return_quantity: 1 }]), revisoes: semConferencia, historico: historico() }, AGORA);
    expect(v.tipo).toBe("esperar");
  });
  it("devolução cancelada ou vencida sem envio: não vai chegar", () => {
    expect(vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("cancelled", []) }, AGORA).tipo).toBe("nao_vai_chegar");
    expect(vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: devolucao("expired", [{ status: "cancelled" }]) }, AGORA).tipo).toBe("nao_vai_chegar");
    // Ainda aberta: o comprador pode mandar.
    expect(vereditoDaDevolucao({ reclamacao: reclamacao("opened"), devolucao: devolucao("cancelled", []) }, AGORA).tipo).toBe("esperar");
  });
  it("envio de volta não entregue ou extraviado: avisa", () => {
    expect(vereditoDaDevolucao({ reclamacao: reclamacao("opened"), devolucao: devolucao("shipped", [{ status: "not_delivered", substatus: "lost" }]) }, AGORA))
      .toEqual({ tipo: "extraviado", motivo: "o ML informou que o envio de volta não chegou a você (extraviado no caminho)" });
  });
});

describe("venda não entregue (sem reclamação: o envio do pedido)", () => {
  it("voltando: espera", () => {
    const v = vereditoDaDevolucao({ envioDoPedido: lerEnvio(200, { status: "not_delivered", substatus: "returning_to_sender" }) }, AGORA);
    expect(v).toEqual({ tipo: "esperar", motivo: "não entregue — o pacote está voltando pra você" });
  });
  it("o ML marcou a devolução: Chegou automático", () => {
    const v = vereditoDaDevolucao({ envioDoPedido: lerEnvio(200, { status: "not_delivered", substatus: "returned", status_history: { date_returned: "2026-12-26T10:00:00.000-03:00" } }) }, AGORA);
    expect(v).toEqual({ tipo: "chegou", quantidade: null, motivo: "o ML marcou o pacote como devolvido a você em 26/12" });
  });
  it("o ML marcou 'não entregue · devolvido' sem a data: Chegou (os casos reais de 24/12 já tinham voltado)", () => {
    const v = vereditoDaDevolucao({ envioDoPedido: lerEnvio(200, { status: "not_delivered", substatus: "returned", status_history: { date_returned: null } }) }, AGORA);
    expect(v).toEqual({ tipo: "chegou", quantidade: null, motivo: "o ML marcou o pacote não entregue como devolvido a você" });
    // Voltando ainda não é chegada.
    expect(vereditoDaDevolucao({ envioDoPedido: lerEnvio(200, { status: "not_delivered", substatus: "returning_to_sender" }) }, AGORA).tipo).toBe("esperar");
  });
  it("data de devolução no futuro ou inválida: não sobe", () => {
    expect(vereditoDaDevolucao({ envioDoPedido: lerEnvio(200, { status: "not_delivered", status_history: { date_returned: "2027-01-05T10:00:00Z" } }) }, AGORA).tipo).toBe("esperar");
    expect(vereditoDaDevolucao({ envioDoPedido: lerEnvio(200, { status: "not_delivered", status_history: { date_returned: "ontem" } }) }, AGORA).tipo).toBe("esperar");
  });
  it("extraviado ou danificado no caminho: avisa, não sobe", () => {
    expect(vereditoDaDevolucao({ envioDoPedido: lerEnvio(200, { status: "not_delivered", substatus: "damaged" }) }, AGORA))
      .toEqual({ tipo: "extraviado", motivo: "o ML informou que o pacote foi danificado no caminho" });
  });
  it("envio não lido: espera", () => {
    expect(vereditoDaDevolucao({ envioDoPedido: lerEnvio(502, null) }, AGORA)).toEqual({ tipo: "esperar", motivo: "não consegui ler no ML agora — tento de novo", semLeitura: true });
  });
  it("reclamação sem devolução (ex.: 'não recebi'): vale o envio do pedido", () => {
    const e: EstadoNoML = {
      reclamacao: reclamacao("closed"), devolucao: lerDevolucaoDoML(404, null, MLB),
      envioDoPedido: lerEnvio(200, { status: "not_delivered", status_history: { date_returned: "2026-12-25T18:00:00.000-03:00" } }),
    };
    expect(vereditoDaDevolucao(e, AGORA)).toMatchObject({ tipo: "chegou", quantidade: null });
    // Entregue ao comprador e a reclamação encerrada sem devolução: ficou com ele.
    const ficou = { reclamacao: reclamacao("closed"), devolucao: lerDevolucaoDoML(404, null, MLB), envioDoPedido: lerEnvio(200, { status: "delivered" }) };
    expect(vereditoDaDevolucao(ficou, AGORA)).toEqual({ tipo: "nao_vai_chegar", motivo: "o ML encerrou a reclamação sem pedir devolução — o produto ficou com o comprador" });
    // Reclamação ainda aberta: o ML pode pedir a devolução.
    expect(vereditoDaDevolucao({ ...ficou, reclamacao: reclamacao("opened") }, AGORA)).toEqual({ tipo: "esperar", motivo: "o comprador abriu reclamação — esperando o ML resolver" });
    // Sem ler a devolução, não decide — e diz o que falhou.
    expect(vereditoDaDevolucao({ ...ficou, devolucao: lerDevolucaoDoML(429, null, MLB) }, AGORA)).toEqual({ tipo: "esperar", motivo: "não consegui ler a devolução no ML agora — tento de novo", semLeitura: true });
    expect(vereditoDaDevolucao({ ...ficou, reclamacao: lerReclamacao(0, null) }, AGORA)).toEqual({ tipo: "esperar", motivo: "não consegui ler a reclamação no ML agora — tento de novo", semLeitura: true });
    // Sem o envio, reclamação encerrada sem devolução NÃO vira "não vai chegar": o pacote pode estar voltando.
    expect(vereditoDaDevolucao({ reclamacao: reclamacao("closed"), devolucao: lerDevolucaoDoML(404, null, MLB) }, AGORA))
      .toEqual({ tipo: "esperar", motivo: "ainda sem notícia do ML" });
  });
});

describe("quando conferir", () => {
  const base = { unidades: 1, chegaram: 0, criadaEm: AGORA - 86400000 };
  it("a caminho: a cada 30 min, até 60 dias", () => {
    expect(precisaConferir(base, AGORA)).toBe(true);
    expect(precisaConferir({ ...base, conferidaNoMLEm: AGORA - 10 * 60000 }, AGORA)).toBe(false);
    expect(precisaConferir({ ...base, conferidaNoMLEm: AGORA - 31 * 60000 }, AGORA)).toBe(true);
    expect(precisaConferir({ ...base, criadaEm: AGORA - 61 * 86400000 }, AGORA)).toBe(false);
  });
  it("a última leitura falhou: tenta de novo em 10 min, não em 30", () => {
    expect(precisaConferir({ ...base, leituraFalhou: true, conferidaNoMLEm: AGORA - 9 * 60000 }, AGORA)).toBe(false);
    expect(precisaConferir({ ...base, leituraFalhou: true, conferidaNoMLEm: AGORA - 11 * 60000 }, AGORA)).toBe(true);
    expect(precisaConferir({ ...base, conferidaNoMLEm: AGORA - 11 * 60000 }, AGORA)).toBe(false);
  });
  it("encerrada ou já chegou: não", () => {
    expect(precisaConferir({ ...base, encerrada: true }, AGORA)).toBe(false);
    expect(precisaConferir({ ...base, chegaram: 1 }, AGORA)).toBe(false);
  });
  it("depois do Chegou automático com reclamação: a cada 2 h por 7 dias", () => {
    const chegou = { ...base, chegaram: 1, claimId: "5", conclusao: { tipo: "chegou" as const, texto: "x", em: AGORA - 86400000, quantidade: 1 } };
    expect(emObservacao(chegou, AGORA)).toBe(true);
    expect(precisaConferir({ ...chegou, conferidaNoMLEm: AGORA - 3600000 }, AGORA)).toBe(false);
    expect(precisaConferir({ ...chegou, conferidaNoMLEm: AGORA - 3 * 3600000 }, AGORA)).toBe(true);
    expect(precisaConferir({ ...chegou, conclusao: { ...chegou.conclusao, em: AGORA - 8 * 86400000 } }, AGORA)).toBe(false);
    // Não entregue (sem reclamação) não tem conferência: não fica em observação.
    expect(emObservacao({ ...chegou, claimId: undefined }, AGORA)).toBe(false);
  });
  it("concluída fica 7 dias na tela", () => {
    expect(conclusaoVisivel({ conclusao: { tipo: "problema", texto: "x", em: AGORA - 6 * 86400000 } }, AGORA)).toBe(true);
    expect(conclusaoVisivel({ conclusao: { tipo: "problema", texto: "x", em: AGORA - 8 * 86400000 } }, AGORA)).toBe(false);
    expect(conclusaoVisivel({}, AGORA)).toBe(false);
  });
});

it("o resumo diz o código da leitura que falhou", () => {
  const r = resumoDoEstado({ reclamacao: reclamacao("closed"), devolucao: lerDevolucaoDoML(400, null, MLB), envioDoPedido: lerEnvio(0, null) });
  expect(r).toBe("reclamação closed · devolução: sem leitura (HTTP 400) · envio: sem leitura (sem resposta)");
});

it("o resumo do que veio do ML só tem estados", () => {
  const r = resumoDoEstado({ reclamacao: reclamacao("closed"), devolucao: devolucao("closed", [{ status: "delivered" }]), revisoes: semConferencia, historico: historico("return_review_ok") });
  expect(r).toBe("reclamação closed · devolução closed (return delivered→seller_address) · conferência — · ações return_review_ok");
});
