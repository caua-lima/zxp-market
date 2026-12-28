import "server-only";
import { getMlAccessToken } from "@/app/api/ml/token";
import type { TipoDeAnuncio } from "@/lib/domain/anuncio/rascunho";
import { nomeDoGrupo } from "@/lib/domain/estoque-consulta";
import { FAIXAS_DO_ENVIO, faixaDoEnvio, freteNoPreco, type PontoDeFrete } from "@/lib/domain/frete-real";
import { canalDaLogistica, ROTULO_CANAL, type Canal } from "@/lib/domain/grupo-produto";
import { recorteDoProduto } from "@/lib/domain/margem-sem-produtos";
import { acharCampanhas } from "@/lib/domain/robo/entender";
import { contaNoPreco, faixasQueDeixam, lerPromocoes, MARGEM_DA_PROMOCAO, type AnuncioNaPromocao, type CustosNoPreco, type FaixaDePreco, type PromocaoLida } from "@/lib/domain/robo/promocoes";
import { margemVisivel } from "@/lib/domain/robo/regras-ads";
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

type AnuncioML = { id: string; price?: number; original_price?: number | null; status?: string; category_id?: string; listing_type_id?: string; shipping?: { logistic_type?: string; free_shipping?: boolean } };
type Produto = { id: string; nome: string; /** O produto, sem o canal. */ produto: string; canal: Canal | null; mlbs: string[]; custo: number; impostoPct: number };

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
    const x = d.data(), nome = String(x.name ?? d.id).trim(), mlbs = mlbsDe(x);
    return { id: d.id, nome, produto: nomeDoGrupo({ id: d.id, name: nome, grupo: x.grupo ? String(x.grupo) : undefined, mlbs }), canal: x.canal === "full" || x.canal === "agencias" ? (x.canal as Canal) : null, mlbs: x.ativo === false ? [] : mlbs, custo: custoNaData(x, hoje), impostoPct: impostoNaData(x, hoje) };
  }).filter((x) => x.mlbs.length);
  const ids = p.q ? new Set(acharCampanhas(p.q, produtos.map((x) => ({ id: x.id, nome: x.nome, produtos: [x.produto], canal: x.canal })))) : null;
  const dono = new Map<string, Produto>();
  for (const x of produtos) if (!ids || ids.has(x.id)) for (const m of x.mlbs) if (!dono.has(m)) dono.set(m, x);
  if (!dono.size) return { ok: true, anuncios: [] };

  const mlbs = [...dono.keys()], blocos = Array.from({ length: Math.ceil(mlbs.length / 20) }, (_, i) => mlbs.slice(i * 20, i * 20 + 20));
  const [lotes, fretes] = await Promise.all([
    emTurnos(blocos, 3, (b) => chamar(token, caminhoDeItens(b, "id,price,original_price,status,category_id,listing_type_id,shipping"), "GET", undefined, 2)),
    fretesPorPreco(db, tenantId ?? "raiz", hoje, agora).catch((): Record<string, PontoDeFrete[]> => ({})),
  ]);
  if (lotes.some((r) => !deuCerto(r))) return { ok: false, texto: "Não consegui ler os anúncios no Mercado Livre agora. Tente de novo em um minuto." };
  const lidos = lotes.flatMap((r) => (r.json as unknown as LinhaDoLote<AnuncioML>[]).map((l) => anuncioDaLinha(l))).flatMap((a) => {
    const canal = a && canalDaLogistica(a.shipping?.logistic_type);
    return a && canal ? [{ ...a, id: a.id.toUpperCase(), canal }] : [];
  });
  const vivos = lidos.flatMap((a) => (a.status === "active" && a.category_id && a.listing_type_id && (!p.canal || a.canal === p.canal) ? [{ ...a, categoria: a.category_id, tipo: a.listing_type_id as TipoDeAnuncio }] : []));

  const anuncios = await emTurnos(vivos, JUNTOS, async (a): Promise<AnuncioNaPromocao> => {
    const x = dono.get(a.id)!, semCusto = !(x.custo >= CUSTO_MINIMO), temCanal = /\b(full|ag[eê]ncias?)\b/i.test(x.nome), queima = recorteDoProduto(x.nome, hoje)?.motivo;
    const promocoes = await promocoesDe(token, a.id, p.forcar === true, agora);
    const ativa = (promocoes ?? []).filter((y) => y.situacao === "ativa" && y.preco != null).sort((y, z) => y.preco! - z.preco!)[0];
    const precoAtual = ativa?.preco ?? Number(a.price ?? 0), cheio = Math.max(Number(a.original_price ?? 0) || 0, Number(a.price ?? 0), precoAtual);
    const base = { mlb: a.id, nome: temCanal ? x.nome : `${x.nome} - ${ROTULO_CANAL[a.canal]}`, produto: x.produto, canal: a.canal, precoAtual, cheio, semCusto, ...(queima ? { queima } : {}), ...(promocoes ? {} : { semLeitura: true }) };
    const crua = { ...base, hoje: null, valem: [], perguntado: null, promocoes: (promocoes ?? []).map((y) => ({ ...y, conta: null })) };
    if (semCusto) return crua;

    // As vendas dele valem primeiro; depois as dos outros anúncios do mesmo produto no mesmo canal, que vão na mesma caixa.
    const meus = fretes[a.id] ?? [], daCaixa = lidos.filter((y) => y.canal === a.canal && dono.get(y.id) === x).flatMap((y) => fretes[y.id] ?? []);
    const vendido = (preco: number) => freteNoPreco(meus, preco) ?? freteNoPreco(daCaixa, preco);
    const pergunta = { canal: a.canal, tipo: a.tipo, categoria: a.categoria };
    // Nunca vendeu nesta faixa de preço: vale a tabela do ML, e a conta sai como estimativa.
    const daTabela = (preco: number) => freteDoAnuncio(token, vendedor, { ...pergunta, preco, mlb: a.id, freteGratis: a.shipping?.free_shipping === true });
    const custos = async (preco: number): Promise<CustosNoPreco | null> => {
      const real = vendido(preco);
      const [tarifa, tabela] = await Promise.all([comissaoDe(token, { ...pergunta, preco }).catch(() => null), real == null ? daTabela(preco) : null]);
      return tarifa && { comissao: tarifa.valor, frete: real ?? tabela, freteReal: real != null, custo: x.custo, impostoPct: x.impostoPct };
    };
    const contaEm = async (preco: number, ajuda = 0) => { const c = await custos(preco); return c && contaNoPreco(preco, c, ajuda); };

    const contas = await Promise.all((promocoes ?? []).map(async (y) => ({ ...y, conta: y.preco != null ? await contaEm(y.preco, y.ajudaDoML) : null })));
    // Preço perguntado igual ao de uma oferta: vale a conta dela, que pode ter ajuda do ML.
    const daOferta = p.preco != null ? contas.find((y) => y.preco != null && Math.abs(y.preco - p.preco!) < 0.015) : undefined;

    // Quanto dá no preço cheio: é o que se ganha ao sair da promoção. Só do produto perguntado, para não ler a tarifa da loja inteira.
    const noCheio = p.q && cheio - precoAtual > 0.009 ? await contaEm(cheio) : null;
    const valem = await faixasDePreco(precoAtual, x.custo, await comissaoDe(token, { ...pergunta, preco: precoAtual }).catch(() => null), async (preco) => vendido(preco) ?? (await daTabela(preco)), x.impostoPct, contaEm);
    return { ...base, noCheio, hoje: await contaEm(precoAtual, ativa?.ajudaDoML), valem, promocoes: contas, perguntado: p.preco == null ? null : daOferta?.conta ?? (await contaEm(p.preco)), ...(daOferta ? { promocaoPerguntada: daOferta.nome } : {}) };
  });
  return { ok: true, anuncios };
}

/**
 * Os preços que deixam 10%. O envio é igual dentro de cada faixa, então basta saber um por
 * faixa: da que cabe o custo até a do preço de hoje, e para cima se hoje não dá.
 */
async function faixasDePreco(precoAtual: number, custo: number, tarifa: { pct: number; fixa: number } | null, freteEm: (preco: number) => Promise<number | null>, impostoPct: number, contaEm: (preco: number) => Promise<{ margem: number } | null>): Promise<FaixaDePreco[]> {
  if (!tarifa || !(precoAtual > 0)) return [];
  const fretes = new Map<number, number | null>(), topoDa = (f: number) => (FAIXAS_DO_ENVIO[f] ?? 400) - 0.1;
  const ler = async (de: number, ate: number) => { await Promise.all(Array.from({ length: Math.max(ate - de + 1, 0) }, (_, i) => de + i).map(async (f) => { if (!fretes.has(f)) fretes.set(f, await freteEm(topoDa(f))); })); };
  const calcular = (ate: number) => faixasQueDeixam(MARGEM_DA_PROMOCAO, custo, topoDa(ate), (preco) => ({ comissao: preco * (tarifa.pct / 100) + tarifa.fixa, frete: fretes.get(faixaDoEnvio(preco)) ?? null, freteReal: true, custo, impostoPct }));
  // Uma faixa acima da de hoje também: "daí para cima" só é verdade se a virada seguinte não derruba a margem.
  let ate = Math.min(Math.max(faixaDoEnvio(precoAtual), faixaDoEnvio(custo)) + 1, FAIXAS_DO_ENVIO.length), faixas: FaixaDePreco[] = [];
  await ler(faixaDoEnvio(custo), ate);
  for (let i = 0; i < 3 && ate <= FAIXAS_DO_ENVIO.length; i++, ate++) {
    await ler(ate, ate);
    faixas = calcular(ate);
    if (faixas[0]?.ate === null) break;
  }
  // A busca usou a tarifa do preço de hoje; o preço achado é conferido com a tarifa dele.
  for (const f of faixas) for (let i = 0; i < 10; i++) {
    const c = await contaEm(f.de);
    if (!c || margemVisivel(c.margem) >= MARGEM_DA_PROMOCAO) break;
    f.de = Math.round((f.de + 0.1) * 10) / 10;
  }
  return faixas.filter((f) => f.ate == null || f.de <= f.ate);
}

export const esquecerPromocoes = () => promocoesLidas.clear();
