import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { getMlAccessToken } from "@/app/api/ml/token";
import { textosFinais } from "@/lib/domain/anuncio/conferencia";
import { IMAGENS } from "@/lib/domain/anuncio/imagens";
import { consertarCorte } from "@/lib/domain/anuncio/modelo";
import { montarPublicacao, semErroDeImagem, traduzirErrosDoML, type ErroDoML } from "@/lib/domain/anuncio/publicacao";
import { canaisQueFaltam, ROTULO_CANAL, type CanalDoAnuncio, type Publicacao, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import { anotarAvisos, apagarVersoesSobrando, buscarImagem, comecarPublicacao, registrarPublicacao, terminarPublicacao, type Recusa } from "@/lib/anuncio-novo/banco";
import type { CategoriaLida } from "./categorias";
import { produtoDoCanal } from "./custos-anuncio";
import { fetchML } from "./fetch-ml";
import { normMlb } from "./produtos-full";
import { sellerIdAtual } from "./vendedor";

/**
 * Publicar no Mercado Livre — SEMPRE pausado, com estoque zero.
 *
 * Só o dono chega aqui, pelo botão da tela. A ordem importa:
 *
 *   1. trava o rascunho (dois cliques criariam dois anúncios);
 *   2. sobe as imagens — se uma falhar, nada foi criado;
 *   3. pra cada canal: pergunta ao validador do ML, cria, e GRAVA o código do
 *      anúncio antes de qualquer outra coisa;
 *   4. descrição, conserto do Modelo cortado e vínculo com o Estoque. Falha
 *      aqui vira aviso: o anúncio já existe e está pausado.
 *
 * Criar não tem repetição automática. Se o ML não responder, o anúncio pode ter
 * nascido: o rascunho fica "em dúvida" até alguém conferir lá.
 */

const API = "https://api.mercadolibre.com";
type Bruto = Record<string, unknown>;
type Resposta = { status: number; json: Bruto };

async function chamar(token: string, caminho: string, method: "GET" | "POST" | "PUT", corpo?: unknown, tentativas = 1): Promise<Resposta> {
  const arquivo = corpo instanceof FormData;
  const r = await fetchML(`${API}${caminho}`, {
    method, cache: "no-store", headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(corpo && !arquivo ? { "Content-Type": "application/json" } : {}) },
    ...(corpo ? { body: arquivo ? corpo : JSON.stringify(corpo) } : {}),
  }, { maxTentativas: tentativas, timeoutMs: 30_000 }).catch(() => null);
  return r ? { status: r.status, json: ((await r.json().catch(() => null)) as Bruto | null) ?? {} } : { status: 0, json: {} };
}

const deuCerto = (r: Resposta) => r.status >= 200 && r.status < 300;
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

class Parar extends Error { constructor(readonly erro: ErroDoML) { super(erro.texto); } }
const parar = (texto: string, passo: ErroDoML["passo"] = "publicar", codigo = "parou"): never => { throw new Parar({ codigo, texto, passo, aviso: false }); };

type Conta = { token: string; nova: boolean };

/** Conta no modelo novo (User Products) manda `family_name`; nas outras, `title`. */
async function abrirConta(): Promise<Conta> {
  const token = await getMlAccessToken().catch(() => null);
  if (!token) return parar("A conta do Mercado Livre está desconectada. Conecte de novo na aba Acesso.");
  const u = await chamar(token, `/users/${await sellerIdAtual()}`, "GET", undefined, 2);
  if (!deuCerto(u)) return parar("O Mercado Livre não respondeu. Tente de novo em instantes.");
  return { token, nova: Array.isArray(u.json.tags) && u.json.tags.includes("user_product_seller") };
}

// ── conferir sem publicar ───────────────────────────────────────────────

export type ConferidoNoML = { canal: CanalDoAnuncio; erros: ErroDoML[] };

const RECADO_DA_CAPA: Record<string, string> = {
  white_background: "o fundo não está totalmente branco", text_logo: "tem texto ou logotipo", watermark: "tem marca d'água", minimum_size: "é pequena demais",
};

/** O próprio ML olha a capa com as regras da categoria. É aviso: se ele não responder, segue. */
async function olharCapa(db: Firestore, conta: Conta, r: Rascunho): Promise<ErroDoML[]> {
  const capa = await buscarImagem(db, r.imagens[1].escolhida);
  if (!capa || !r.categoria) return [];
  const d = await chamar(conta.token, "/moderations/pictures/diagnostic", "POST", { picture_url: `data:${capa.mime};base64,${capa.bytes.toString("base64")}`, context: { category_id: r.categoria.id, title: r.titulo, picture_type: "thumbnail" } });
  if (!deuCerto(d) || !Array.isArray(d.json.diagnostics)) return [];
  const achados = (d.json.diagnostics as Bruto[]).filter((x) => x.picture_type === "thumbnail").flatMap((x) => (Array.isArray(x.detections) ? (x.detections as Bruto[]) : []));
  return achados.map((a) => ({ codigo: `capa_${String(a.name)}`, passo: "imagens" as const, aviso: true, texto: `O Mercado Livre olhou a capa e achou um problema: ${RECADO_DA_CAPA[String(a.name)] ?? String(a.name)}. Refaça a imagem 1 pra não perder exposição.` }));
}

/** Pergunta ao validador do ML. Não cria nada, não sobe nada. */
export async function conferirNoML(db: Firestore, r: Rascunho, categoria: CategoriaLida): Promise<ConferidoNoML[]> {
  try {
    const conta = await abrirConta(), canais = canaisQueFaltam(r);
    const [capa, ...porCanal] = await Promise.all([
      olharCapa(db, conta, r),
      ...canais.map(async (canal) => {
        const v = await chamar(conta.token, "/items/validate", "POST", montarPublicacao({ r, ficha: categoria.ficha, canal, fotos: [], contaNova: conta.nova }), 2);
        return deuCerto(v) ? [] : semErroDeImagem(traduzirErrosDoML(v.json, v.status, categoria.ficha));
      }),
    ]);
    return canais.map((canal, i) => ({ canal, erros: [...porCanal[i], ...(i === 0 ? capa : [])] }));
  } catch (e) {
    if (e instanceof Parar) return canaisQueFaltam(r).map((canal) => ({ canal, erros: [e.erro] }));
    throw e;
  }
}

// ── publicar ────────────────────────────────────────────────────────────

async function subirImagens(db: Firestore, conta: Conta, r: Rascunho, max: number): Promise<string[]> {
  const usadas = IMAGENS.filter((i) => r.imagens[i.n].escolhida).slice(0, max);
  return Promise.all(usadas.map(async (i): Promise<string> => {
    const img = await buscarImagem(db, r.imagens[i.n].escolhida);
    if (!img) return parar(`Não achei o arquivo da imagem ${i.n} (${i.nome}). Escolha ou gere de novo.`, "imagens");
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(img.bytes)], { type: img.mime }), `${i.n}.${img.mime === "image/png" ? "png" : "jpg"}`);
    const s = await chamar(conta.token, "/pictures/items/upload", "POST", form, 2);
    return deuCerto(s) && s.json.id ? String(s.json.id) : parar(`O Mercado Livre não aceitou a imagem ${i.n} (${i.nome}).${s.json.message ? ` Ele disse: "${String(s.json.message).slice(0, 200)}"` : ""}`, "imagens");
  }));
}

/** O primeiro envio cria a descrição; se ela já nasceu vazia, o segundo troca. */
async function mandarDescricao(conta: Conta, mlb: string, texto: string): Promise<string | null> {
  if (deuCerto(await chamar(conta.token, `/items/${mlb}/description`, "POST", { plain_text: texto }))) return null;
  await esperar(1500);
  const r = await chamar(conta.token, `/items/${mlb}/description?api_version=2`, "PUT", { plain_text: texto });
  return deuCerto(r) ? null : "A descrição não entrou no anúncio. Copie o texto do passo Textos e cole lá.";
}

/** O ML pode salvar o campo Modelo cortado no meio de uma palavra: tira o pedaço. */
async function consertarModelo(conta: Conta, mlb: string, enviado: string, item: Bruto): Promise<string | null> {
  const salvo = (Array.isArray(item.attributes) ? (item.attributes as Bruto[]) : []).find((a) => a.id === "MODEL")?.value_name;
  const inteiro = consertarCorte(enviado, String(salvo ?? ""));
  if (!inteiro) return null;
  const r = await chamar(conta.token, `/items/${mlb}`, "PUT", { attributes: [{ id: "MODEL", value_name: inteiro }] });
  return deuCerto(r) ? null : `O Mercado Livre cortou o campo Modelo no meio de uma palavra. Troque por: ${inteiro}`;
}

/**
 * Liga o anúncio ao produto do Estoque, pra venda já entrar com custo. Em
 * transação, e sem perder o `mlb` avulso dos cadastros antigos.
 */
async function ligarNoEstoque(db: Firestore, r: Rascunho, canal: CanalDoAnuncio, mlb: string): Promise<string | null> {
  const produto = await produtoDoCanal(db, r, canal);
  if (!produto) return `Não achei o produto de ${ROTULO_CANAL[canal]} no Estoque${r.skus[canal] ? ` pelo SKU ${r.skus[canal]}` : ""}. Cadastre lá com o anúncio ${mlb}, pra venda entrar com o custo.`;
  await db.runTransaction(async (tx) => {
    const d = (await tx.get(produto.ref)).data() ?? {};
    const atuais = (Array.isArray(d.mlbs) && d.mlbs.length ? (d.mlbs as unknown[]) : d.mlb ? [d.mlb] : []).map(normMlb).filter(Boolean);
    if (!atuais.includes(mlb)) tx.update(produto.ref, { mlbs: [...atuais, mlb], mlb: d.mlb ? d.mlb : atuais[0] ?? mlb });
  });
  return null;
}

export type ResultadoDoCanal = { canal: CanalDoAnuncio; erros: ErroDoML[]; publicado: Publicacao | null };
export type ResultadoDaPublicacao = { resultados: ResultadoDoCanal[]; geral: ErroDoML | null; anuncio: Rascunho | null };

export async function publicarNoML(db: Firestore, id: string, categoria: CategoriaLida, por: string, mesmoAssim = false): Promise<ResultadoDaPublicacao | Recusa> {
  const r = await comecarPublicacao(db, id, por, Date.now(), mesmoAssim);
  if ("recusa" in r) return r;
  const resultados: ResultadoDoCanal[] = [];
  let geral: ErroDoML | null = null, duvida: string | undefined;
  try {
    const conta = await abrirConta(), fotos = await subirImagens(db, conta, r, categoria.maxFotos);
    for (const canal of canaisQueFaltam(r)) {
      const corpo = montarPublicacao({ r, ficha: categoria.ficha, canal, fotos, contaNova: conta.nova });
      const v = await chamar(conta.token, "/items/validate", "POST", corpo, 2);
      const recusas = deuCerto(v) ? [] : traduzirErrosDoML(v.json, v.status, categoria.ficha).filter((e) => !e.aviso);
      if (recusas.length) { resultados.push({ canal, erros: recusas, publicado: null }); continue; }

      const c = await chamar(conta.token, "/items", "POST", corpo);
      const mlb = normMlb(c.json.id);
      if (c.status === 0 || c.status >= 500 || (deuCerto(c) && !mlb)) {
        duvida = `O Mercado Livre não confirmou o anúncio de ${ROTULO_CANAL[canal]}`;
        geral = { codigo: "em_duvida", passo: "publicar", aviso: false, texto: `${duvida}. Ele pode ter sido criado: confira em Anúncios, no Mercado Livre, antes de publicar de novo.` };
        break;
      }
      if (!deuCerto(c)) { resultados.push({ canal, erros: traduzirErrosDoML(c.json, c.status, categoria.ficha), publicado: null }); continue; }

      const publicado: Publicacao = { canal, mlb, titulo: String(c.json.title ?? ""), link: String(c.json.permalink ?? "").replace(/^http:/, "https:"), userProductId: String(c.json.user_product_id ?? ""), em: Date.now(), por, avisos: [] };
      await registrarPublicacao(db, id, publicado);
      publicado.avisos = await terminarAnuncio(db, conta, r, categoria, publicado, c.json);
      await anotarAvisos(db, id, mlb, publicado.avisos).catch((e) => console.error("publicar_avisos", e));
      r.publicacoes.push(publicado);
      resultados.push({ canal, erros: [], publicado });
    }
  } catch (e) {
    if (!(e instanceof Parar)) console.error("publicar_anuncio", id, e);
    geral = e instanceof Parar ? e.erro : { codigo: "falhou", passo: "publicar", aviso: false, texto: "Algo deu errado no Dash. Tente de novo." };
  }
  const anuncio = await terminarPublicacao(db, id, por, Date.now(), duvida);
  if (anuncio?.situacao === "publicado") await apagarVersoesSobrando(db, anuncio).catch((e) => console.error("publicar_limpeza", e));
  return { resultados, geral, anuncio };
}

/** O que vem depois de o anúncio existir. Nada aqui desfaz a publicação: o que falhar vira aviso. */
async function terminarAnuncio(db: Firestore, conta: Conta, r: Rascunho, categoria: CategoriaLida, p: Publicacao, item: Bruto): Promise<string[]> {
  const textos = textosFinais(r, categoria.ficha, p.canal);
  const tentar = async (feito: Promise<string | null>, seCair: string) => feito.catch((e) => { console.error("publicar_depois", p.mlb, e); return seCair; });
  const avisos = [
    // Com estoque zero o ML já pausa. Se um dia não pausar, pausa daqui.
    String(item.status) === "active" ? await tentar(chamar(conta.token, `/items/${p.mlb}`, "PUT", { status: "paused" }).then((x) => (deuCerto(x) ? null : "O anúncio entrou ativo, sem estoque. Pause no Mercado Livre.")), "Confira se o anúncio está pausado.") : null,
    await tentar(mandarDescricao(conta, p.mlb, textos.descricao), "A descrição não entrou no anúncio. Copie o texto do passo Textos e cole lá."),
    await tentar(consertarModelo(conta, p.mlb, textos.modelo, item), "Confira o campo Modelo no Mercado Livre."),
    await tentar(ligarNoEstoque(db, r, p.canal, p.mlb), `Não consegui ligar o anúncio ao Estoque. Acrescente ${p.mlb} no cadastro do produto.`),
    r.publicacoes.some((x) => x.userProductId && x.userProductId === p.userProductId) ? "O Mercado Livre juntou este anúncio com o outro: os dois vão usar o mesmo estoque. Mude o título de um deles antes de pôr estoque." : null,
  ].filter((a): a is string => Boolean(a));
  await db.collection("auditLog").doc(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "criar", entidade: "anuncio", entidadeId: p.mlb, entidadeLabel: p.titulo.slice(0, 80), detalhe: `anúncio publicado pausado (${ROTULO_CANAL[p.canal]}), pelo Criar anúncio`, por: p.por, em: p.em,
  }).catch(() => {});
  return avisos;
}

