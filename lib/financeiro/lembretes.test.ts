import { describe, expect, it } from "vitest";
import { decidirDestinatario } from "@/lib/domain/decisao-destinatario";
import { destinoDoAviso } from "@/lib/domain/destino-notificacao";
import { validarDeepLink } from "@/lib/domain/deep-link";
import { CRITICAL_NOTIFICATION_TYPES, DEFAULT_NOTIFICATION_PREFERENCES } from "@/lib/domain/notification-preferences";
import { redigirPush } from "@/lib/domain/notificacao-publico";
import type { Papel } from "@/lib/domain/types";
import { chaveDoAviso, contasParaAvisar, diasDoAviso, entregaDosAvisos, passadaDe, textoDoAviso, validadeDoAviso } from "./lembretes";
import type { Obrigacao } from "./modelo";

const conta = (p: Partial<Obrigacao> = {}): Obrigacao => ({
  id: "c1", descricao: "Boleto Fornecedor", categoria: "Estoque", favorecido: "Fornecedor", competencia: "2027-03", vencimento: "2027-03-10", centavos: 123_456, natureza: "compra_estoque", baixas: [], ...p,
});
const em = (hoje: string, p: Partial<Obrigacao> = {}) => contasParaAvisar([conta(p)], hoje)[0];
const as = (hora: string) => Date.parse(`2027-03-10T${hora}:00-03:00`);

describe("quando avisar", () => {
  it("3 dias antes e no dia; antes disso, nada", () => {
    expect(em("2027-03-06")).toBeUndefined();
    expect(em("2027-03-07")).toMatchObject({ momento: "antes", dias: 3 });
    expect(em("2027-03-10")).toMatchObject({ momento: "dia", dias: 0 });
    expect(diasDoAviso("2027-03-02")).toEqual(["2027-02-27", "2027-03-02"]);
  });
  it("perdeu o terceiro dia: avisa depois, uma vez só", () => {
    const [terceiro, vespera] = [em("2027-03-07"), em("2027-03-09")];
    expect(vespera).toMatchObject({ momento: "antes", dias: 1 });
    expect(chaveDoAviso(vespera)).toBe(chaveDoAviso(terceiro));
    expect(chaveDoAviso(em("2027-03-10"))).not.toBe(chaveDoAviso(terceiro));
  });
  it("perdeu o dia: avisa que venceu, por até 3 dias, com a mesma chave do dia", () => {
    expect(chaveDoAviso(em("2027-03-11"))).toBe(chaveDoAviso(em("2027-03-10")));
    expect(em("2027-03-13")).toBeDefined();
    expect(em("2027-03-14")).toBeUndefined();
  });
  it("paga ou cancelada não avisa; paga em parte avisa do que falta", () => {
    expect(em("2027-03-10", { baixas: [{ movimentoId: "m", centavos: 123_456, data: "2027-03-08" }] })).toBeUndefined();
    expect(em("2027-03-10", { cancelada: true })).toBeUndefined();
    expect(textoDoAviso(em("2027-03-10", { baixas: [{ movimentoId: "m", centavos: 23_456, data: "2027-03-08" }] })).body).toMatch(/1\.000,00/);
  });
  it("a mais urgente primeiro, e virada de ano", () => {
    const l = contasParaAvisar([conta({ id: "a", vencimento: "2027-01-02" }), conta({ id: "b", vencimento: "2026-12-31" })], "2026-12-31");
    expect(l.map((x) => [x.conta.id, x.dias])).toEqual([["b", 0], ["a", 2]]);
  });
});

describe("o texto", () => {
  it("diz qual conta, quando e quanto", () => {
    expect(textoDoAviso(em("2027-03-07")).title).toBe("Boleto Fornecedor vence em 3 dias");
    expect(textoDoAviso(em("2027-03-09")).title).toBe("Boleto Fornecedor vence amanhã");
    expect(textoDoAviso(em("2027-03-10")).title).toBe("Vence hoje: Boleto Fornecedor");
    expect(textoDoAviso(em("2027-03-11")).title).toBe("Venceu ontem: Boleto Fornecedor");
    expect(textoDoAviso(em("2027-03-07")).body.replace(/\s/g, " ")).toBe("R$ 1.234,56 · 10/03, quarta");
  });
  it("parcela e favorecido só quando acrescentam", () => {
    expect(textoDoAviso(em("2027-03-10", { parcela: { numero: 2, de: 6 } })).body).toContain("parcela 2 de 6");
    expect(textoDoAviso(em("2027-03-10", { descricao: "Aluguel", favorecido: "Imobiliária" })).body).toContain("Imobiliária");
  });
});

describe("a passada do dia", () => {
  it("nunca antes das 7h; uma de manhã e outra à tarde, no fuso de São Paulo", () => {
    expect([passadaDe(as("06:59")), passadaDe(as("07:00")), passadaDe(as("16:59")), passadaDe(as("17:00")), passadaDe(as("23:30"))])
      .toEqual([null, "2027-03-10:manha", "2027-03-10:manha", "2027-03-10:tarde", "2027-03-10:tarde"]);
  });
  it("o push vale até o fim do dia", () => {
    expect(validadeDoAviso(as("07:00"))).toBe((17 * 3600 - 1) * 1000);
    expect(validadeDoAviso(as("23:50"))).toBe(30 * 60_000);
  });
});

describe("chega no dono, e só nele", () => {
  const prefs = { ...DEFAULT_NOTIFICATION_PREFERENCES, onlyCritical: true, quietHoursEnabled: true, quietHoursStart: "22:00", quietHoursEnd: "09:00" };
  const decidir = (papel: Papel) => decidirDestinatario({ type: "bill_due", isSummary: false, payload: { type: "bill_due" }, acesso: { papel, permissoesEdicao: ["custos", "metas"] }, leitura: { estado: "ok", prefs }, adiamentos: 0, agora: as("07:10") });
  it("passa pelo silêncio e pelo \"só críticas\"", () => {
    expect(CRITICAL_NOTIFICATION_TYPES.has("bill_due")).toBe(true);
    expect(decidir("owner")).toMatchObject({ acao: "enviar" });
  });
  it("sócio, membro e equipe não recebem", () => {
    for (const p of ["partner", "member", "equipe"] as Papel[]) expect(decidir(p)).toEqual({ acao: "suprimir", motivo: "fora_do_papel" });
  });
  it("com os valores desligados no push, o nome da conta fica e o dinheiro sai", () => {
    const t = textoDoAviso(em("2027-03-09")), r = redigirPush({ eventId: "e", type: "bill_due", ...t, tag: "t", deepLink: "/", timestamp: "" }, "sem_financeiro");
    expect([r.title, r.body]).toEqual(["Boleto Fornecedor vence amanhã", "Abra o Financeiro para ver o valor"]);
  });
  it("o toque abre a conta, e o link passa no Service Worker", () => {
    const link = destinoDoAviso("bill_due", { contaId: "rec_rec_abc_2027-03" });
    expect(link).toBe("/?tab=financeiro&item=rec_rec_abc_2027-03&tipo=conta");
    expect(validarDeepLink(link, "https://app.exemplo.com")).toBe(link);
    expect(destinoDoAviso("bill_due", { contaId: "a b" })).toBe("/?tab=financeiro");
  });
});

describe("entrega dos avisos no diagnóstico", () => {
  const e = (pushId: string, status: string, criadoEm: number) => ({ pushId, status, criadoEm });
  it("junta os aparelhos de cada aviso, do mais novo ao mais antigo", () => {
    expect(entregaDosAvisos([
      e("bill_due:c1:2027-03-10:antes", "accepted", 1_000), e("bill_due:c1:2027-03-10:antes", "permanent_failure", 1_000),
      e("bill_due:c2:2027-03-12:dia", "accepted", 5_000), e("bill_due:c2:2027-03-12:dia", "pending", 5_000),
    ])).toEqual([
      { vencimento: "2027-03-12", momento: "dia", em: new Date(5_000).toISOString(), aparelhos: 2, aceitos: 1, falhas: 0, pendentes: 1 },
      { vencimento: "2027-03-10", momento: "antes", em: new Date(1_000).toISOString(), aparelhos: 2, aceitos: 1, falhas: 1, pendentes: 0 },
    ]);
  });
  it("conta com dois-pontos no id não troca o vencimento; outro tipo de aviso fica de fora", () => {
    expect(entregaDosAvisos([e("bill_due:rec:x:2027-03-10:dia", "accepted", 1), e("sale_paid:9", "accepted", 2)]))
      .toMatchObject([{ vencimento: "2027-03-10", momento: "dia", aceitos: 1 }]);
    expect(entregaDosAvisos([])).toEqual([]);
  });
});
