import { describe, expect, it } from "vitest";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";
import { PEDACO_BYTES } from "@/lib/domain/anuncio/arquivo-imagem";
import { lerMudancas, TRABALHO_VENCE_MS, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import {
  anotarAvisos, apagarRascunho, apagarVersoesSobrando, comecarPublicacao, registrarPublicacao, terminarPublicacao, buscarImagem, buscarRascunho, comecarTrabalho, criarRascunho, falharTrabalho, gravarConferencia, gravarMudancas, guardarFoto, guardarVersao, listarRascunhos, novoId, removerImagem,
} from "./banco";

const imagem = { mime: "image/jpeg" as const, largura: 1200, altura: 1536 };
const DONO = "dono@x.com", EQUIPE = "equipe@x.com";

async function novo() {
  const banco = bancoDeMemoria({});
  const r = await criarRascunho(banco.db, { produto: { nome: "Garrafa" }, titulo: undefined }, EQUIPE, 1000);
  const reler = async () => (await buscarRascunho(banco.db, r.id)) as Rascunho;
  return { banco, r, reler };
}

describe("rascunho no banco", () => {
  it("cria, lista do mais novo pro mais velho e lê de volta", async () => {
    const { banco, r } = await novo();
    await criarRascunho(banco.db, { produto: { nome: "Varal" } }, DONO, 2000);
    expect((await listarRascunhos(banco.db)).map((x) => x.nome)).toEqual(["Varal", "Garrafa"]);
    expect(r).toMatchObject({ situacao: "montando", criadoPor: EQUIPE });
    expect(await buscarRascunho(banco.db, "../outro")).toBeNull();
    expect(novoId()).toMatch(/^[a-z0-9]{20}$/);
  });

  it("duas pessoas mudando partes diferentes não se atropelam", async () => {
    const { banco, r, reler } = await novo();
    await Promise.all([
      gravarMudancas(banco.db, r.id, lerMudancas({ titulo: "Garrafa Térmica" }, { preco: false }), EQUIPE, 1100),
      gravarMudancas(banco.db, r.id, lerMudancas({ roteiros: { 3: { titulo: "NÃO VAZA" } } }, { preco: false }), DONO, 1101),
      gravarMudancas(banco.db, r.id, lerMudancas({ roteiros: { 2: { titulo: "NO TREINO" } } }, { preco: false }), DONO, 1102),
    ]);
    const d = await reler();
    expect([d.titulo, d.imagens[3].roteiro.titulo, d.imagens[2].roteiro.titulo]).toEqual(["Garrafa Térmica", "NÃO VAZA", "NO TREINO"]);
    expect(d.produto.nome).toBe("Garrafa");
  });

  it("anúncio publicado não muda mais por aqui", async () => {
    const { banco, r } = await novo();
    banco.col("anuncios_novos").get(r.id)!.situacao = "publicado";
    expect(await gravarMudancas(banco.db, r.id, lerMudancas({ titulo: "x" }, { preco: false }), DONO, 2)).toEqual({ recusa: "ja_publicado" });
    expect(await gravarMudancas(banco.db, "naoexiste12345", [], DONO, 2)).toEqual({ recusa: "nao_existe" });
  });
});

describe("imagens no banco", () => {
  it("imagem maior que 1 MB vai em pedaços e volta idêntica", async () => {
    const { banco, r, reler } = await novo();
    const bytes = Uint8Array.from({ length: PEDACO_BYTES * 2 + 77 }, (_, i) => i % 251);
    const foto = await guardarFoto(banco.db, r, { bytes, imagem, por: EQUIPE, agora: 1200 });
    expect("id" in foto && banco.col("anuncios_novos_imagens").size).toBe(3);
    const lida = await buscarImagem(banco.db, (foto as { id: string }).id);
    expect(lida?.bytes.equals(Buffer.from(bytes))).toBe(true);
    expect(lida).toMatchObject({ mime: "image/jpeg", largura: 1200, rascunhoId: r.id });
    expect((await reler()).fotoPrincipal).toBe((foto as { id: string }).id);
  });

  it("oito imagens chegando juntas entram todas, já escolhidas", async () => {
    const { banco, r, reler } = await novo();
    await Promise.all(([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => guardarVersao(banco.db, r, n, { bytes: new Uint8Array([n]), imagem, origem: "gerada", por: DONO, agora: 1300 + n })));
    const d = await reler();
    expect(Object.values(d.imagens).every((s) => s.escolhida && s.versoes.length === 1)).toBe(true);
  });

  it("apagar a escolhida volta pra anterior e limpa os bytes", async () => {
    const { banco, r, reler } = await novo();
    const a = (await guardarVersao(banco.db, r, 1, { bytes: new Uint8Array([1]), imagem, origem: "gerada", por: DONO, agora: 10 })) as { id: string };
    const b = (await guardarVersao(banco.db, r, 1, { bytes: new Uint8Array([2]), imagem, origem: "colada", por: DONO, agora: 20 })) as { id: string };
    await removerImagem(banco.db, await reler(), b.id, DONO, 30);
    const d = await reler();
    expect(d.imagens[1]).toMatchObject({ escolhida: a.id, versoes: [{ id: a.id }] });
    expect(await buscarImagem(banco.db, b.id)).toBeNull();
    // A conferência que chega depois de apagar não ressuscita a imagem.
    await gravarConferencia(banco.db, r.id, 1, b.id, { textoLido: [], produtoIgual: true, diferencas: [], defeitos: [] });
    expect((await reler()).imagens[1].versoes.map((v) => v.id)).toEqual([a.id]);
  });

  it("guarda as 8 últimas versões; a que estava em uso não sai sozinha", async () => {
    const { banco, r, reler } = await novo();
    const ids: string[] = [];
    for (let i = 0; i < 9; i++) {
      // A primeira é a preferida: volta a ser a escolhida antes de cada nova.
      if (ids[0]) await gravarMudancas(banco.db, r.id, lerMudancas({ escolhidas: { 1: ids[0] } }, { preco: false }), DONO, i);
      ids.push(((await guardarVersao(banco.db, await reler(), 1, { bytes: new Uint8Array([i]), imagem, origem: "gerada", por: DONO, agora: 100 + i })) as { id: string }).id);
    }
    const versoes = (await reler()).imagens[1].versoes.map((v) => v.id);
    expect(versoes).toHaveLength(8);
    expect(versoes).toContain(ids[0]);
    expect(versoes).not.toContain(ids[1]);
    expect(await buscarImagem(banco.db, ids[1])).toBeNull();
  });

  it("não apaga imagem de outro rascunho", async () => {
    const { banco, r } = await novo();
    const foto = (await guardarFoto(banco.db, r, { bytes: new Uint8Array([1]), imagem, por: EQUIPE, agora: 1 })) as { id: string };
    const outro = await criarRascunho(banco.db, {}, EQUIPE, 2);
    await removerImagem(banco.db, outro, foto.id, EQUIPE, 3);
    expect(await buscarImagem(banco.db, foto.id)).not.toBeNull();
  });

  it("apagar o rascunho leva as imagens dele, e só dele", async () => {
    const { banco, r } = await novo();
    const outro = await criarRascunho(banco.db, {}, EQUIPE, 2);
    await guardarFoto(banco.db, r, { bytes: new Uint8Array(PEDACO_BYTES + 1), imagem, por: EQUIPE, agora: 1 });
    await guardarFoto(banco.db, outro, { bytes: new Uint8Array([1]), imagem, por: EQUIPE, agora: 1 });
    await apagarRascunho(banco.db, r.id);
    expect(banco.col("anuncios_novos_imagens").size).toBe(1);
    expect(await buscarRascunho(banco.db, r.id)).toBeNull();
  });
});

describe("uma geração por vez em cada imagem", () => {
  it("o segundo clique é recusado; depois do prazo, libera", async () => {
    const { banco, r } = await novo();
    const a = await comecarTrabalho(banco.db, r.id, 4, DONO, 1000);
    expect("trabalho" in a).toBe(true);
    expect(await comecarTrabalho(banco.db, r.id, 4, EQUIPE, 1500)).toEqual({ recusa: "trabalhando" });
    expect("trabalho" in (await comecarTrabalho(banco.db, r.id, 5, EQUIPE, 1500))).toBe(true);
    expect("trabalho" in (await comecarTrabalho(banco.db, r.id, 4, EQUIPE, 1000 + TRABALHO_VENCE_MS))).toBe(true);
  });
  it("a falha fica escrita e deixa tentar de novo", async () => {
    const { banco, r, reler } = await novo();
    const a = (await comecarTrabalho(banco.db, r.id, 2, DONO, 1000)) as { trabalho: string };
    await falharTrabalho(banco.db, r.id, 2, { id: a.trabalho, desde: 1000, por: DONO }, "Acabou o crédito");
    expect((await reler()).imagens[2].trabalho?.erro).toBe("Acabou o crédito");
    expect("trabalho" in (await comecarTrabalho(banco.db, r.id, 2, DONO, 1001))).toBe(true);
  });
});

describe("publicação", () => {
  const pub = (canal: "full" | "agencias", mlb: string) => ({ canal, mlb, titulo: "T", link: "https://ml.com/x", userProductId: "U", em: 5, por: DONO, avisos: [] });
  const comCanais = async () => { const x = await novo(); await gravarMudancas(x.banco.db, x.r.id, lerMudancas({ canais: ["full", "agencias"] }, { preco: true }), DONO, 2); return x; };

  it("uma por vez; se a anterior morreu no meio, só com a confirmação de que conferiu", async () => {
    const { banco, r } = await comCanais();
    expect(await comecarPublicacao(banco.db, r.id, DONO, 1000)).toMatchObject({ publicando: { desde: 1000 } });
    expect(await comecarPublicacao(banco.db, r.id, DONO, 2000)).toEqual({ recusa: "publicando" });
    const depois = 1000 + TRABALHO_VENCE_MS;
    expect(await comecarPublicacao(banco.db, r.id, DONO, depois)).toEqual({ recusa: "publicacao_em_duvida" });
    expect(await comecarPublicacao(banco.db, r.id, DONO, depois, true)).toMatchObject({ id: r.id });
  });
  it("publicou um canal só: o anúncio continua aberto e o outro ainda pode ir", async () => {
    const { banco, r } = await comCanais();
    await comecarPublicacao(banco.db, r.id, DONO, 1000);
    await registrarPublicacao(banco.db, r.id, pub("full", "MLB1"));
    expect(await terminarPublicacao(banco.db, r.id, DONO, 1100)).toMatchObject({ situacao: "montando", publicando: null });
    await comecarPublicacao(banco.db, r.id, DONO, 1200);
    await registrarPublicacao(banco.db, r.id, pub("agencias", "MLB2"));
    await anotarAvisos(banco.db, r.id, "MLB2", ["A descrição não entrou."]);
    const fim = await terminarPublicacao(banco.db, r.id, DONO, 1300);
    expect(fim).toMatchObject({ situacao: "publicado", publicacoes: [{ mlb: "MLB1", avisos: [] }, { mlb: "MLB2", avisos: ["A descrição não entrou."] }] });
    expect(await comecarPublicacao(banco.db, r.id, DONO, 1400, true)).toEqual({ recusa: "ja_publicado" });
  });
  it("sem resposta do ML fica em dúvida, na hora", async () => {
    const { banco, r } = await comCanais();
    await comecarPublicacao(banco.db, r.id, DONO, 1000);
    await terminarPublicacao(banco.db, r.id, DONO, 1100, "O ML não respondeu");
    expect(await comecarPublicacao(banco.db, r.id, DONO, 1200)).toEqual({ recusa: "publicacao_em_duvida" });
  });
  it("guarda só as imagens que foram pro anúncio", async () => {
    const { banco, r, reler } = await novo();
    const v = async (em: number) => ((await guardarVersao(banco.db, r, 1, { bytes: new Uint8Array([em]), imagem, origem: "gerada", por: DONO, agora: em })) as { id: string }).id;
    const velha = await v(10), usada = await v(20);
    expect(await apagarVersoesSobrando(banco.db, await reler())).toBe(1);
    expect((await reler()).imagens[1].versoes.map((x) => x.id)).toEqual([usada]);
    expect(await buscarImagem(banco.db, velha)).toBeNull();
    expect(await buscarImagem(banco.db, usada)).not.toBeNull();
  });
});

it("toda gravação sobe o número da versão, e campo do produto não apaga o vizinho", async () => {
  const { banco, r, reler } = await novo();
  expect(r.rev).toBe(1);
  await gravarMudancas(banco.db, r.id, lerMudancas({ campos: { descricaoVisual: "Cilindro" } }, { preco: false }), DONO, 2000);
  await gravarMudancas(banco.db, r.id, lerMudancas({ campos: { marca: "Marca" } }, { preco: false }), EQUIPE, 2001);
  expect(await reler()).toMatchObject({ rev: 3, produto: { nome: "Garrafa", marca: "Marca", descricaoVisual: "Cilindro" } });
  const t = await comecarTrabalho(banco.db, r.id, 2, DONO, 2002);
  if ("recusa" in t) throw new Error("recusou");
  await falharTrabalho(banco.db, r.id, 2, { id: t.trabalho, desde: 2002, por: DONO }, "x");
  await guardarVersao(banco.db, await reler(), 2, { bytes: new Uint8Array([1]), imagem, origem: "gerada", por: DONO, agora: 2003 });
  expect((await reler()).rev).toBe(6);
});
