import { describe, expect, it } from "vitest";
import { lerFicha } from "./ficha";
import { montarPublicacao, semErroDeImagem, traduzirErrosDoML } from "./publicacao";
import { lerRascunho } from "./rascunho";

const ficha = lerFicha([
  { id: "BRAND", name: "Marca", tags: { required: true }, value_type: "string" }, { id: "MODEL", name: "Modelo", tags: { required: true }, value_type: "string" },
  { id: "MATERIAL", name: "Material principal", tags: { required: true }, value_type: "string" },
]);
const r = lerRascunho("r", {
  produto: { nome: "Garrafa", marca: "Marca" }, categoria: { id: "MLB1", nome: "Garrafas" }, dados: [{ nome: "Material", atributo: "MATERIAL", valor: "Inox", situacao: "confirmado" }],
  pacote: { altura: 8, largura: 8, comprimento: 26, peso: 350 }, titulo: "Garrafa Térmica Inox", titulo2: "Squeeze Térmico Inox", palavras: ["squeeze", "academia"],
  preco: { venda: 90, desconto: 10, tipo: "gold_pro" }, canais: ["full", "agencias"], skus: { full: "A", agencias: "A-AG" },
});

describe("montarPublicacao", () => {
  it("nasce pausado: estoque 0, novo, com o preço cheio e a garantia", () => {
    const c = montarPublicacao({ r, ficha, canal: "full", fotos: ["F1", "F2"], contaNova: true });
    expect(c).toMatchObject({
      family_name: "Garrafa Térmica Inox", category_id: "MLB1", price: 100, currency_id: "BRL", available_quantity: 0, condition: "new", listing_type_id: "gold_pro",
      pictures: [{ id: "F1" }, { id: "F2" }], shipping: { mode: "me2", free_shipping: true },
      sale_terms: [{ id: "WARRANTY_TYPE", value_id: "2230280", value_name: "Garantia do vendedor" }, { id: "WARRANTY_TIME", value_name: "7 dias" }],
    });
    expect(c).not.toHaveProperty("title");
    expect(c).not.toHaveProperty("variations");
  });
  it("Agências leva outro título, outro SKU e o Modelo dela; conta antiga usa title", () => {
    const c = montarPublicacao({ r, ficha, canal: "agencias", fotos: [], contaNova: false }) as { title: string; attributes: { id: string; value_name?: string }[] };
    expect(c.title).toBe("Squeeze Térmico Inox");
    const valor = (id: string) => c.attributes.find((a) => a.id === id)?.value_name;
    expect([valor("SELLER_SKU"), valor("MODEL"), valor("MATERIAL")]).toEqual(["A-AG", "Academia", "Inox"].map((v, i) => (i === 1 ? "academia" : v)));
  });
  it("abaixo de R$ 79 não promete frete grátis; sem garantia não manda prazo", () => {
    const c = montarPublicacao({ r: { ...r, preco: { venda: 50, desconto: 0, tipo: "gold_special" }, garantia: { tipo: "sem", prazo: 1, unidade: "dias" } }, ficha, canal: "full", fotos: [], contaNova: true });
    expect(c).toMatchObject({ price: 50, shipping: { free_shipping: false }, sale_terms: [{ value_name: "Sem garantia" }] });
    expect(() => montarPublicacao({ r: { ...r, preco: null }, ficha, canal: "full", fotos: [], contaNova: true })).toThrow();
  });
});

describe("traduzirErrosDoML", () => {
  const um = (cause: object, status = 400) => traduzirErrosDoML({ message: "Validation error", error: "validation_error", status, cause: [cause] }, status, ficha)[0];
  it("campo faltando sai com o nome da ficha, e o passo certo", () => {
    expect(um({ type: "error", code: "item.attributes.missing_required", message: "The attributes [MATERIAL, BRAND] are required for category [MLB1]." })).toMatchObject({ texto: "Falta preencher: Material principal, Marca.", passo: "ficha", aviso: false });
    expect(um({ type: "error", code: "item.attribute.missing_conditional_required", message: "The attributes [GTIN] are required for category [MLB11172]." }).texto).toContain("código de barras");
    expect(um({ code: "item.attribute.missing.seller.package.dimensions", message: "The attributes seller_package_height are all required" }).texto).toContain("medidas do pacote");
  });
  it("diferencia aviso de erro e leva pro passo de cada assunto", () => {
    expect(um({ type: "warning", code: "item.shipping.mandatory_free_shipping", message: "Mandatory free shipping added" })).toMatchObject({ aviso: true, passo: "preco", texto: expect.stringContaining("obrigatório") });
    expect(um({ code: "item.title.length.invalid", message: "Title too long" }).passo).toBe("textos");
    expect(um({ code: "item.pictures.invalid", message: "x" }).passo).toBe("imagens");
    expect(um({ code: "item.attributes.invalid", message: "Attribute [MATERIAL] is not valid" })).toMatchObject({ passo: "ficha", texto: expect.stringContaining("Material principal") });
  });
  it("aviso diz que não impede de publicar, e o que não pede nada some", () => {
    // Resposta real do validador em 26/12/2026.
    const real = traduzirErrosDoML({ cause: [{ type: "warning", code: "shipping.lost_me1_by_user", message: "User has not mode me1" }, { type: "warning", code: "shipping.free_shipping.cost_exceeded", message: "Free shipping costs exceeds sale" }] }, 400, ficha);
    expect(real).toEqual([{ codigo: "shipping.free_shipping.cost_exceeded", passo: "preco", aviso: true, texto: "O frete custa mais que o preço de venda. Confira o preço." }]);
    // Só o que não importa: não sobra recusa nenhuma, nem a genérica.
    expect(traduzirErrosDoML({ error: "validation_error", message: "Validation error", cause: [{ type: "warning", code: "shipping.lost_me1_by_user", message: "User has not mode me1" }] }, 400, ficha)).toEqual([]);
    expect(um({ type: "warning", code: "shipping.outra_coisa", message: "Something new" })).toEqual({ codigo: "shipping.outra_coisa", passo: "publicar", aviso: true, texto: 'O Mercado Livre deixou um aviso, que não impede de publicar. Ele disse: "Something new"' });
  });
  it("o que não conheço aparece com as palavras do ML", () => {
    expect(traduzirErrosDoML({ message: "algo novo", error: "esquisito", cause: [] }, 400, null)).toEqual([{ codigo: "esquisito", passo: "publicar", aviso: false, texto: 'O Mercado Livre recusou. Ele disse: "algo novo"' }]);
    expect(traduzirErrosDoML(null, 0, null)[0].codigo).toBe("sem_resposta");
    expect(traduzirErrosDoML({}, 401, null)[0].texto).toContain("desconectada");
  });
  it("na conferência sem imagem, a falta dela não conta", () => {
    const erros = traduzirErrosDoML({ cause: [{ code: "item.pictures.mandatory", message: "x" }, { code: "item.price.invalid", message: "y" }] }, 400, null);
    expect(semErroDeImagem(erros).map((e) => e.passo)).toEqual(["preco"]);
  });
});
