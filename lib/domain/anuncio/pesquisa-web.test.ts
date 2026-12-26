import { describe, expect, it } from "vitest";
import type { DadoAchado, FonteDeDados } from "./achar-dados";
import { perguntasDasLacunas } from "./dados-que-faltam";
import { lacunasDaDescricao } from "./descricao";
import { lerRespostaColada, pedidoParaColar } from "./esquema";
import { ESQUEMA_DA_PESQUISA, faltaPesquisar, lerPesquisa, marcaDaFicha, pedidoDaPesquisa } from "./pesquisa-web";

const TEXTO = "Varal prático.\n\n- Dimensões abertas: aprox. [CONFIRMAR: largura x profundidade]\n- Material: [CONFIRMAR: material]\n- Peso: [CONFIRMAR: peso do produto]";
const perguntas = perguntasDasLacunas(lacunasDaDescricao(TEXTO));
const ficha = (atributos: Record<string, string>): FonteDeDados => ({ origem: "ficha", nome: "Anúncio", atributos: Object.entries(atributos).map(([nome, valor]) => ({ nome, valor })) });
const achado = (valor: string, origem: DadoAchado["origem"]): DadoAchado => ({ valor, origem, aproximado: origem === "pacote", fonte: "" });
const item = (campo: unknown, valor: string, link = "https://loja.com.br/varal", produto = "parecido") => ({ campo, valor, produto, link });

describe("o pedido da pesquisa", () => {
  const dados = { dados: [null, achado("Alumínio", "ficha"), achado("900 g com a embalagem", "pacote")], fontes: [ficha({ Marca: "Lar & Cia", SKU: "VRL-01", "Quantidade de hastes": "5" }), { ...ficha({ Peso: "2 kg" }), origem: "parecidos" as const }] };
  it("pede só o que falta, com o número que volta na resposta", () => {
    expect(faltaPesquisar(perguntas, dados.dados)).toEqual([0, 2]);
    const p = pedidoDaPesquisa({ titulo: "Varal de Janela 5 Varetas", texto: TEXTO, perguntas, dados });
    expect(p).toContain("O QUE FALTA\n1. Dimensões abertas (largura x profundidade)\n3. Peso do produto\n");
    expect(p).toContain("- Marca: Lar & Cia\n- Quantidade de hastes: 5");
    // Código interno da loja e ficha de outro produto ficam de fora.
    expect(p).not.toContain("VRL-01");
    expect(p).not.toContain("2 kg");
  });
  it("sem nada lido antes, pede tudo", () => {
    expect(pedidoDaPesquisa({ titulo: "Varal", texto: TEXTO, perguntas, dados: null })).toContain("1. Dimensões abertas (largura x profundidade)\n2. Material\n3. Peso do produto");
  });
  it("o exemplo que vai pro ChatGPT não vira resposta se voltar igual", () => {
    expect(lerPesquisa(lerRespostaColada(pedidoParaColar("x", ESQUEMA_DA_PESQUISA)), { perguntas, marca: "" })).toEqual([null, null, null]);
  });
});

describe("a resposta da pesquisa", () => {
  it("entra com o site e o link, como aproximado", () => {
    expect(lerPesquisa({ dados: [item(1, "aprox. 73 x 49 cm."), item("Material", "Alumínio")] }, { perguntas, marca: "" })).toEqual([
      { valor: "73 x 49 cm", origem: "internet", aproximado: true, fonte: "loja.com.br", link: "https://loja.com.br/varal" },
      { valor: "Alumínio", origem: "internet", aproximado: true, fonte: "loja.com.br", link: "https://loja.com.br/varal" }, null,
    ]);
  });
  it("valor sem página, sem número ou \"não encontrado\" não entra", () => {
    const le = (...itens: unknown[]) => lerPesquisa({ dados: itens }, { perguntas, marca: "" });
    expect(le(item(1, "73 x 49 cm", ""), item(2, "Não encontrado"), item(3, "leve e resistente"))).toEqual([null, null, null]);
    expect(le(item(1, "73 x 49 cm", "javascript:alert(1)"), item(2, "[CONFIRMAR]"), item(9, "1 kg"))).toEqual([null, null, null]);
    expect(lerPesquisa("nada", { perguntas, marca: "" })).toEqual([null, null, null]);
    // Resultado de busca não é página de produto nenhum.
    expect(le(item(1, "73 x 49 cm", "https://lista.mercadolivre.com.br/varal-de-janela"), item(3, "900 g", "https://www.loja.com.br/busca/varal"))).toEqual([null, null, null]);
  });
  it("no automático, link que a IA não abriu é inventado", () => {
    const paginas = ["https://www.loja.com.br/varal/?utm_source=openai"];
    expect(lerPesquisa({ dados: [item(1, "73 x 49 cm"), item(3, "900 g", "https://outra.com.br/varal")] }, { perguntas, marca: "", paginas }).map((d) => d?.valor ?? null)).toEqual(["73 x 49 cm", null, null]);
  });
  it("voltagem não é pesquisada, nem entra se vier: o mesmo modelo é vendido em 127 e em 220", () => {
    const p = perguntasDasLacunas(lacunasDaDescricao("- Voltagem: [CONFIRMAR: voltagem]\n- Peso: [CONFIRMAR: peso]"));
    expect(faltaPesquisar(p, [null, null])).toEqual([1]);
    expect(lerPesquisa({ dados: [item(1, "220 V", "https://loja.com.br/a", "mesmo"), item(2, "900 g", "https://loja.com.br/a", "mesmo")] }, { perguntas: p, marca: "Lar & Cia" }).map((d) => d?.valor ?? null)).toEqual([null, "900 g"]);
  });
  it("só é do mesmo produto quando ele tem marca", () => {
    const le = (marca: string, produto: string) => lerPesquisa({ dados: [item(3, "900 g", undefined, produto)] }, { perguntas, marca })[2]?.aproximado;
    expect([le("Lar & Cia", "mesmo"), le("Lar & Cia", "parecido"), le("", "mesmo")]).toEqual([false, true, true]);
    expect([marcaDaFicha([ficha({ Marca: "Lar & Cia" })]), marcaDaFicha([ficha({ Marca: "Genérica" })]), marcaDaFicha([ficha({})]), marcaDaFicha([])]).toEqual(["Lar & Cia", "", "", ""]);
  });
});
