import { describe, expect, it } from "vitest";
import { naoSeCopia, soDele, soOlhandoOProduto } from "./nao-se-copia";

describe("o que não vem de outro produto", () => {
  it.each([
    ["cadastro e registro", ["Marca", "Marcas compatíveis", "Fabricante", "Personagem", "Número de peça", "Número de registro de produto na Anvisa", "Certificação INMETRO", "Garantia do vendedor", "País de origem", "Validade", "Formato de venda"]],
    ["o que muda na variação ou no pacote", ["Cor principal", "Tom", "Tema", "Sabor", "Fragrância", "Modelo", "Nome comercial", "Quantidade de peças", "Quantidade de pacotes", "Unidades por embalagem", "Acessórios incluídos", "Itens inclusos", "Conteúdo da embalagem"]],
    ["o que só a embalagem diz", ["É livre de glúten", "É orgânico", "Ingredientes", "Valores nutricionais por porção", "Porcentagem de proteína bruta", "Benefícios", "Função do suplemento", "É apta para gestação", "É protetor da saúde bucal", "Idade mínima recomendada", "Contraindicações", "Consumo", "Autonomia máxima de horas", "Tempo de conservação da bebida quente"]],
    ["o que queima ou machuca", ["Voltagem", "É bivolt", "Peso máximo suportado", "Capacidade de carga", "Temperatura máxima", "É resistente ao calor", "É resistente à água", "É apto para micro-ondas", "É apto para lava-louças", "É livre de BPA", "É atóxico", "Com proteção UV"]],
  ])("%s", (_, campos) => { expect(campos.filter((c) => !naoSeCopia(c))).toEqual([]); });

  it("medida, material e jeito do produto podem vir de um parecido", () => {
    const pode = ["Espessura", "Materiais", "Material da estrutura", "Altura", "Diâmetro da boca", "Dimensões abertas", "Peso", "Peso líquido", "Capacidade em volume", "Numeração", "Quantidade de varetas", "Peso da unidade", "Tipo de saco", "Tipo de embalagem", "Sistema de abertura da tampa", "Inclui válvula", "Com tampa", "É dobrável", "É reutilizável", "Requer montagem", "Potência"];
    expect(pode.filter(naoSeCopia)).toEqual([]);
  });
  it("voltagem e sabor o nome do produto responde; marca e registro, nem ele", () => {
    expect(["Voltagem", "Sabor", "Marca", "Registro ANVISA"].map(soDele)).toEqual([false, false, true, true]);
  });
  it("na descrição, basta um dos nomes do dado dizer, e o que vem na caixa é desta oferta", () => {
    const so = (...n: string[]) => soOlhandoOProduto({ rotulo: n[0], nomes: n });
    expect([so("Alimentação", "voltagem"), so("Inclui"), so("Quantidade")]).toEqual([true, true, true]);
    expect([so("Espessura", "espessura em micras"), so("Quantidade de varetas")]).toEqual([false, false]);
  });
});
