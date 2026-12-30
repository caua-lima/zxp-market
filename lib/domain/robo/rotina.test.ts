import { describe, expect, it } from "vitest";
import { metaDoDia } from "../ao-vivo";
import { explicarMargem } from "./margem-do-dia";
import { analisarAds, momentoDe, REGRAS_ADS, type CampanhaDoRobo } from "./regras-ads";
import type { LeituraPronta } from "./responder";
import { maisUrgentes, responderClientes, responderMetas, responderReputacao, responderTarefas, resumoDaManha, type DadosDaManha } from "./rotina";

const semNb = (s: string) => s.replace(/\u00a0/g, " ");
const c = (id: string, nome: string, lucroDireto: number, margemDireta: number): CampanhaDoRobo => ({
  id, nome, produtos: [nome], status: "ativa", canal: "full", anuncios: 1, verba: 30, roasAlvo: 15, gasto: 20, cliques: 60, impressoes: 5000, receitaDireta: 200, vendasDiretas: 5, lucroDireto, margemDireta,
  margemAntesAds: 14, lucroDeUmaVenda: 5, semCusto: false, faltaOntem: false, mudouRoas: null, mudouVerba: null, diasDoProduto: 300, estoque: { unidades: 100, dias: 40, chegando: null },
});
const leitura = (campanhas: CampanhaDoRobo[], estoques: LeituraPronta["estoques"] = []): LeituraPronta => ({ campanhas, analise: analisarAds(campanhas, momentoDe("2026-03-20", 12)), regras: REGRAS_ADS, hoje: "2026-03-20", de: "2026-03-16", ate: "2026-03-20", estoques });
const QUATRO = [c("1", "Caneca", 8, 4), c("2", "Tigela", -30, -15), c("3", "Garfo", 2, 1), c("4", "Prato", -5, -2)];
const linha = { nome: "Caneca", retorno: 100, custo: 40, envio: 10, imposto: 5, taxa: 20, ads: 13, lucro: 12, qty: 10 };
const margem = explicarMargem("2026-03-19", false, { linhas: [linha], pedidos: 10, semFrete: 0 }, { linhas: [linha], pedidos: 10, semFrete: 0 });
const tudo = (x: Partial<DadosDaManha> = {}): DadosDaManha => ({
  atendimento: { perguntas: 3, conversas: 1, reclamacoes: { abertas: 1, desde: "2026-03-18" } }, margem, promocoes: [], metaLiquida: 10, dono: false,
  ads: leitura(QUATRO, [{ produto: "Caneca", canal: "full", estoque: { unidades: 100, dias: 20, chegando: null }, reposicao: { porDia: 5, aCaminho: 0, emCasa: 900, separado: 0, porDiaEmCasa: 0 } }]),
  tarefas: [{ titulo: "Trocar a foto", atrasada: true, hoje: false, fazendo: false }, { titulo: "Conferir caixa", atrasada: false, hoje: true, fazendo: false }], ...x,
});

describe("o resumo da manhã", () => {
  it("os cinco assuntos na ordem do dono, e as três campanhas que mais perdem", () => {
    const r = resumoDaManha(tudo());
    expect(r.texto).toBe([
      "Siga nesta ordem:", "", "1. Clientes: 3 perguntas e 1 mensagem esperando resposta. 1 reclamação aberta, de 18/03. Mostre para o Cauã hoje, antes de responder.", "2. Margem de ontem: 12,0%, dentro da meta de 10%.",
      "3. Ads: 4 campanhas para mexer. As 3 mais urgentes estão aqui embaixo.", "4. Promoções: nada para mudar.", "5. Estoque: agende a coleta do Full (1 produto, 150 unidades).", "", "Você tem 2 tarefas para hoje, 1 atrasada.", "", "Toque em qual você quer ver:",
    ].join("\n"));
    expect(r.decisoes!.map((d) => d.nome)).toEqual(["Tigela", "Prato", "Garfo"]);
    expect(r.seguintes).toEqual(["Quem está esperando resposta?", "Como foi ontem?", "O que eu faço no Ads hoje?", "Quais promoções valem a pena?", "O que mando para o Full?", "Quais são as minhas tarefas?"]);
  });
  it("uma leitura que falhou não vira zero, e as outras saem do mesmo jeito", () => {
    const t = resumoDaManha(tudo({ atendimento: null, margem: null, ads: null, promocoes: null, tarefas: null })).texto;
    expect(t.match(/não consegui ler agora/g)).toHaveLength(5);
    expect(t).not.toContain("tarefa");
    expect(resumoDaManha(tudo({ promocoes: null })).texto).toContain("1. Clientes: 3 perguntas");
  });
  it("quem mais perde vem primeiro", () => { expect(maisUrgentes(leitura(QUATRO), 2).map((d) => d.id)).toEqual(["2", "4"]); });
  it("a nova que quase não aparece fica depois, mesmo no vermelho", () => {
    const nova = { ...c("9", "Bule", -2, -100), cliques: 2, gasto: 2, receitaDireta: 0, vendasDiretas: 0, margemDireta: null, impressoes: 50, diasDoProduto: 40 };
    expect(maisUrgentes(leitura([nova, ...QUATRO]), 9).map((d) => [d.id, d.acao])).toEqual([["2", "subir_roas"], ["4", "subir_roas"], ["3", "subir_roas"], ["1", "subir_roas"], ["9", "baixar_roas"]]);
  });
});

describe("clientes", () => {
  it("fila vazia, leitura pela metade e reclamação", () => {
    expect(responderClientes({ perguntas: 0, conversas: 0, reclamacoes: { abertas: 0, desde: null } }, false).texto).toBe("Ninguém esperando resposta.");
    expect(responderClientes({ perguntas: 2, conversas: null, reclamacoes: null }, false).texto).toBe("2 perguntas esperando resposta. Não consegui ler as mensagens: olhe na aba Atendimento. Responda na aba Atendimento, das mais antigas para as mais novas. Pergunta é em até 30 minutos.\n\nNão consegui ler as reclamações: olhe no Mercado Livre.");
    expect(responderClientes({ perguntas: 0, conversas: null, reclamacoes: { abertas: 0, desde: null } }, false).texto).not.toContain("inguém");
    expect(responderClientes({ perguntas: 0, conversas: 0, reclamacoes: { abertas: 2, desde: "2026-03-01" } }, false, true).texto).toBe("2 reclamações abertas, a mais antiga de 01/03. Mostre para o Cauã hoje, antes de responder.");
    expect(responderClientes({ perguntas: 0, conversas: 0, reclamacoes: { abertas: 2, desde: null } }, true, true).texto).toBe("2 reclamações abertas. Veja hoje.");
  });
});

describe("metas", () => {
  it("o mês sai do alvo do dia", () => {
    const meta = metaDoDia({ metas: { meta1: 31000 }, vendasAteOntem: 16000, vendasHoje: 400, diaAtual: 22, diasNoMes: 31 });
    const t = semNb(responderMetas({ hoje: "2026-03-22", vendasHoje: 400, meta }).texto);
    expect(t).toBe("Faltam R$ 1.100,00 para a meta de hoje, que é R$ 1.500,00. Hoje a loja vendeu R$ 400,00 até agora.\n\nNo mês, a Meta 1 é R$ 31.000,00. A loja já vendeu R$ 16.400,00, e faltam R$ 14.600,00 em 10 dias, contando hoje.");
  });
  it("sem meta e sem leitura", () => {
    expect(responderMetas({ hoje: "2026-03-22", vendasHoje: 0, meta: null }).texto).toContain("Não tem meta cadastrada");
    expect(responderMetas(null).texto).toMatch(/^Não consegui ler/);
  });
});

describe("reputação", () => {
  const r = (claims: number, x = {}) => responderReputacao({ level_id: "5_green", power_seller_status: "gold", metrics: { claims: { rate: claims }, cancellations: { rate: 0 }, delayed_handling_time: { rate: 0.0123 } }, ...x }).texto;
  it("dentro, perto e fora do limite", () => {
    expect(r(0.003)).toBe("A reputação está verde, a melhor, com o selo MercadoLíder Gold.\n\n• Reclamações: 0,3% (o limite é 1%)\n• Cancelamentos: 0% (o limite é 0,5%)\n• Envios atrasados: 1,23% (o limite é 6%)\n\nEstá tudo dentro do limite.\n\nEste número muda uma vez por dia.");
    expect(r(0.008)).toContain("Está perto do limite em reclamações: avise o Cauã.");
    expect(r(0.02)).toContain("Passou do limite em reclamações");
    expect(responderReputacao(null).texto).toMatch(/^Não consegui ler/);
  });
});

it("tarefas: a atrasada primeiro, e nunca quem pediu", () => {
  expect(responderTarefas([{ titulo: "Conferir caixa", atrasada: false, hoje: true, fazendo: true }, { titulo: "Trocar a foto", atrasada: true, hoje: false, fazendo: false }, { titulo: "Depois", atrasada: false, hoje: false, fazendo: false }]).texto)
    .toBe("2 tarefas suas para hoje:\n\n• ATRASADA: Trocar a foto\n• Conferir caixa (já começou)\n\nMais 1 tarefa para os próximos dias ou sem prazo, na aba Tarefas.");
  expect(responderTarefas([]).texto).toBe("Nenhuma tarefa sua para hoje.");
  expect(responderTarefas(null).texto).toMatch(/^Não consegui ler/);
});
