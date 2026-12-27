import { beforeEach, describe, expect, it, vi } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";
import type { Obrigacao, Recorrencia } from "./modelo";

/** Banco em memória e envio de mentira: aqui é quem é avisado, quantas vezes e o que acontece na falha. */
const quemPode = vi.fn(async (_c: string) => ["dono@x.com"]);
vi.mock("@/lib/quem-pode", () => ({ quemPode: (c: string) => quemPode(c) }));
const enviados: string[] = [];
const publicar = vi.fn();
vi.mock("@/lib/notification-dispatch", () => ({ especDoPush: (...a: unknown[]) => ({ chave: a[0], opcoes: a[4] }), criarEventoEPublicar: (...a: unknown[]) => publicar(...a) }));
let banco = bancoDeMemoria({});
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => banco.db }));

const conta = (id: string, vencimento: string, p: Partial<Obrigacao> = {}): Obrigacao => ({ id, descricao: `Boleto ${id}`, categoria: "Estoque", favorecido: "", competencia: vencimento.slice(0, 7), vencimento, centavos: 10_000, natureza: "compra_estoque", baixas: [], ...p });
const internet: Recorrencia = { id: "net", descricao: "Internet", categoria: "Estrutura", favorecido: "", centavos: 9_900, natureza: "despesa", diaVencimento: 10, desde: "2027-01" };
const as = (dia: string, hora: string) => Date.parse(`2027-03-${dia}T${hora}:00-03:00`);
const carregar = async () => { vi.resetModules(); return (await import("./lembretes-run")).avisarContasSeDevido; };

beforeEach(() => {
  enviados.length = 0; quemPode.mockClear();
  publicar.mockReset().mockImplementation(async (e: { dedupeKey: string }) => { const created = !enviados.includes(e.dedupeKey); if (created) enviados.push(e.dedupeKey); return { created, eventId: e.dedupeKey, enviados: 1 }; });
  banco = bancoDeMemoria({
    fin_obrigacoes: { hoje: conta("hoje", "2027-03-10"), tres: conta("tres", "2027-03-13"), longe: conta("longe", "2027-03-20"), paga: conta("paga", "2027-03-10", { baixas: [{ movimentoId: "m", centavos: 10_000, data: "2027-03-01" }] }) },
    fin_recorrencias: {},
  });
});

describe("avisarContasSeDevido", () => {
  it("avisa a de hoje e a de daqui a 3 dias, só pro dono", async () => {
    const avisar = await carregar();
    expect(await avisar(as("10", "07:05"))).toEqual({ rodou: true, contas: 2, novos: 2 });
    expect(enviados).toEqual(["bill_due:hoje:2027-03-10:dia", "bill_due:tres:2027-03-13:antes"]);
    expect(quemPode).toHaveBeenCalledWith("ver_financeiro_privado");
    expect(publicar.mock.calls[0][2]).toEqual({ audiencia: ["dono@x.com"] });
  });
  it("antes das 7h não toca nem lê o banco", async () => {
    const avisar = await carregar();
    expect(await avisar(as("10", "06:10"))).toEqual({ rodou: false, motivo: "cedo" });
    expect(banco.leituras()).toBe(0);
  });
  it("dez gatilhos na mesma manhã: avisa uma vez, e em outra instância custa uma leitura", async () => {
    await (await carregar())(as("10", "07:05"));
    const outra = await carregar(), antes = banco.leituras();
    for (let i = 0; i < 10; i++) expect(await outra(as("10", "09:00"))).toEqual({ rodou: false, motivo: "ja_feita" });
    expect(banco.leituras() - antes).toBe(1);
    expect(enviados).toHaveLength(2);
  });
  it("conta cadastrada depois da manhã sai na passada da tarde, sem repetir as outras", async () => {
    const avisar = await carregar();
    await avisar(as("10", "07:05"));
    await banco.db.collection("fin_obrigacoes").doc("nova").set(conta("nova", "2027-03-10"));
    expect(await avisar(as("10", "17:10"))).toEqual({ rodou: true, contas: 3, novos: 1 });
    expect(enviados.at(-1)).toBe("bill_due:nova:2027-03-10:dia");
  });
  it("falhou: não lança, não marca como feita, e o próximo gatilho manda", async () => {
    const avisar = await carregar();
    publicar.mockRejectedValueOnce(new Error("firestore fora"));
    expect(await avisar(as("10", "07:05"))).toEqual({ rodou: false, motivo: "falhou" });
    expect(await avisar(as("10", "07:20"))).toMatchObject({ rodou: true, novos: 2 });
  });
  it("a despesa que se repete nasce sozinha, mesmo sem ninguém abrir o Financeiro; cancelada não volta", async () => {
    await banco.db.collection("fin_recorrencias").doc("net").set(internet);
    const avisar = await carregar();
    expect(await avisar(as("08", "07:05"))).toMatchObject({ rodou: true });
    expect(enviados).toContain("bill_due:rec_net_2027-03:2027-03-10:antes");
    expect((await banco.db.collection("fin_obrigacoes").get()).docs.map((d) => d.id)).toContain("rec_net_2027-03");
    await banco.db.collection("fin_obrigacoes").doc("rec_net_2027-03").update({ cancelada: true });
    await avisar(as("10", "07:05"));
    expect(enviados).not.toContain("bill_due:rec_net_2027-03:2027-03-10:dia");
  });
});
