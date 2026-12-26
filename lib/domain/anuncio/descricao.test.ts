import { describe, expect, it } from "vitest";
import { temBloqueio } from "./achado";
import { conferirDescricao, corrigirDescricao, lacunasDaDescricao, montarDescricao, pedacosDaDescricao, pontuarLista, type PartesDaDescricao, lerPerguntas, perguntasEmLinhas } from "./descricao";

const codigos = (a: { codigo: string }[]) => a.map((x) => x.codigo);

const PARTES: PartesDaDescricao = {
  abertura: "Garrafa Térmica Modelo Inox Preta 500ml – Bebida na Temperatura Certa o Dia Todo.",
  apresentacao: "Leve sua bebida pra onde for com a Garrafa Térmica Modelo!\nEm inox e com tampa de rosca, ela cabe na mochila e no porta-copos.",
  beneficios: ["- Corpo em inox – resiste ao uso diário;", "Tampa de rosca: fecha firme na bolsa.", "• Boca larga – fácil de lavar"],
  comoUsar: ["1. Lave antes do primeiro uso", "Encha até abaixo da tampa.", "Feche bem"],
  acompanha: ["Garrafa Térmica Modelo Preta 500ml", "2x Borracha de vedação"],
  especificacoes: [{ nome: "Material", valor: "Aço inox" }, { nome: "Capacidade", valor: "500ml" }, { nome: "Peso", valor: "" }],
  perguntas: [{ p: "Cabe no porta-copos do carro?", r: "Sim! Ela tem formato estreito." }, { p: "P: Vai na lava-louças?", r: "R: Não! Lave à mão." }],
  fechamento: "Sua bebida do jeito que você gosta",
  chamada: "Gelada no treino, quente no trabalho.\nGaranta já a sua!",
};

const PRONTA = `Garrafa Térmica Modelo Inox Preta 500ml – Bebida na Temperatura Certa o Dia Todo!

Produto novo, com Nota Fiscal e Garantia!

Leve sua bebida pra onde for com a Garrafa Térmica Modelo! Em inox e com tampa de rosca, ela cabe na mochila e no porta-copos.

BENEFÍCIOS E DIFERENCIAIS

- Corpo em inox – resiste ao uso diário;
- Tampa de rosca: fecha firme na bolsa;
- Boca larga – fácil de lavar.

COMO USAR (PASSO A PASSO)

- Lave antes do primeiro uso;
- Encha até abaixo da tampa;
- Feche bem.

O QUE ACOMPANHA

- 1x Garrafa Térmica Modelo Preta 500ml
- 2x Borracha de vedação

ESPECIFICAÇÕES TÉCNICAS

- Material: Aço inox
- Capacidade: 500ml

PERGUNTAS FREQUENTES

P: Cabe no porta-copos do carro?
R: Sim! Ela tem formato estreito.

P: Vai na lava-louças?
R: Não! Lave à mão.

Sua bebida do jeito que você gosta!

Gelada no treino, quente no trabalho.
Garanta já a sua!`;

describe("montarDescricao", () => {
  it("sai no modelo da loja, com a pontuação das listas certa", () => { expect(montarDescricao(PARTES)).toBe(PRONTA); });
  it("o texto montado passa na conferência", () => { expect(conferirDescricao(PRONTA)).toEqual([]); });
  it("sem selo e sem seção vazia", () => {
    const t = montarDescricao({ ...PARTES, acompanha: [], perguntas: [] }, { selo: false });
    expect(t).not.toContain("Nota Fiscal");
    expect(t).not.toContain("O QUE ACOMPANHA");
    expect(t).not.toContain("PERGUNTAS");
    expect(t).not.toMatch(/\n{3}/);
  });
  it("não põe ponto depois de exclamação", () => { expect(pontuarLista(["Leve!", "Resistente"])).toEqual(["- Leve!", "- Resistente."]); });
});

describe("conferirDescricao", () => {
  const com = (extra: string) => conferirDescricao(`${PRONTA}\n${extra}`);
  it("bloqueia o que o ML recusa ou o comprador veria errado", () => {
    expect(codigos(conferirDescricao("  "))).toEqual(["descricao_vazia"]);
    expect(codigos(com("- Peso: [CONFIRMAR: peso]"))).toEqual(["descricao_confirmar"]);
    expect(codigos(com("**Original**"))).toEqual(["descricao_marcacao"]);
    expect(codigos(com("## GARANTIA"))).toEqual(["descricao_marcacao"]);
    expect(codigos(com("linha<br>outra"))).toEqual(["descricao_html"]);
    expect(codigos(com("Aproveite 🎉"))).toEqual(["descricao_emoji"]);
    expect(codigos(com("Veja em www.exemplo.com.br"))).toEqual(["descricao_link"]);
    expect(codigos(com("Fale com vendas@exemplo.com"))).toEqual(["descricao_link"]);
    expect(codigos(com("Ligue (11) 91234-5678"))).toEqual(["descricao_telefone"]);
    expect(codigos(com("Chame no WhatsApp"))).toEqual(["descricao_rede"]);
    expect(codigos(com("Também na Shopee"))).toEqual(["descricao_loja"]);
  });
  it("não confunde medida, código de barras, ® e voltagem com problema", () => {
    expect(com("- Dimensões: aprox. 26cm (altura) x 16cm\n- Código: 7891234567895\n- Marca Modelo® 127V ou 220V\n- 1.200W")).toEqual([]);
  });
  it("promessa de saúde e seção faltando só avisam", () => {
    expect(com("Ajuda no tratamento de gripe")).toMatchObject([{ nivel: "avisa", codigo: "descricao_doenca", texto: expect.stringContaining('"Ajuda no tratamento de gripe"') }]);
    expect(com("- Previne gripe\n- Combate a insônia\n- Ajuda a emagrecer")).toMatchObject([{ codigo: "descricao_doenca", texto: expect.stringMatching(/^2 frases.*"Previne gripe"/) }, { nivel: "avisa", codigo: "descricao_saude" }]);
    const curta = conferirDescricao("Garrafa boa!\n\nBENEFÍCIOS E DIFERENCIAIS\n\n- Leve.");
    expect(codigos(curta)).toEqual(["descricao_secao"]);
    expect(temBloqueio(curta)).toBe(false);
  });
});

describe("corrigirDescricao", () => {
  it("tira ** e ##, e a lista com * vira -", () => {
    const { texto, mudancas } = corrigirDescricao("**Garrafa Térmica – Leve**\n\n## Benefícios e diferenciais\n\n* Corpo em **inox**;\n* Leve;\n\n---\n\nVeja o `manual`.");
    expect(texto).toBe("Garrafa Térmica – Leve\n\nBENEFÍCIOS E DIFERENCIAIS\n\n- Corpo em inox;\n- Leve;\n\nVeja o manual.");
    expect(mudancas).toEqual(["tirei os sinais ** e ## que apareciam escritos"]);
  });
  it("tira a linha do dado que falta e a pergunta que dependia dele", () => {
    const antes = `ESPECIFICAÇÕES TÉCNICAS\n\n- Material: Alumínio\n- Peso: [CONFIRMAR: peso]\n- Abertura: até [CONFIRMAR: espessura]\n\nPERGUNTAS FREQUENTES\n\nP: Enferruja?\nR: Não!\n\nP: Serve na minha grade?\nR: Serve até [CONFIRMAR: espessura] de espessura.\n\nCompre já!`;
    const { texto, mudancas } = corrigirDescricao(antes);
    expect(texto).toBe("ESPECIFICAÇÕES TÉCNICAS\n\n- Material: Alumínio\n\nPERGUNTAS FREQUENTES\n\nP: Enferruja?\nR: Não!\n\nCompre já!");
    expect(mudancas).toEqual(["tirei 3 trechos [CONFIRMAR] e as linhas que dependiam deles"]);
    expect(temBloqueio(conferirDescricao(texto))).toBe(false);
  });
  it("seção que ficou vazia perde o título; a que tinha conteúdo fica", () => {
    expect(corrigirDescricao("O QUE ACOMPANHA\n\n- [CONFIRMAR: itens]\n\nESPECIFICAÇÕES TÉCNICAS\n\n- Cor: Azul").texto).toBe("ESPECIFICAÇÕES TÉCNICAS\n\n- Cor: Azul");
  });
  it("o dado preenchido entra no texto, e só o que ficou em branco leva a linha", () => {
    const antes = "Suporta 5 kg. Pesa [CONFIRMAR: peso do produto] vazio. Cabe em qualquer canto!\n\nESPECIFICAÇÕES TÉCNICAS\n\n- Aberto: aprox. [CONFIRMAR: largura x profundidade]\n- Gancho: até [CONFIRMAR: espessura]\n\nP: Serve na grade?\nR: Serve até [CONFIRMAR: espessura] de espessura.";
    expect(lacunasDaDescricao(antes)).toEqual([
      { oQue: "peso do produto", antes: "Suporta 5 kg. Pesa", depois: "vazio. Cabe em qualquer canto!" }, { oQue: "largura x profundidade", antes: "Aberto: aprox.", depois: "" },
      { oQue: "espessura", antes: "Gancho: até", depois: "" }, { oQue: "espessura", antes: "R: Serve até", depois: "de espessura." },
    ]);
    const { texto, mudancas } = corrigirDescricao(antes, ["", " 73 x 49 cm ", "", "3 cm"]);
    // Num parágrafo sai só a frase que dependia do dado.
    expect(texto).toBe("Suporta 5 kg. Cabe em qualquer canto!\n\nESPECIFICAÇÕES TÉCNICAS\n\n- Aberto: aprox. 73 x 49 cm\n\nP: Serve na grade?\nR: Serve até 3 cm de espessura.");
    expect(mudancas).toEqual(["completei 2 lugares que estavam em branco", "tirei 2 trechos [CONFIRMAR] e as linhas que dependiam deles"]);
    expect(corrigirDescricao(antes, ["900 g", "73 x 49 cm", "3 cm", "3 cm"]).mudancas).toEqual(["completei 4 lugares que estavam em branco"]);
  });
  it("a lista continua terminando em ponto quando o último item sai", () => {
    expect(corrigirDescricao("- Leve;\n- Firme;\n- Pesa [CONFIRMAR].\n\nCompre já!").texto).toBe("- Leve;\n- Firme.\n\nCompre já!");
  });
  it("marca no texto de hoje só o que aparece errado", () => {
    const p = pedacosDaDescricao("**Varal**\n## Medidas\n- Peso: [CONFIRMAR: peso] 🚚\nFim #1");
    expect(p.filter((x) => x.ruim).map((x) => x.texto)).toEqual(["**", "**", "##", "[CONFIRMAR: peso]", "🚚"]);
    expect(p.map((x) => x.texto).join("")).toBe("**Varal**\n## Medidas\n- Peso: [CONFIRMAR: peso] 🚚\nFim #1");
    expect(pedacosDaDescricao("")).toEqual([]);
    expect(pedacosDaDescricao("Leve. **Previne** gripe!").filter((x) => x.ruim).map((x) => x.texto)).toEqual(["**", "Previne** gripe"]);
  });
  it("colchete que ninguém fechou não engole o resto do texto", () => {
    expect(corrigirDescricao("- Peso: [CONFIRMAR: peso\n- Cor: Azul", ["2 kg"]).texto).toBe("- Peso: 2 kg\n- Cor: Azul");
    expect(lacunasDaDescricao("- [confirmar]")).toEqual([{ oQue: "dado que falta", antes: "", depois: "" }]);
  });
  it("tira emoji e HTML", () => {
    expect(corrigirDescricao("✅ Leve<br>🚚 Resistente &amp; firme").texto).toBe("Leve\nResistente & firme");
  });
  it("texto bom não muda", () => { expect(corrigirDescricao(PRONTA)).toEqual({ texto: PRONTA, mudancas: [], promessas: [] }); });
  it("promessa contra doença sai; a de efeito no corpo fica até alguém decidir", () => {
    const antes = "Erva boa pra roda de amigos. Ajuda na prevenção de doenças. Rende muito!\n\nBENEFÍCIOS DA ERVA:\n\nDIURÉTICO - estimula a micção;\nANTIFÚNGICO - previne doenças micóticas.\n\nPROPRIEDADES\n\n- Combate a gripe;\n- Controla o colesterol.\n\nPERGUNTAS FREQUENTES\n\nP: Serve pra diabetes?\nR: Sim, ajuda a controlar a glicemia.\n\nP: Tem glúten?\nR: Não!";
    const { texto, mudancas, promessas } = corrigirDescricao(antes);
    // A lista volta a fechar com ponto, a pergunta sai com a resposta e a seção vazia perde o título.
    expect(texto).toBe("Erva boa pra roda de amigos. Rende muito!\n\nBENEFÍCIOS DA ERVA:\n\nDIURÉTICO - estimula a micção.\n\nPERGUNTAS FREQUENTES\n\nP: Tem glúten?\nR: Não!");
    expect(mudancas).toEqual(["tirei 5 promessas de saúde"]);
    expect(promessas.filter((p) => !p.saiu)).toEqual([{ tipo: "corpo", frase: "DIURÉTICO - estimula a micção;", saiu: false }]);
    // Quem decide é a pessoa, frase por frase.
    const tudo = corrigirDescricao(antes, [], (p) => p.tipo === "corpo");
    expect(tudo.texto).toContain("Ajuda na prevenção de doenças.");
    expect(tudo.texto).not.toContain("DIURÉTICO");
  });
  it("deixa link e telefone pra pessoa decidir", () => {
    const { texto } = corrigirDescricao("**Fale** no www.exemplo.com.br");
    expect(codigos(conferirDescricao(texto))).toContain("descricao_link");
  });
});

it("perguntas vão e voltam em linhas", () => {
  const q = [{ p: "É térmica?", r: "Sim! Mantém gelado." }, { p: "Vem com alça", r: "Não! Só a garrafa." }];
  expect(perguntasEmLinhas(q)).toBe("É térmica? Sim! Mantém gelado.\nVem com alça? Não! Só a garrafa.");
  expect(lerPerguntas("1. É térmica? Sim! Mantém gelado.\n\nsem resposta ainda?\n- Vem com alça? Não! Só a garrafa.")).toEqual([q[0], { ...q[1], p: "Vem com alça?" }]);
});
