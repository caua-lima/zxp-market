import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { semDados } from "@/lib/domain/anuncio/achar-dados";
import { lerFicha } from "@/lib/domain/anuncio/ficha";
import { aplicarMudancas, lerRascunho, type Rascunho } from "@/lib/domain/anuncio/rascunho";

/** Servidor, fotos e programa são de mentira. O que se testa é o caminho entre eles. */
const responder = vi.fn(), ligado = vi.fn(() => true);
vi.mock("./programa", () => ({ programa: { responder: (p: unknown) => responder(p), ligado: () => ligado() } }));
vi.mock("./fotos", () => ({ fotoEmTexto: async (id: string) => `data:image/jpeg;base64,${id}` }));
const daChave = vi.fn(), salvarNoServidor = vi.fn(), colarDados = vi.fn();
class FalhaDaApi extends Error { constructor(texto: string, readonly status: number, readonly codigo: string, readonly corpo = {}) { super(texto); } }
const ficha = lerFicha([{ id: "MATERIAL", name: "Material", tags: { required: true }, value_type: "string" }]);
vi.mock("./api", () => ({
  FalhaDaApi,
  api: {
    ia: (...a: unknown[]) => daChave(...a), salvar: (...a: unknown[]) => salvarNoServidor(...a), noAr: { colarDados: (...a: unknown[]) => colarDados(...a) },
    categoria: async (id: string) => ({ id, nome: "Varais", caminho: "Casa › Varais", limiteTitulo: 60, aceitaAnuncio: true, ficha }),
    buscarCategorias: async () => [{ id: "MLB1", nome: "Cortinas", dominio: "" }, { id: "MLB2", nome: "Varais", dominio: "" }],
  },
}));
const { abrirOficina, fecharOficina } = await import("./oficina");
const { peloPlano } = await import("./plano");

const LEITURA = { nome: "Varal", marca: "Marca X", descricaoVisual: "Varal branco.", cores: ["branco"], estilo: "limpo", buscaDeCategoria: "varal", dados: [{ nome: "Material", valor: "Alumínio", origem: "foto" }], acompanha: [] };
const ESCRITO = { titulos: ["Varal De Janela Alumínio"], palavras: ["varal"], descricao: { abertura: "Seca rápido", beneficios: ["a – b"] }, estrategia: { conceito: "x" }, imagens: [{ n: 2, titulo: "SECA" }] };
const noPlano = (json: unknown, extra: object = {}) => ({ json, buscas: 0, paginas: [], ...extra });
const PODE = { preco: true, publicar: true };
let servidor: Rascunho;

beforeEach(() => {
  servidor = aplicarMudancas(lerRascunho("r1", {}), { campos: { nome: "Varal de Janela" } }, PODE);
  servidor = { ...servidor, fotos: ["f1", "f2", "f3", "f4", "f5"].map((id) => ({ id })) as Rascunho["fotos"], fotoPrincipal: "f2" };
  responder.mockReset(); daChave.mockReset(); colarDados.mockReset(); ligado.mockReturnValue(true);
  salvarNoServidor.mockReset().mockImplementation(async (_id: string, m: Record<string, unknown>) => (servidor = { ...aplicarMudancas(servidor, m, PODE), rev: servidor.rev + 1 }));
});
afterEach(() => fecharOficina("r1"));
const parar = (o: ReturnType<typeof abrirOficina>) => vi.waitFor(() => { expect(o.textos.ler()).toEqual({ rodando: [], esperando: [] }); expect(o.salvador.ler().situacao).toBe("salvo"); });

describe("textos pelo plano do ChatGPT", () => {
  it("lê as fotos, escolhe a categoria e guarda, sem encostar na chave", async () => {
    responder.mockImplementation(async (p: { nome: string }) => noPlano(p.nome === "categoria" ? { id: "MLB2", busca: "varal" } : LEITURA));
    const o = abrirOficina(servidor, PODE);
    o.lerFotos();
    await parar(o);
    expect(servidor.produto).toMatchObject({ nome: "Varal de Janela", marca: "Marca X", descricaoVisual: "Varal branco." });
    expect(servidor.categoria).toMatchObject({ id: "MLB2", sugerida: true });
    expect(servidor.dados[0]).toMatchObject({ atributo: "MATERIAL", valor: "Alumínio", situacao: "a_confirmar" });
    expect(responder.mock.calls.map(([p]) => [p.nome, p.fotos.map((f: string) => f.slice(-2))])).toEqual([["categoria", ["f2"]], ["leitura", ["f2", "f1", "f3", "f4"]]]);
    expect(daChave).not.toHaveBeenCalled();
  });

  it("o que a pessoa digitou enquanto o ChatGPT pensava continua", async () => {
    const o = abrirOficina(servidor, PODE);
    responder.mockImplementation(async (p: { nome: string }) => {
      if (p.nome === "categoria") return noPlano({ id: "MLB2", busca: "" });
      o.salvador.mudar({ campos: { marca: "A minha" } });
      return noPlano(LEITURA);
    });
    o.lerFotos();
    await parar(o);
    expect(servidor.produto).toMatchObject({ marca: "A minha", descricaoVisual: "Varal branco." });
  });

  it("escreve tudo; refazer uma parte deixa o resto quieto", async () => {
    responder.mockResolvedValueOnce(noPlano(ESCRITO));
    const o = abrirOficina(servidor, PODE);
    o.escrever();
    await parar(o);
    expect(servidor).toMatchObject({ titulo: "Varal De Janela Alumínio", descricao: { abertura: "Seca rápido" }, imagens: { 2: { roteiro: { titulo: "SECA" } } } });
    responder.mockResolvedValueOnce(noPlano({ titulos: ["Varal Suspenso Alumínio"], descricao: { abertura: "não era pra vir" } }));
    o.escrever({ parte: "titulos", pedido: "use suspenso" });
    await parar(o);
    expect(servidor).toMatchObject({ titulo: "Varal Suspenso Alumínio", descricao: { abertura: "Seca rápido" } });
    expect(responder.mock.calls[1][0]).toMatchObject({ esforco: "low", pedido: expect.stringContaining("use suspenso") });
  });

  it("limite do plano vira aviso na tela e não passa pra chave paga", async () => {
    responder.mockResolvedValue({ codigo: "limite_do_plano", falha: "Chegou no limite." });
    const o = abrirOficina(servidor, PODE);
    o.escrever();
    await parar(o);
    expect(o.andamento.ler().falhas.escrever).toEqual({ codigo: "limite_do_plano", texto: "Chegou no limite." });
    expect(daChave).not.toHaveBeenCalled();
    expect(servidor.titulo).toBe("");
  });

  it("sem o programa, continua pela chave como sempre", async () => {
    ligado.mockReturnValue(false);
    daChave.mockImplementation(async () => (servidor = { ...servidor, titulo: "Pela chave", rev: servidor.rev + 1 }));
    const o = abrirOficina(servidor, PODE);
    o.escrever();
    await parar(o);
    expect(o.salvador.ler().anuncio.titulo).toBe("Pela chave");
    expect(responder).not.toHaveBeenCalled();
  });

  it("custo e preço não vão no pedido", async () => {
    const comPreco = { ...servidor, preco: { ...servidor.preco, custo: 1234.56, venda: 9876.54 } } as Rascunho;
    responder.mockResolvedValue(noPlano(ESCRITO));
    await peloPlano.escrever(() => comPreco);
    expect(JSON.stringify(responder.mock.calls[0][0])).not.toMatch(/1234|9876/);
  });
});

describe("pesquisa da ficha pelo plano", () => {
  const PAGINA = "https://loja.com.br/varal", achou = (valor: string) => noPlano({ dados: [{ campo: "Material", valor, produto: "parecido", link: PAGINA }] }, { buscas: 3, paginas: [PAGINA] });
  const comCategoria = () => (servidor = aplicarMudancas(servidor, { categoria: { id: "MLB2", nome: "Varais" } }, PODE));
  it("preenche o que ficou em branco com a página, esperando o sim, sem encostar na chave", async () => {
    comCategoria();
    responder.mockResolvedValue(achou("Alumínio"));
    const o = abrirOficina(servidor, PODE);
    o.pesquisar();
    await parar(o);
    expect(responder.mock.calls[0][0]).toMatchObject({ nome: "pesquisa", pesquisar: true, fotos: [], pedido: expect.stringContaining("- Material") });
    expect(servidor.dados).toEqual([expect.objectContaining({ atributo: "MATERIAL", valor: "Alumínio", situacao: "a_confirmar", origem: "internet", link: PAGINA, aproximado: true })]);
    expect(servidor.categoria).toMatchObject({ id: "MLB2", pesquisada: "Varal de Janela" });
    expect(daChave).not.toHaveBeenCalled();
  });
  it("não achou nada: fica anotado que já pesquisou, e a ficha continua em branco", async () => {
    comCategoria();
    responder.mockResolvedValue(noPlano({ dados: [] }, { buscas: 3, paginas: [PAGINA] }));
    const o = abrirOficina(servidor, PODE);
    o.pesquisar();
    await parar(o);
    expect(servidor).toMatchObject({ dados: [], categoria: { pesquisada: "Varal de Janela" } });
  });
  it("respondeu de memória, ou o produto mudou no meio: não vale", async () => {
    comCategoria();
    const o = abrirOficina(servidor, PODE);
    responder.mockResolvedValueOnce(noPlano({ dados: [{ campo: "Material", valor: "Aço", produto: "parecido", link: PAGINA }] }));
    o.pesquisar();
    await vi.waitFor(() => expect(o.andamento.ler().falhas.pesquisar?.codigo).toBe("sem_pesquisa"));
    responder.mockImplementationOnce(async () => { o.salvador.mudar({ campos: { nome: "Coador de Café" } }); return achou("Alumínio"); });
    o.pesquisar();
    await vi.waitFor(() => expect(o.andamento.ler().falhas.pesquisar?.codigo).toBe("mudou"));
    expect(o.salvador.ler().anuncio.dados).toEqual([]);
  });
});

describe("pesquisa pelo plano", () => {
  const e = { titulo: "Coador", texto: "- Altura: [CONFIRMAR]", dados: semDados(1, "", 1) };
  it("manda pro servidor a resposta com as páginas que o ChatGPT abriu", async () => {
    responder.mockResolvedValue(noPlano({ dados: [] }, { buscas: 2, paginas: ["https://loja.com.br/a"] }));
    colarDados.mockResolvedValue("guardado");
    expect(await peloPlano.pesquisar(e)).toBe("guardado");
    expect(responder.mock.calls[0][0]).toMatchObject({ nome: "pesquisa", pesquisar: true, fotos: [], pedido: expect.stringContaining("1. Altura") });
    expect(colarDados).toHaveBeenCalledWith(e.texto, { dados: [] }, ["https://loja.com.br/a"]);
  });
  it("respondeu de memória, sem pesquisar: não vale", async () => {
    responder.mockResolvedValue(noPlano({ dados: [] }));
    await expect(peloPlano.pesquisar(e)).rejects.toMatchObject({ codigo: "sem_pesquisa" });
    expect(colarDados).not.toHaveBeenCalled();
  });
});
