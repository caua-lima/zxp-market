import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGRA_DA_BUSCA, type DadosDaDescricao } from "@/lib/domain/anuncio/achar-dados";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** A OpenAI é de mentira: nada aqui gasta crédito. */
const responderNoFormato = vi.fn();
vi.mock("@/lib/ia/openai", () => ({ responderNoFormato: (...a: unknown[]) => responderNoFormato(...a), criarImagem: vi.fn() }));

const { dadosGuardados, guardarDados } = await import("@/lib/ml/dados-que-faltam");
const { colarDados, pesquisarDados } = await import("./pesquisar-dados");
const { falhou } = await import("./tarefas-ia");

const TEXTO = "- Material: [CONFIRMAR: material]\n- Altura: [CONFIRMAR: medida]\n- Peso: [CONFIRMAR: peso]";
const E = { titulo: "Coador De Café Inox 104", texto: TEXTO, por: "dono@x.com" };
const PAGINA = "https://loja.com.br/coador", uso = { input_tokens: 10_000, output_tokens: 1_000 };
const item = (campo: number, valor: string, link = PAGINA) => ({ campo, valor, produto: "parecido", link });
const responder = (dados: unknown[], extra: object = {}) => responderNoFormato.mockResolvedValue({ ok: true, json: { dados }, usage: uso, buscas: 3, paginas: [PAGINA], ...extra });
const valores = (d: unknown) => (d as DadosDaDescricao).dados.map((x) => (x ? `${x.origem}: ${x.valor}` : null));
const doML: DadosDaDescricao = { em: Date.now(), por: "", dados: [{ valor: "Aço inoxidável", origem: "ficha", aproximado: false, fonte: "Anúncio" }, null, { valor: "350 g com a embalagem", origem: "pacote", aproximado: true, fonte: "Pacote" }], fontes: [{ origem: "ficha", nome: "Anúncio", atributos: [{ nome: "Material", valor: "Aço inoxidável" }] }], vistos: [], pesquisado: 0, regra: REGRA_DA_BUSCA };
let banco = bancoDeMemoria({});
const gasto = async () => (await banco.db.collection("ia_config").get()).docs.filter((d) => d.id.startsWith("uso_")).reduce((t, d) => t + Number(d.data().usd ?? 0), 0);
const antes = { ...process.env };

beforeEach(() => { banco = bancoDeMemoria({}); responderNoFormato.mockReset(); process.env.OPENAI_API_KEY = "sk-teste"; process.env.SENHAS_COFRE_CHAVE = "teste"; });
afterEach(() => { process.env = { ...antes }; });

describe("a IA pesquisa o que o ML não tem", () => {
  it("completa sem trocar o que é do próprio produto, guarda e soma o gasto", async () => {
    await guardarDados(banco.db, TEXTO, doML);
    responder([item(1, "Plástico"), item(2, "9,5 cm"), item(3, "80 g", "https://inventado.com.br/x")]);
    const d = await pesquisarDados(banco.db, E);
    expect(valores(d)).toEqual(["ficha: Aço inoxidável", "internet: 9,5 cm", "pacote: 350 g com a embalagem"]);
    expect((d as DadosDaDescricao).pesquisado).toBeGreaterThan(0);
    expect(await dadosGuardados(banco.db, TEXTO)).toEqual(d);
    expect(await gasto()).toBeCloseTo(0.06, 6); // 0,03 de texto e três buscas
    const pedido = responderNoFormato.mock.calls[0][0] as { pedido: string; pesquisar: boolean };
    expect(pedido.pesquisar).toBe(true);
    expect(pedido.pedido).toContain("O QUE FALTA\n2. Altura\n3. Peso\n");
  });
  it("com tudo preenchido não gasta nada", async () => {
    await guardarDados(banco.db, "- Altura: [CONFIRMAR]", { ...doML, dados: [doML.dados[0]] });
    expect(valores(await pesquisarDados(banco.db, { ...E, texto: "- Altura: [CONFIRMAR]" }))).toEqual(["ficha: Aço inoxidável"]);
    expect(responderNoFormato).not.toHaveBeenCalled();
  });
  it("sem chave, sem pesquisa ou com erro, diz o que houve e não guarda", async () => {
    responder([item(2, "9,5 cm")], { buscas: 0, paginas: [] });
    expect(await pesquisarDados(banco.db, E)).toMatchObject({ codigo: "sem_pesquisa" });
    responderNoFormato.mockResolvedValue({ ok: false, erro: { codigo: "credito", texto: "Acabou o crédito.", repetir: false } });
    expect(falhou(await pesquisarDados(banco.db, E))).toBe(true);
    delete process.env.OPENAI_API_KEY;
    expect(await pesquisarDados(banco.db, E)).toMatchObject({ codigo: "sem_chave" });
    expect(await dadosGuardados(banco.db, TEXTO)).toBeNull();
  });
});

describe("a resposta colada do ChatGPT", () => {
  it("entra junto com o que já havia; sem nenhum dado com página, avisa", async () => {
    await guardarDados(banco.db, TEXTO, doML);
    expect(await colarDados(banco.db, { ...E, resposta: { dados: [item(2, "Não encontrado"), item(3, "80 g", "")] } })).toBeNull();
    const d = await colarDados(banco.db, { ...E, resposta: { dados: [item(3, "80 g")] } });
    expect(valores(d)).toEqual(["ficha: Aço inoxidável", null, "internet: 80 g"]);
    expect(valores(await dadosGuardados(banco.db, TEXTO))).toEqual(valores(d));
    expect(await gasto()).toBe(0);
  });
  it("pelo programa, só vale link de página que o ChatGPT abriu, e 'não achei' fica guardado", async () => {
    await guardarDados(banco.db, TEXTO, doML);
    const d = await colarDados(banco.db, { ...E, paginas: [PAGINA], resposta: { dados: [item(2, "9,5 cm", "https://inventado.com.br/x")] } });
    expect(valores(d)).toEqual(["ficha: Aço inoxidável", null, "pacote: 350 g com a embalagem"]);
    expect(d?.pesquisado).toBeGreaterThan(0);
    expect(await dadosGuardados(banco.db, TEXTO)).toEqual(d);
    expect(valores(await colarDados(banco.db, { ...E, paginas: [PAGINA], resposta: { dados: [item(2, "9,5 cm")] } }))[1]).toBe("internet: 9,5 cm");
    expect(await gasto()).toBe(0);
  });
});
