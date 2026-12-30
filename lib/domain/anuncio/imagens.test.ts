import { describe, expect, it } from "vitest";
import { compararTextos, conferirRoteiro, IMAGENS, lerRoteiro, montarPrompt, montarPromptDeAjuste, sugerirEstilo, textosDaImagem, TAMANHO_DA_IMAGEM, type NumeroDaImagem } from "./imagens";

const codigos = (a: { codigo: string }[]) => a.map((x) => x.codigo);
const produto = { nome: "Garrafa Térmica Modelo Preta 500ml", descricaoVisual: "Garrafa cilíndrica, corpo preto fosco, tampa de rosca prateada.", cores: ["preto", "prata"] };
const roteiro = { titulo: "GELADA O DIA TODO", subtitulo: "Do treino ao trabalho", itens: ["Inox por dentro", "Tampa que não vaza", "Cabe no porta-copos"], cena: "Mesa de escritório com luz da manhã." };

describe("as 8 imagens", () => {
  it("são oito, na ordem, e só a capa é sem texto", () => {
    expect(IMAGENS.map((i) => i.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(IMAGENS.filter((i) => !i.comTexto).map((i) => i.n)).toEqual([1]);
  });
  it("o tamanho pedido ao gerador é múltiplo de 16", () => {
    expect(TAMANHO_DA_IMAGEM.largura % 16).toBe(0);
    expect(TAMANHO_DA_IMAGEM.altura % 16).toBe(0);
  });
});

describe("roteiro", () => {
  it("limpa aspas e espaços, e a capa nunca leva texto", () => {
    expect(lerRoteiro(4, { titulo: ' "Leve"  e  “firme” ', subtitulo: null, itens: ["a", "", "b", "c", "d"], cena: " x\n y " })).toEqual({ titulo: "Leve e firme", subtitulo: "", itens: ["a", "b", "c"], cena: "x y" });
    expect(lerRoteiro(1, roteiro)).toEqual({ titulo: "", subtitulo: "", itens: [], cena: roteiro.cena });
    expect(textosDaImagem(1, roteiro)).toEqual([]);
    expect(textosDaImagem(4, roteiro)).toHaveLength(5);
  });
  it("aponta o que ficaria ruim no celular ou o ML barraria", () => {
    expect(conferirRoteiro(4, roteiro)).toEqual([]);
    expect(conferirRoteiro(1, { ...roteiro, titulo: "" })).toEqual([]);
    expect(codigos(conferirRoteiro(2, { ...roteiro, titulo: "" }))).toEqual(["imagem_sem_titulo"]);
    expect(codigos(conferirRoteiro(4, { ...roteiro, itens: ["um"] }))).toEqual(["imagem_faltam_itens"]);
    expect(codigos(conferirRoteiro(2, { ...roteiro, titulo: "T".repeat(33), subtitulo: "s".repeat(57) }))).toEqual(["imagem_titulo_longo", "imagem_subtitulo_longo"]);
    expect(codigos(conferirRoteiro(4, { ...roteiro, itens: ["a", "b", "c".repeat(35)] }))).toEqual(["imagem_item_longo"]);
    expect(codigos(conferirRoteiro(2, { ...roteiro, subtitulo: "Com frete grátis" }))).toEqual(["imagem_promocional"]);
    expect(conferirRoteiro(2, { ...roteiro, subtitulo: "Combate a gripe" })).toMatchObject([{ nivel: "avisa", codigo: "imagem_saude", trecho: "Combate a gripe" }]);
  });
  it("sem os outros usos, a imagem 2 avisa e não trava: rascunho antigo não tinha", () => {
    expect(conferirRoteiro(2, { ...roteiro, itens: [] })).toMatchObject([{ nivel: "avisa", codigo: "imagem_sem_usos" }]);
    expect(montarPrompt({ n: 2, produto, roteiro: { ...roteiro, itens: [] }, estilo: "limpo" })).not.toContain("redonda");
    expect(montarPrompt({ n: 2, produto, roteiro, estilo: "limpo" })).toContain("3 fotos redondas");
  });
  it("sem dado confirmado, a imagem de medidas pede a ficha", () => {
    expect(conferirRoteiro(5, { ...roteiro, itens: [] })[0].texto).toContain("ficha");
  });
});

describe("prompt", () => {
  it("todas levam as travas, os textos exatos, o formato e o sufixo", () => {
    for (const { n, comTexto } of IMAGENS) {
      const p = montarPrompt({ n, produto, roteiro: lerRoteiro(n, roteiro), estilo: "limpo" });
      expect(p).toContain("Reproduza exatamente o produto da foto");
      expect(p).toContain(produto.descricaoVisual);
      expect(p).toContain("PROIBIDO\n- Mudar formato");
      expect(p).toContain("1200 x 1540");
      expect(p.endsWith("premium marketplace standard")).toBe(true);
      if (comTexto) expect(p).toContain('"GELADA O DIA TODO"');
      else { expect(p).not.toContain("GELADA"); expect(p).toContain("#FFFFFF"); expect(p).not.toContain("ESTILO"); }
    }
  });
  it("numera os itens com o nome certo e mostra a paleta", () => {
    const passos = montarPrompt({ n: 6, produto, roteiro, estilo: "limpo" });
    expect(passos).toContain('- Passo 1: "Inox por dentro"');
    expect(passos).toContain("3 quadros");
    expect(passos).toContain("Paleta tirada do produto: preto, prata.");
  });
  it("os estilos mudam a direção de arte", () => {
    const p = (estilo: "limpo" | "rico") => montarPrompt({ n: 2 as NumeroDaImagem, produto, roteiro, estilo });
    expect(p("limpo")).toContain("Visual limpo");
    expect(p("rico")).toContain("Visual rico");
  });
  it("o ajuste segura o resto e mantém os textos", () => {
    const p = montarPromptDeAjuste({ n: 2, roteiro, pedido: " deixe o  fundo mais claro " });
    expect(p).toContain("Faça só esta mudança na versão atual: deixe o fundo mais claro");
    expect(p).toContain('"GELADA O DIA TODO"');
  });
  it("sugere o estilo pelo produto", () => {
    expect(sugerirEstilo("Açaí em Pó 200g")).toBe("rico");
    expect(sugerirEstilo("Varal de Janela")).toBe("limpo");
    expect(sugerirEstilo("Chave de fenda")).toBe("limpo");
  });
});

describe("compararTextos", () => {
  it("aceita quebra de linha, pontuação e maiúscula diferentes", () => {
    expect(compararTextos(["Gelada o dia todo", "Tampa que não vaza"], ["GELADA O", "DIA TODO!", "Tampa que", "não vaza"])).toEqual({ faltando: [], semAcento: [] });
  });
  it("acha palavra errada e acento perdido", () => {
    expect(compararTextos(["PRONTO EM SEGUNDOS", "Não vaza"], ["PRONTO EM SEGUNDDOS", "Nao vaza"])).toEqual({ faltando: ["PRONTO EM SEGUNDOS"], semAcento: ["Não vaza"] });
  });
});
