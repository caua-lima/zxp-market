import { beforeEach, describe, expect, it, vi } from "vitest";
import { analisarAds, momentoDe, REGRAS_ADS } from "@/lib/domain/robo/regras-ads";

/** Da pergunta da manhã até a resposta: que rotas cada uma lê, e que nenhuma gasta com IA. */
const rede = vi.fn(), lerAds = vi.fn();
vi.mock("@/lib/api/authed-fetch", () => ({ authedFetch: (...a: unknown[]) => rede(...a) }));
vi.mock("./leitura", () => ({ lerAds: (f?: boolean) => lerAds(f) }));
vi.mock("@/lib/firebase/data", () => ({ watchTasks: (cb: (t: object[]) => void) => { queueMicrotask(() => cb([{ id: "t", title: "Trocar a foto", status: "todo", assignedTo: "ana@loja.test", dueDate: "2026-03-20" }])); return () => {}; } }));
vi.mock("@/lib/firebase/client", () => ({ getFirebase: () => ({ auth: { currentUser: { email: "Ana@loja.test" } } }) }));
vi.mock("@/lib/domain/periodos", async (o) => ({ ...(await o<typeof import("@/lib/domain/periodos")>()), hojeNaOperacao: () => "2026-03-20" }));
const { pensar } = await import("./pensar");

const produto = (nome: string, lucro: number, retorno: number) => ({ nome, lucro, retorno, qty: 2, pontos: 1, ads: 0, margem: (lucro / retorno) * 100, margemAntes: 10, causa: "preco", porque: "Vendeu mais caro." });
const margem = { dia: "2026-03-19", hoje: false, retorno: 300, lucro: 36, pedidos: 12, semFrete: 0, margem: 12, antes: 9, diferenca: 3, ads: { dia: 3, antes: 3 }, baixaram: [], subiram: [], produtos: [produto("Tigela", 15, 100), produto("Garfo", 21, 200)] };
const ficha = (nome: string, precoMinimo?: string) => ({ id: nome, nome, titulo: "Já está numa promoção boa", porque: "", regra: "", avisos: [], grupo: "deixar", produto: "Tigela", canal: "full", ...(precoMinimo ? { precoMinimo } : {}) });
const ROTAS: Record<string, object> = {
  "/api/robo/atendimento": { atendimento: { perguntas: 2, conversas: 0, reclamacoes: { abertas: 0, desde: null } } }, "/api/robo/margem": { margem },
  "/api/robo/promocoes": { texto: "Não tem promoção para entrar agora.", fichas: [ficha("Tigela - Full", "O menor preço que deixa 10% é R$ 18,50."), ficha("Tigela - Agências")] },
  "/api/ml/ao-vivo": { dia: "2026-03-20", hoje: { vendas: 100 }, metaDoDia: null }, "/api/ml/account": { user: { seller_reputation: { level_id: "5_green", metrics: {} } } },
};
const estoques = [{ produto: "Tigela", canal: "full", estoque: { unidades: 100, dias: 20, chegando: null }, reposicao: { porDia: 5, aCaminho: 0, emCasa: 900, separado: 0, porDiaEmCasa: 0 } }];
const LEITURA = { campanhas: [], analise: analisarAds([], momentoDe("2026-03-20", 12)), regras: REGRAS_ADS, hoje: "2026-03-20", de: "2026-03-16", ate: "2026-03-20", estoques };
const base = { aba: "dashboard", metas: { liquida: 10, bruta: 15 }, produtos: ["Tigela", "Garfo"], saber: [], ia: true, conversa: [], antes: null };
const lidas = () => rede.mock.calls.map(([u]) => String(u).split("?")[0]).sort();
beforeEach(() => { lerAds.mockReset().mockResolvedValue(LEITURA); rede.mockReset().mockImplementation((u: string) => Promise.resolve(new Response(JSON.stringify(ROTAS[u.split("?")[0]] ?? {}), { status: ROTAS[u.split("?")[0]] ? 200 : 500 }))); });

describe("o dia da loja", () => {
  it("bom dia, o que eu faço agora?", async () => {
    const r = await pensar("bom dia, o que eu faço agora?", base);
    expect(r.texto).toContain("1. Clientes: 2 perguntas esperando resposta.\n2. Margem de ontem: 12,0%, dentro da meta de 10%.\n3. Ads: nenhuma campanha para mexer hoje.");
    expect(r.texto).toContain("Você tem 1 tarefa para hoje.");
    expect(lidas()).toEqual(["/api/robo/atendimento", "/api/robo/margem", "/api/robo/promocoes"]);
  });
  it("cada pergunta lê só o que precisa", async () => {
    for (const [p, rota] of [["quem está esperando resposta?", "/api/robo/atendimento"], ["como está a meta?", "/api/ml/ao-vivo"], ["como está a reputação?", "/api/ml/account"]]) {
      rede.mockClear();
      expect((await pensar(p, base)).perguntarAoDono, p).toBeUndefined();
      expect(lidas(), p).toEqual([rota]);
    }
    rede.mockClear();
    expect((await pensar("quais são as minhas tarefas?", base)).texto).toContain("• Trocar a foto");
    expect((await pensar("chegou uma reclamação, o que eu faço?", base)).texto).toMatch(/^Mostre para o Cauã no mesmo dia/);
    expect(rede).not.toHaveBeenCalled();
    expect(lerAds).not.toHaveBeenCalled();
  });
  it("o que mandar para o Full, com o que o dono já disse do produto", async () => {
    const dito = (pergunta: string, resposta: string) => [{ id: "s", pergunta, resposta, por: "Cauã", em: 1 }];
    expect((await pensar("o que mando pro full?", { ...base, saber: dito("Quando chega compra da tigela?", "A compra chega dia 15.") })).fichas).toMatchObject([{ titulo: "Mande 150 un", avisos: ["O Cauã já falou deste produto: A compra chega dia 15."] }]);
    const linha = await pensar("o que mando pro full?", { ...base, saber: dito("Quais produtos saíram de linha?", "Bule e Tigela.") });
    expect(linha.texto).toContain("Ficaram fora da conta, por decisão do Cauã: Tigela.");
    expect(linha.fichas ?? []).toEqual([]);
    expect(rede).not.toHaveBeenCalled();
    expect((await pensar("por onde eu começo o dia?", { ...base, saber: dito("Quais produtos saíram de linha?", "Bule e Tigela.") })).texto).toContain("5. Estoque: nada acabando e nada para mandar ao Full.");
    expect((await pensar("quanto mando da tigela pro full?", base)).fichas).toMatchObject([{ titulo: "Mande 150 un" }]);
  });
  it("em treinamento, a autonomia muda", async () => {
    expect((await pensar("o que eu posso fazer sozinha?", { ...base, emTreino: true })).texto).toMatch(/^Por enquanto você está em treinamento/);
    expect((await pensar("o que eu posso fazer sozinha?", base)).texto).toMatch(/^Tudo que a regra manda/);
  });
});

describe("respostas que começavam pelo lado errado", () => {
  it("quanto vendeu: a venda primeiro; a margem do produto: a dele primeiro", async () => {
    const t = async (p: string) => (await pensar(p, base)).texto.replace(/\u00a0/g, " ");
    expect(await t("quanto vendemos ontem?")).toMatch(/^Em 19\/03 a loja vendeu R\$ 300,00 em 12 pedidos, com R\$ 36,00 de lucro\. A margem de 19\/03 foi de 12,0%, 3,0 pontos acima dos 7 dias antes\./);
    expect(await t("Como foi ontem?")).toMatch(/^Em 19\/03 a loja vendeu/);
    expect(await t("por que a margem caiu ontem?")).toMatch(/^Não caiu: subiu/);
    expect(await t("qual a margem da tigela ontem?")).toBe("Tigela deixou 15,0% de margem em 19/03, contra 10,0% nos 7 dias antes.\n\nA loja toda ficou em 12,0%.");
  });
  it("preço mínimo: o preço, e não a promoção", async () => {
    expect((await pensar("qual o preço mínimo da tigela?", base)).texto).toBe("• Tigela - Full: O menor preço que deixa 10% é R$ 18,50.\n• Tigela - Agências: Não deu para fazer a conta agora.\n\nEsse é o mínimo para entrar em promoção. Mudar o preço cheio é com o Cauã.");
  });
});
