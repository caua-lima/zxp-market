import { describe, expect, it } from "vitest";
import { temBloqueio } from "./achado";
import { conferirDescricao, montarDescricao, pontuarLista, type PartesDaDescricao } from "./descricao";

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
    expect(com("Ajuda no tratamento de gripe").map((a) => a.nivel)).toEqual(["avisa"]);
    const curta = conferirDescricao("Garrafa boa!\n\nBENEFÍCIOS E DIFERENCIAIS\n\n- Leve.");
    expect(codigos(curta)).toEqual(["descricao_secao"]);
    expect(temBloqueio(curta)).toBe(false);
  });
});
