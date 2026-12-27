import "server-only";
import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { getMlAccessToken } from "@/app/api/ml/token";
import { pacoteCompleto } from "@/lib/domain/anuncio/ficha";
import { FRETE_GRATIS_DESDE, LOGISTICA_DO_CANAL, type CustosDoCanal } from "@/lib/domain/anuncio/preco";
import type { CanalDoAnuncio, Rascunho, TipoDeAnuncio } from "@/lib/domain/anuncio/rascunho";
import { custoNaData, impostoNaData, type CustoFaixa, type ImpostoFaixa } from "@/lib/domain/types";
import { fetchML } from "./fetch-ml";
import { sellerIdAtual } from "./vendedor";

/**
 * O que um anúncio que ainda não existe vai custar: comissão e frete do Mercado
 * Livre pro preço, categoria e pacote dele; custo e imposto do Estoque.
 *
 * Só leitura. Cada par preço + pacote fica guardado 6 horas (a tabela do ML não muda
 * durante o dia): ir e voltar no campo do preço não pergunta de novo.
 */

const API = "https://api.mercadolibre.com";
const VALE_MS = 6 * 60 * 60 * 1000;
const guardado = new Map<string, { ate: number; valor: number[] | null }>();

export class FalhaDoPreco extends Error {}

async function perguntar(caminho: string, token: string): Promise<unknown> {
  const r = await fetchML(`${API}${caminho}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
  return r?.ok ? r.json().catch(() => null) : null;
}

/** Falha não fica guardada: a próxima tentativa pergunta de novo. */
async function lembrar(chave: string, buscar: () => Promise<number[] | null>): Promise<number[] | null> {
  const g = guardado.get(chave);
  if (g && g.ate > Date.now()) return g.valor;
  const valor = await buscar();
  if (guardado.size > 2000) guardado.clear();
  if (valor) guardado.set(chave, { ate: Date.now() + VALE_MS, valor });
  return valor;
}

type Pergunta = { canal: CanalDoAnuncio; preco: number; tipo: TipoDeAnuncio; categoria: string };

export async function comissaoDe(token: string, p: Pergunta): Promise<{ valor: number; pct: number; fixa: number }> {
  const q = new URLSearchParams({ price: String(p.preco), category_id: p.categoria, currency_id: "BRL", listing_type_id: p.tipo, logistic_type: LOGISTICA_DO_CANAL[p.canal], shipping_mode: "me2" });
  const v = await lembrar(`c:${q}`, async () => {
    const j = await perguntar(`/sites/MLB/listing_prices?${q}`, token);
    // Com o tipo no filtro vem um objeto; em algumas contas, uma lista de um.
    const d = (Array.isArray(j) ? j.flat().find((x) => (x as { listing_type_id?: string })?.listing_type_id === p.tipo) ?? j.flat()[0] : j) as { sale_fee_amount?: number; sale_fee_details?: { percentage_fee?: number; fixed_fee?: number } } | null;
    return d?.sale_fee_amount == null ? null : [Number(d.sale_fee_amount), Number(d.sale_fee_details?.percentage_fee ?? 0), Number(d.sale_fee_details?.fixed_fee ?? 0)];
  });
  if (!v) throw new FalhaDoPreco("O Mercado Livre não informou a comissão. Tente de novo em instantes.");
  return { valor: v[0], pct: v[1], fixa: v[2] };
}

async function freteDe(token: string, vendedor: string, p: Pergunta, pacote: Rascunho["pacote"]): Promise<number | null> {
  if (!pacoteCompleto(pacote)) return null;
  const q = new URLSearchParams({
    dimensions: `${pacote.altura}x${pacote.largura}x${pacote.comprimento},${pacote.peso}`, verbose: "true", item_price: String(p.preco), listing_type_id: p.tipo, category_id: p.categoria, currency_id: "BRL",
    mode: "me2", condition: "new", logistic_type: LOGISTICA_DO_CANAL[p.canal], free_shipping: String(p.preco >= FRETE_GRATIS_DESDE),
  });
  const v = await lembrar(`f:${vendedor}:${q}`, async () => {
    const j = (await perguntar(`/users/${vendedor}/shipping_options/free?${q}`, token)) as { coverage?: { all_country?: { list_cost?: number } } } | null;
    const custo = j?.coverage?.all_country?.list_cost;
    return custo == null ? null : [Number(custo)];
  });
  return v ? v[0] : null;
}

/** O envio de um anúncio que já existe, no preço pedido. O pacote é o que o ML tem dele. */
export async function freteDoAnuncio(token: string, vendedor: string, p: Pergunta & { mlb: string; freteGratis: boolean }): Promise<number | null> {
  const q = new URLSearchParams({
    item_id: p.mlb, verbose: "true", item_price: String(p.preco), listing_type_id: p.tipo, category_id: p.categoria, currency_id: "BRL",
    mode: "me2", condition: "new", logistic_type: LOGISTICA_DO_CANAL[p.canal], free_shipping: String(p.freteGratis || p.preco >= FRETE_GRATIS_DESDE),
  });
  const v = await lembrar(`i:${vendedor}:${q}`, async () => {
    const j = (await perguntar(`/users/${vendedor}/shipping_options/free?${q}`, token)) as { coverage?: { all_country?: { list_cost?: number } } } | null;
    const custo = j?.coverage?.all_country?.list_cost;
    return custo == null ? null : [Number(custo)];
  });
  return v ? v[0] : null;
}

/** Produto do Estoque que este canal vende: pelo SKU, e na falta dele pelo escolhido no começo. */
export async function produtoDoCanal(db: Firestore, r: Rascunho, canal: CanalDoAnuncio): Promise<DocumentSnapshot | null> {
  const col = db.collection("estoque"), sku = r.skus[canal];
  if (sku) {
    const s = await col.where("sku", "==", sku).limit(2).get();
    // Dois cadastros com o mesmo SKU: não dá pra saber qual é.
    if (s.docs.length === 1) return s.docs[0];
  }
  if (!r.produto.estoqueId) return null;
  const d = await col.doc(r.produto.estoqueId).get();
  const lado = d.data()?.canal;
  return d.exists && (!lado || lado === canal) ? d : null;
}

type Cadastro = { custo?: string; custoMedio?: number; custoMedioFaixas?: CustoFaixa[]; imposto?: string; impostoFaixas?: ImpostoFaixa[]; name?: string };

const hoje = (agora: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(agora));

/** Custo e imposto de cada canal, uma leitura por SKU. */
async function doEstoque(db: Firestore, r: Rascunho, canais: readonly CanalDoAnuncio[], agora: number) {
  const dia = hoje(agora);
  const lidos = await Promise.all(canais.map((c) => produtoDoCanal(db, r, c)));
  // Produto novo ainda não tem imposto cadastrado: vale o dos outros, que é o da empresa.
  let padrao: number | null = null;
  if (lidos.some((d) => !d)) {
    const s = await db.collection("estoque").where("ativo", "==", true).limit(1).get();
    padrao = s.docs[0] ? impostoNaData(s.docs[0].data() as Cadastro, dia) : 0;
  }
  return canais.map((_, i) => {
    const d = lidos[i]?.data() as Cadastro | undefined, custo = d ? custoNaData(d, dia) : 0;
    return { custo: custo > 0 ? custo : null, impostoPct: d ? impostoNaData(d, dia) : padrao ?? 0, produto: String(d?.name ?? "") };
  });
}

export type PerguntaDePreco = { canais: readonly CanalDoAnuncio[]; tipo: TipoDeAnuncio; /** Digitado na tela; vale mais que o do Estoque. */ custo?: number };

/** Devolve uma função que responde os custos pra qualquer preço, lendo o Estoque uma vez só. */
export async function abrirCustos(db: Firestore, r: Rascunho, e: PerguntaDePreco, agora: number): Promise<(canal: CanalDoAnuncio, preco: number) => Promise<CustosDoCanal>> {
  if (!r.categoria) throw new FalhaDoPreco("Escolha a categoria na Ficha: a comissão depende dela.");
  const token = await getMlAccessToken().catch(() => null);
  if (!token) throw new FalhaDoPreco("A conta do Mercado Livre está desconectada. Conecte de novo na aba Acesso.");
  const [vendedor, estoque] = await Promise.all([sellerIdAtual(), doEstoque(db, r, e.canais, agora)]);
  const categoria = r.categoria.id;
  return async (canal, preco) => {
    const p: Pergunta = { canal, preco, tipo: e.tipo, categoria };
    const [comissao, frete] = await Promise.all([comissaoDe(token, p), freteDe(token, vendedor, p, r.pacote)]);
    const c = estoque[e.canais.indexOf(canal)];
    return { canal, comissao: comissao.valor, comissaoPct: comissao.pct, comissaoFixa: comissao.fixa, frete, custo: e.custo ?? c.custo, impostoPct: c.impostoPct, produto: e.custo ? "" : c.produto };
  };
}

export const esquecerPrecos = () => guardado.clear();
