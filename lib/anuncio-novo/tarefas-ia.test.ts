import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { custoDaPesquisa, ESTIMATIVA_USD } from "@/lib/domain/anuncio/custo-ia";
import { lerFicha } from "@/lib/domain/anuncio/ficha";
import type { Rascunho } from "@/lib/domain/anuncio/rascunho";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** OpenAI e Mercado Livre são de mentira: nada aqui gasta crédito nem lê a conta. */

const responderNoFormato = vi.fn();
const criarImagem = vi.fn();
vi.mock("@/lib/ia/openai", () => ({ responderNoFormato: (...a: unknown[]) => responderNoFormato(...a), criarImagem: (...a: unknown[]) => criarImagem(...a) }));
const ficha = lerFicha([{ id: "MATERIAL", name: "Material", tags: { required: true }, value_type: "string" }]);
const lerCategoria = vi.fn(async (id: string) => ({ id, nome: id === "MLB3" ? "Varais" : "Garrafas", caminho: "Casa › Garrafas", limiteTitulo: 60, maxFotos: 12, aceitaAnuncio: id !== "MLB1", ficha }));
const sugerirCategorias = vi.fn(async (_q: string) => [{ id: "MLB1", nome: "Casa", dominio: "" }, { id: "MLB2", nome: "Garrafas", dominio: "" }]);
vi.mock("@/lib/ml/categorias", () => ({ lerCategoria: (id: string) => lerCategoria(id), sugerirCategorias: (q: string) => sugerirCategorias(q) }));

const { buscarImagem, buscarRascunho, criarRascunho, guardarFoto, gravarMudancas } = await import("./banco");
const { escreverAnuncio, falhou, gerarImagem, lerFotos, lerRefazer, pesquisarFicha } = await import("./tarefas-ia");

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 4, 176, 0, 0, 6, 0, 8, 2, 0]);
const uso = { input_tokens: 1_000_000, output_tokens: 0 }; // 2 dólares de texto: fácil de conferir
const POR = "equipe@x.com";
let banco = bancoDeMemoria({});
const antes = { ...process.env };

async function comFoto(inicial: Record<string, unknown> = { produto: { nome: "Garrafa Térmica 500ml" } }) {
  const r = await criarRascunho(banco.db, inicial, POR, 1);
  await guardarFoto(banco.db, r, { bytes: PNG, imagem: { mime: "image/png", largura: 1200, altura: 1536 }, por: POR, agora: 2 });
  return (await buscarRascunho(banco.db, r.id)) as Rascunho;
}
const gasto = async () => { const s = await banco.db.collection("ia_config").get(); return s.docs.filter((d) => d.id.startsWith("uso_")).reduce((t, d) => t + Number(d.data().usd ?? 0), 0); };

beforeEach(() => { banco = bancoDeMemoria({}); sugerirCategorias.mockClear(); process.env.OPENAI_API_KEY = "sk-teste"; process.env.SENHAS_COFRE_CHAVE = "teste"; responderNoFormato.mockReset(); criarImagem.mockReset(); lerCategoria.mockClear(); });
afterEach(() => { process.env = { ...antes }; });

describe("pesquisar a ficha", () => {
  const PAGINA = "https://loja.com.br/garrafa", inicial = { produto: { nome: "Garrafa" }, categoria: { id: "MLB2", nome: "Garrafas" } };
  it("guarda o que achou com a página, e soma a pesquisa no gasto do mês", async () => {
    const r = await criarRascunho(banco.db, inicial, POR, 1);
    responderNoFormato.mockResolvedValue({ ok: true, json: { dados: [{ campo: "Material", valor: "Inox", produto: "parecido", link: PAGINA }] }, usage: uso, buscas: 4, paginas: [PAGINA] });
    const saida = (await pesquisarFicha(banco.db, r.id, POR)) as Rascunho;
    expect(responderNoFormato.mock.calls[0][0]).toMatchObject({ nome: "pesquisa", pesquisar: true, fotos: [] });
    expect(saida.dados[0]).toMatchObject({ atributo: "MATERIAL", valor: "Inox", situacao: "a_confirmar", origem: "internet", link: PAGINA });
    expect((await buscarRascunho(banco.db, r.id))?.categoria).toMatchObject({ pesquisada: "Garrafa" });
    expect(await gasto()).toBeCloseTo(custoDaPesquisa(uso, 4));
  });
  it("sem busca de verdade não guarda nada, e sem categoria nem pergunta", async () => {
    const r = await criarRascunho(banco.db, inicial, POR, 1), semCategoria = await criarRascunho(banco.db, { produto: { nome: "Garrafa" } }, POR, 1);
    responderNoFormato.mockResolvedValue({ ok: true, json: { dados: [{ campo: "Material", valor: "Inox", produto: "parecido", link: PAGINA }] }, usage: uso, buscas: 0, paginas: [] });
    expect(await pesquisarFicha(banco.db, r.id, POR)).toMatchObject({ codigo: "sem_pesquisa" });
    expect((await buscarRascunho(banco.db, r.id))?.dados).toEqual([]);
    expect(await pesquisarFicha(banco.db, semCategoria.id, POR)).toMatchObject({ codigo: "sem_categoria" });
    expect(responderNoFormato).toHaveBeenCalledTimes(1);
  });
});

describe("ler as fotos", () => {
  const leitura = { nome: "Garrafa Inox", marca: "Marca", descricaoVisual: "Garrafa cinza.", cores: ["cinza"], estilo: "limpo", buscaDeCategoria: "garrafa térmica", dados: [{ nome: "Material", valor: "Inox", origem: "foto" }], acompanha: ["1x Garrafa"] };

  /** O que a IA responde em cada pedido: qual é a categoria, e o que ela viu nas fotos. */
  const responder = (escolha: unknown, lido: unknown = leitura) => responderNoFormato.mockImplementation(async (e: { nome: string }) => (e.nome === "categoria" ? escolha : { ok: true, json: lido, usage: uso }));
  const pedidos = (nome: string) => responderNoFormato.mock.calls.map((c) => c[0] as { nome: string; pedido: string; fotos: unknown[] }).filter((c) => c.nome === nome);

  it("preenche o que estava vazio, escolhe a categoria e soma o gasto", async () => {
    const r = await comFoto();
    responder({ ok: true, json: { id: "MLB2", busca: "garrafa térmica" }, usage: uso });
    const saida = (await lerFotos(banco.db, r.id, POR)) as Rascunho;
    expect(saida.produto).toMatchObject({ nome: "Garrafa Térmica 500ml", marca: "Marca", descricaoVisual: "Garrafa cinza." });
    expect(saida.categoria).toMatchObject({ id: "MLB2", sugerida: true });
    expect(saida.dados[0]).toMatchObject({ atributo: "MATERIAL", situacao: "a_confirmar" });
    expect([saida.acompanha, saida.acompanhaSugerido]).toEqual([[], ["1x Garrafa"]]);
    expect(await gasto()).toBe(4); // escolher a categoria e ler as fotos
  });
  it("a IA olha a foto e escolhe entre as que o ML sugeriu, antes de ler a ficha", async () => {
    sugerirCategorias.mockResolvedValueOnce([{ id: "MLB4", nome: "Manuais", dominio: "Cortinas" }, { id: "MLB3", nome: "Varais", dominio: "Varais" }]);
    const r = await comFoto({ produto: { nome: "Varal de Janela" } });
    responder({ ok: true, json: { id: "MLB3", busca: "varal de roupa" }, usage: uso });
    expect(((await lerFotos(banco.db, r.id, POR)) as Rascunho).categoria).toMatchObject({ id: "MLB3", nome: "Varais" });
    expect(pedidos("categoria")).toHaveLength(1);
    expect(pedidos("categoria")[0]).toMatchObject({ pedido: expect.stringContaining("MLB4 | Manuais | Cortinas"), fotos: [expect.anything()] });
    expect(pedidos("leitura")[0].pedido).toContain("MATERIAL"); // já leu nos campos da categoria certa
  });
  it("nenhuma serve: procura de novo do jeito que a IA disse", async () => {
    sugerirCategorias.mockResolvedValueOnce([{ id: "MLB4", nome: "Manuais", dominio: "Cortinas" }, { id: "MLB5", nome: "Outros", dominio: "Decoração" }]).mockResolvedValueOnce([{ id: "MLB3", nome: "Varais", dominio: "Varais" }]);
    const r = await comFoto({ produto: { nome: "Varal de Janela" } });
    responder({ ok: true, json: { id: "", busca: "varal de roupa" }, usage: uso });
    expect(((await lerFotos(banco.db, r.id, POR)) as Rascunho).categoria?.id).toBe("MLB3");
    expect(sugerirCategorias).toHaveBeenLastCalledWith("varal de roupa");
  });
  it("uma sugestão só não gasta pergunta", async () => {
    sugerirCategorias.mockResolvedValueOnce([{ id: "MLB3", nome: "Varais", dominio: "Varais" }]);
    const r = await comFoto({ produto: { nome: "Varal" } });
    responder(null);
    expect(((await lerFotos(banco.db, r.id, POR)) as Rascunho).categoria).toMatchObject({ id: "MLB3", sugerida: true });
    expect(pedidos("categoria")).toHaveLength(0);
  });
  it("se a escolha falhar, fica a primeira que aceita anúncio, e a leitura segue", async () => {
    const r = await comFoto();
    responder({ ok: false, erro: { codigo: "ocupada", texto: "Ocupada." } });
    expect(await lerFotos(banco.db, r.id, POR)).toMatchObject({ categoria: { id: "MLB2" }, produto: { marca: "Marca" } }); // MLB1 é só um degrau
    expect(await gasto()).toBe(2);
  });
  it("sem nome, lê a foto primeiro e depois escolhe a categoria com o que viu", async () => {
    const r = await comFoto({});
    responder({ ok: true, json: { id: "MLB2", busca: "" }, usage: uso });
    expect(((await lerFotos(banco.db, r.id, POR)) as Rascunho).categoria?.id).toBe("MLB2");
    expect(responderNoFormato.mock.calls.map((c) => c[0].nome)).toEqual(["leitura", "categoria"]);
    expect(pedidos("categoria")[0].pedido).toContain("Nome: Garrafa Inox");
  });
  it("categoria já escolhida não se discute: nem pergunta, nem troca", async () => {
    const r = await comFoto({ produto: { nome: "Garrafa" }, categoria: { id: "MLB9", nome: "Minha", caminho: "", limiteTitulo: 60 } });
    responder({ ok: true, json: { id: "MLB2", busca: "" }, usage: uso });
    expect(((await lerFotos(banco.db, r.id, POR)) as Rascunho).categoria).toEqual({ id: "MLB9", nome: "Minha", caminho: "", limiteTitulo: 60 });
    expect(pedidos("categoria")).toHaveLength(0);
  });
  it("o que a pessoa escreveu enquanto a IA pensava continua", async () => {
    const r = await comFoto();
    responderNoFormato.mockImplementation(async () => {
      await gravarMudancas(banco.db, r.id, [{ caminho: ["dados"], valor: [{ id: "m", nome: "Material", valor: "Alumínio", situacao: "confirmado", origem: "pessoa" }] }], "outra@x.com", 50);
      return { ok: true, json: leitura, usage: uso };
    });
    expect(((await lerFotos(banco.db, r.id, POR)) as Rascunho).dados).toMatchObject([{ valor: "Alumínio", situacao: "confirmado", atributo: "MATERIAL" }]);
  });
  it("sem foto ou sem chave não chama a OpenAI", async () => {
    const vazio = await criarRascunho(banco.db, {}, POR, 1);
    expect(await lerFotos(banco.db, vazio.id, POR)).toMatchObject({ codigo: "sem_foto" });
    delete process.env.OPENAI_API_KEY;
    expect(await lerFotos(banco.db, (await comFoto()).id, POR)).toMatchObject({ codigo: "sem_chave" });
    expect(responderNoFormato).not.toHaveBeenCalled();
  });
});

describe("escrever", () => {
  const escrito = { titulos: ["Garrafa Térmica Inox 500ml"], palavras: ["squeeze"], descricao: { abertura: "Água gelada", beneficios: ["a – b"] }, estrategia: { conceito: "x" }, imagens: [{ n: 2, titulo: "ÁGUA" }] };
  it("grava os textos; refazer uma parte deixa o resto quieto", async () => {
    const r = await comFoto();
    responderNoFormato.mockResolvedValueOnce({ ok: true, json: escrito, usage: uso });
    expect(await escreverAnuncio(banco.db, r.id, POR)).toMatchObject({ titulo: "Garrafa Térmica Inox 500ml", descricao: { abertura: "Água gelada" }, imagens: { 2: { roteiro: { titulo: "ÁGUA" } } } });
    responderNoFormato.mockResolvedValueOnce({ ok: true, json: { titulos: ["Squeeze Térmica Inox 500ml"], descricao: { abertura: "não era pra vir" } }, usage: uso });
    const saida = await escreverAnuncio(banco.db, r.id, POR, lerRefazer({ parte: "titulos", pedido: "use squeeze" }));
    expect(saida).toMatchObject({ titulo: "Squeeze Térmica Inox 500ml", descricao: { abertura: "Água gelada" } });
    expect(responderNoFormato.mock.calls[1][0].pedido).toContain("use squeeze");
  });
  it("resposta cobrada que não serviu também soma, e nada muda no rascunho", async () => {
    const r = await comFoto();
    responderNoFormato.mockResolvedValue({ ok: false, erro: { codigo: "bloqueada", texto: "Recusou." }, usage: uso });
    expect(await escreverAnuncio(banco.db, r.id, POR)).toEqual({ codigo: "bloqueada", falha: "Recusou." });
    expect(await gasto()).toBe(2);
    expect((await buscarRascunho(banco.db, r.id))?.atualizadoEm).toBe(2);
  });
  it("nunca manda custo, margem ou preço pra fora", async () => {
    const r = await comFoto({ produto: { nome: "Garrafa" }, preco: { venda: 98.76, desconto: 13, tipo: "gold_pro" }, skus: { full: "SKU-SECRETO" } });
    responderNoFormato.mockResolvedValue({ ok: true, json: escrito, usage: uso });
    await escreverAnuncio(banco.db, r.id, POR);
    expect(responderNoFormato.mock.calls[0][0].pedido).not.toMatch(/98[.,]76|SKU-SECRETO|equipe@x/);
  });
  it("lerRefazer só aceita o que existe", () => {
    expect(lerRefazer({ parte: "preco" })).toBeUndefined();
    expect(lerRefazer({ parte: "imagens", imagem: 9 })).toEqual({ parte: "imagens" });
    expect(lerRefazer({ parte: "imagens", imagem: 3 })).toEqual({ parte: "imagens", imagem: 3 });
  });
});

describe("gerar imagem", () => {
  const conferida = { ok: true, json: { textoLido: [], produtoIgual: false, diferencas: ["tampa azul"], defeitos: [] }, usage: uso };

  it("gera da foto real, guarda escolhida e confere com a foto", async () => {
    const r = await comFoto();
    criarImagem.mockResolvedValue({ ok: true, bytes: PNG, usage: null });
    responderNoFormato.mockResolvedValue(conferida);
    const saida = (await gerarImagem(banco.db, r.id, 1, POR)) as { versao: string };
    expect(criarImagem.mock.calls[0][0].fotos).toHaveLength(1);
    expect(criarImagem.mock.calls[0][0].prompt).toContain("Fundo branco puro");
    const slot = (await buscarRascunho(banco.db, r.id))!.imagens[1];
    expect(slot).toMatchObject({ escolhida: saida.versao, trabalho: null, versoes: [{ origem: "gerada", conferencia: { produtoIgual: false } }] });
    expect((await buscarImagem(banco.db, saida.versao))?.bytes).toEqual(PNG);
    expect(await gasto()).toBeCloseTo(2 + ESTIMATIVA_USD.imagem, 5);
  });
  it("ajuste manda a versão atual primeiro e a foto real depois", async () => {
    const r = await comFoto(), ATUAL = Buffer.concat([PNG, Buffer.from([7])]);
    criarImagem.mockResolvedValueOnce({ ok: true, bytes: ATUAL, usage: null }).mockResolvedValueOnce({ ok: true, bytes: PNG, usage: null });
    responderNoFormato.mockResolvedValue(conferida);
    expect(await gerarImagem(banco.db, r.id, 2, POR, "fundo azul")).toMatchObject({ codigo: "sem_imagem" });
    await gerarImagem(banco.db, r.id, 2, POR);
    await gerarImagem(banco.db, r.id, 2, POR, "fundo azul");
    const { fotos, prompt } = criarImagem.mock.calls[1][0];
    expect(fotos.map((f: { bytes: Buffer }) => f.bytes.length)).toEqual([ATUAL.length, PNG.length]);
    expect(prompt).toContain("fundo azul");
    expect((await buscarRascunho(banco.db, r.id))!.imagens[2].versoes).toHaveLength(2);
  });
  it("toda falha libera a posição e deixa o motivo escrito", async () => {
    const r = await comFoto();
    const motivo = async () => (await buscarRascunho(banco.db, r.id))!.imagens[3].trabalho?.erro;
    criarImagem.mockResolvedValueOnce({ ok: false, erro: { codigo: "credito", texto: "Acabou o crédito." } });
    expect(falhou(await gerarImagem(banco.db, r.id, 3, POR))).toBe(true);
    expect(await motivo()).toBe("Acabou o crédito.");
    criarImagem.mockRejectedValueOnce(new Error("caiu"));
    await gerarImagem(banco.db, r.id, 3, POR);
    expect(await motivo()).toBe("Não consegui gerar esta imagem. Tente de novo.");
    criarImagem.mockResolvedValueOnce({ ok: true, bytes: Buffer.from("texto"), usage: null });
    expect(await gerarImagem(banco.db, r.id, 3, POR)).toMatchObject({ codigo: "resposta_vazia" });
  });
  it("se a conferência falhar, a imagem continua valendo", async () => {
    const r = await comFoto();
    criarImagem.mockResolvedValue({ ok: true, bytes: PNG, usage: null });
    responderNoFormato.mockRejectedValue(new Error("caiu"));
    expect(await gerarImagem(banco.db, r.id, 1, POR)).toHaveProperty("versao");
  });
  it("dois cliques na mesma imagem pagam uma vez só", async () => {
    const r = await comFoto();
    let soltar = () => {};
    criarImagem.mockImplementation(() => new Promise((ok) => { soltar = () => ok({ ok: true, bytes: PNG, usage: null }); }));
    responderNoFormato.mockResolvedValue(conferida);
    const primeiro = gerarImagem(banco.db, r.id, 1, POR);
    await vi.waitFor(() => expect(criarImagem).toHaveBeenCalledTimes(1));
    expect(await gerarImagem(banco.db, r.id, 1, POR)).toEqual({ recusa: "trabalhando" });
    soltar();
    await primeiro;
    expect(criarImagem).toHaveBeenCalledTimes(1);
  });
});
