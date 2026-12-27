import "server-only";
import { getMlAccessToken } from "@/app/api/ml/token";
import type { TipoDeAnuncio } from "@/lib/domain/anuncio/rascunho";
import { freteNoPreco, juntarPontos, type PontoDeFrete } from "@/lib/domain/frete-real";
import { canalDaLogistica, ROTULO_CANAL, type Canal } from "@/lib/domain/grupo-produto";
import { acharCampanhas } from "@/lib/domain/robo/entender";
import { contaNoPreco, lerPromocoes, MARGEM_DA_PROMOCAO, menorPrecoQueDeixa, veredictoDaMargem, type AnuncioNaPromocao, type CustosNoPreco, type PromocaoLida } from "@/lib/domain/robo/promocoes";
import { custoNaData, impostoNaData } from "@/lib/domain/types";
import { emTurnos } from "@/lib/em-turnos";
import { getAdminDb } from "@/lib/firebase/admin";
import { relogioDeSaoPaulo } from "@/lib/financeiro/lembretes";
import { chamar, deuCerto } from "@/lib/ml/chamar";
import { comissaoDe, freteDoAnuncio } from "@/lib/ml/custos-anuncio";
import { fretesPorPreco } from "@/lib/ml/fretes-por-preco";
import { anuncioDaLinha, caminhoDeItens, type LinhaDoLote } from "@/lib/ml/itens-em-lote";
import { sellerIdAtual } from "@/lib/ml/vendedor";
import { mlbsDe } from "./interna";

/**
 * As promoções de um produto (ou de todos), com a conta de cada uma: a tarifa que o ML
 * cobra naquele preço, o frete dos pedidos de verdade, o custo e o imposto do Estoque.
 *
 * Só leitura: o robô diz se vale, e quem entra é a pessoa, no Mercado Livre.
 */
export type PedidoDePromocoes = { /** Palavras do produto. Vazio = todos. */ q: string; canal: Canal | null; preco: number | null; forcar?: boolean };
export type LeituraDePromocoes = { ok: true; anuncios: AnuncioNaPromocao[] } | { ok: false; texto: string };

const JUNTOS = 8;
const PROMOCOES_VALEM = 10 * 60_000;
/** Custo abaixo disto é cadastro pela metade, não custo. */
const CUSTO_MINIMO = 0.1;
const promocoesLidas = new Map<string, { ate: number; lista: PromocaoLida[] }>();

type AnuncioML = { id: string; price?: number; status?: string; category_id?: string; listing_type_id?: string; shipping?: { logistic_type?: string; free_shipping?: boolean } };
type Produto = { id: string; nome: string; grupo: string; canal: Canal | null; mlbs: string[]; custo: number; impostoPct: number };

async function promocoesDe(token: string, mlb: string, forcar: boolean, agora: number): Promise<PromocaoLida[] | null> {
  const tem = promocoesLidas.get(mlb);
  if (tem && tem.ate > agora && !forcar) return tem.lista;
  const r = await chamar(token, `/seller-promotions/items/${mlb}?app_version=v2`, "GET", undefined, 2);
  // 404 é a resposta do ML para o anúncio que não tem nenhuma.
  if (!deuCerto(r) && r.status !== 404) return null;
  const lista = r.status === 404 ? [] : lerPromocoes(r.json);
  promocoesLidas.set(mlb, { ate: agora + PROMOCOES_VALEM, lista });
  return lista;
}

export async function lerPromocoesDoRobo(tenantId: string | null | undefined, p: PedidoDePromocoes, agora = Date.now()): Promise<LeituraDePromocoes> {
  const { dia: hoje } = relogioDeSaoPaulo(agora), db = getAdminDb();
  const [snap, token, vendedor] = await Promise.all([db.collection("estoque").get(), getMlAccessToken().catch(() => null), sellerIdAtual().catch(() => "")]);
  if (!token || !vendedor) return { ok: false, texto: "A conta do Mercado Livre está desconectada. Conecte de novo na aba Acesso." };

  const produtos: Produto[] = snap.docs.map((d) => {
    const x = d.data();
    return { id: d.id, nome: String(x.name ?? d.id).trim(), grupo: String(x.grupo ?? ""), canal: x.canal === "full" || x.canal === "agencias" ? (x.canal as Canal) : null, mlbs: x.ativo === false ? [] : mlbsDe(x), custo: custoNaData(x, hoje), impostoPct: impostoNaData(x, hoje) };
  }).filter((x) => x.mlbs.length);
  const ids = p.q ? new Set(acharCampanhas(p.q, produtos.map((x) => ({ id: x.id, nome: x.nome, produtos: x.grupo ? [x.grupo] : [], canal: x.canal })))) : null;
  const dono = new Map<string, Produto>();
  for (const x of produtos) if (!ids || ids.has(x.id)) for (const m of x.mlbs) if (!dono.has(m)) dono.set(m, x);
  if (!dono.size) return { ok: true, anuncios: [] };

  const mlbs = [...dono.keys()], blocos = Array.from({ length: Math.ceil(mlbs.length / 20) }, (_, i) => mlbs.slice(i * 20, i * 20 + 20));
  const [lotes, fretes] = await Promise.all([
    emTurnos(blocos, 3, (b) => chamar(token, caminhoDeItens(b, "id,price,status,category_id,listing_type_id,shipping"), "GET", undefined, 2)),
    fretesPorPreco(db, tenantId ?? "raiz", hoje, agora).catch((): Record<string, PontoDeFrete[]> => ({})),
  ]);
  if (lotes.some((r) => !deuCerto(r))) return { ok: false, texto: "Não consegui ler os anúncios no Mercado Livre agora. Tente de novo em um minuto." };
  const vivos = lotes.flatMap((r) => (r.json as unknown as LinhaDoLote<AnuncioML>[]).map((l) => anuncioDaLinha(l))).flatMap((a) => {
    const canal = a && canalDaLogistica(a.shipping?.logistic_type);
    return a && a.status === "active" && canal && a.category_id && a.listing_type_id && (!p.canal || canal === p.canal) ? [{ ...a, id: a.id.toUpperCase(), canal, categoria: a.category_id, tipo: a.listing_type_id as TipoDeAnuncio }] : [];
  });

  const anuncios = await emTurnos(vivos, JUNTOS, async (a): Promise<AnuncioNaPromocao> => {
    const x = dono.get(a.id)!, semCusto = !(x.custo >= CUSTO_MINIMO), temCanal = /\b(full|ag[eê]ncias?)\b/i.test(x.nome);
    const promocoes = await promocoesDe(token, a.id, p.forcar === true, agora);
    const ativa = (promocoes ?? []).filter((y) => y.situacao === "ativa" && y.preco != null).sort((y, z) => y.preco! - z.preco!)[0];
    const precoAtual = ativa?.preco ?? Number(a.price ?? 0);
    const base = { mlb: a.id, nome: temCanal ? x.nome : `${x.nome} - ${ROTULO_CANAL[a.canal]}`, canal: a.canal, precoAtual, semCusto, ...(promocoes ? {} : { semLeitura: true }) };
    const crua = { ...base, hoje: null, menorPreco: null, perguntado: null, promocoes: (promocoes ?? []).map((y) => ({ ...y, conta: null })) };
    if (semCusto) return crua;

    // O frete é o do anúncio; com pouca venda, o dos outros anúncios do mesmo produto no mesmo canal.
    const irmaos = vivos.filter((y) => y.canal === a.canal && dono.get(y.id) === x).map((y) => fretes[y.id]), meus = fretes[a.id] ?? [], pontos = freteNoPreco(meus, precoAtual) ? meus : juntarPontos(irmaos);
    const pergunta = { canal: a.canal, tipo: a.tipo, categoria: a.categoria };
    const custos = async (preco: number): Promise<CustosNoPreco | null> => {
      const doPedido = freteNoPreco(pontos, preco);
      const [tarifa, doML] = await Promise.all([
        comissaoDe(token, { ...pergunta, preco }).catch(() => null),
        doPedido?.real ? null : freteDoAnuncio(token, vendedor, { ...pergunta, preco, mlb: a.id, freteGratis: a.shipping?.free_shipping === true }),
      ]);
      return tarifa && { comissao: tarifa.valor, frete: doPedido?.frete ?? doML, freteReal: doPedido?.real === true, custo: x.custo, impostoPct: x.impostoPct };
    };
    const contaEm = async (preco: number, ajuda = 0) => { const c = await custos(preco); return c && contaNoPreco(preco, c, ajuda); };

    const contas = await Promise.all((promocoes ?? []).map(async (y) => ({ ...y, conta: y.preco != null ? await contaEm(y.preco, y.ajudaDoML) : null })));
    // Preço perguntado igual ao de uma oferta: vale a conta dela, que pode ter ajuda do ML.
    const daOferta = p.preco != null ? contas.find((y) => y.preco != null && Math.abs(y.preco - p.preco!) < 0.015) : undefined;

    const tarifa = await comissaoDe(token, { ...pergunta, preco: precoAtual }).catch(() => null);
    let menorPreco = tarifa && menorPrecoQueDeixa(MARGEM_DA_PROMOCAO, Math.max(precoAtual * 1.5, x.custo * 3), (preco) => ({ comissao: preco * (tarifa.pct / 100) + tarifa.fixa, frete: freteNoPreco(pontos, preco)?.frete ?? null, freteReal: true, custo: x.custo, impostoPct: x.impostoPct }));
    // A busca usa a tarifa de hoje; o preço achado é conferido com a tarifa dele.
    for (let i = 0; menorPreco != null && i < 10; i++) {
      const c = await contaEm(menorPreco);
      if (!c || veredictoDaMargem({ ...c, certa: true }) === "pode") break;
      menorPreco = Math.round((menorPreco + 0.1) * 10) / 10;
    }
    return { ...base, hoje: await contaEm(precoAtual, ativa?.ajudaDoML), menorPreco, promocoes: contas, perguntado: p.preco == null ? null : daOferta?.conta ?? (await contaEm(p.preco)), ...(daOferta ? { promocaoPerguntada: daOferta.nome } : {}) };
  });
  return { ok: true, anuncios };
}

export const esquecerPromocoes = () => promocoesLidas.clear();
