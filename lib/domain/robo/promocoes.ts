/**
 * Entrar ou não numa promoção, com a regra do dono: só entra com pelo menos 10% de margem
 * (a mesma da extensão da aba de promoções). Cupom fica fora da conta. Puro: quem lê o
 * Mercado Livre é lib/robo/promocoes.ts, e o robô só recomenda.
 */
import { fmtBRL } from "../calc";
import { acabando, regraDoCheio } from "./estoque-acabando";
import type { FichaDoRobo } from "./ficha";
import type { EstoqueNoCanal } from "./montar-ads";
import { diaCurto, falaDoCheio, margemVisivel, pctBR } from "./regras-ads";

export const MARGEM_DA_PROMOCAO = 10;
/** Perto demais dos 10% para afirmar quando o frete é estimado. */
const FOLGA_DO_ESTIMADO = 1.5;
/** Preço parecido para quem compra: até 8% de diferença (a régua da extensão). */
const PRECO_PARECIDO = 0.08;

export type SituacaoDaPromocao = "ativa" | "programada" | "oferecida";
export type PromocaoLida = {
  id: string;
  tipo: string;
  nome: string;
  situacao: SituacaoDaPromocao;
  /** Preço final. null = quem escolhe é a loja. */
  preco: number | null;
  /** Quando a loja escolhe: o preço mais alto e o mais baixo que o ML aceita. */
  maximo: number | null;
  minimo: number | null;
  /** O que o ML paga do desconto, em reais por venda: volta como tarifa menor. */
  ajudaDoML: number;
  /** Dias "2026-03-20". Vazio = o ML não disse. */
  inicio: string;
  fim: string;
};

export type CustosNoPreco = { comissao: number; frete: number | null; /** O frete veio de pedido de verdade perto deste preço. */ freteReal: boolean; custo: number; impostoPct: number };
export type ContaDaPromocao = {
  preco: number;
  recebe: number;
  lucro: number;
  margem: number;
  /** Falso: o frete é estimado. */
  certa: boolean;
  /** Para mostrar a conta. A tarifa já vem com a ajuda do ML descontada. */
  partes: { tarifa: number; envio: number; custo: number; imposto: number };
};

/** Uma faixa de preços. `ate` null = daí para cima. */
export type FaixaDePreco = { de: number; ate: number | null };

export type AnuncioNaPromocao = {
  mlb: string;
  nome: string;
  /** O nome do produto no Estoque, sem o canal: liga com a campanha de Ads dele. */
  produto: string;
  canal: "full" | "agencias" | null;
  precoAtual: number;
  hoje: ContaDaPromocao | null;
  /** Os preços que deixam 10%, sem ajuda do ML, do mais alto para o mais baixo. Vazio = nenhum chega lá, ou não deu para calcular. */
  valem: FaixaDePreco[];
  semCusto: boolean;
  /** O preço sem promoção, e a conta nele. A conta só vem quando ele está em promoção e a pergunta é deste produto. */
  cheio?: number;
  noCheio?: ContaDaPromocao | null;
  /** O dono está vendendo barato de propósito, e por quê ("queima de preço e estoque"). */
  queima?: string;
  /** O ML não respondeu as promoções dele. */
  semLeitura?: boolean;
  promocoes: (PromocaoLida & { conta: ContaDaPromocao | null })[];
  /** O preço que a pessoa perguntou. */
  perguntado: ContaDaPromocao | null;
  /** Quando esse preço é o de uma promoção que o ML oferece. */
  promocaoPerguntada?: string;
};

/** A ficha do anúncio e as contas que a pessoa pode abrir. */
export type FichaDePromocao = FichaDoRobo & {
  produto: string; canal: AnuncioNaPromocao["canal"];
  /** Está em promoção agora: qual, por quanto, e quanto dá no preço cheio. */
  emPromocao?: { nome: string; preco: number; cheio: number; noCheio: ContaDaPromocao | null; queima?: string };
  /** É para sair da promoção: o estoque acaba antes de chegar mais. */
  tirar?: true;
  /** Até quanto dá para baixar: "O menor preço que deixa 10% é R$ 18,50." */
  precoMinimo?: string;
  contas?: { nome: string; situacao: SituacaoDaPromocao | "perguntada"; conta: ContaDaPromocao | null; veredicto: Veredicto | null; /** Sem conta: a loja escolhe o preço (e não falha de leitura). */ aberta?: boolean }[];
};
export type Veredicto = "pode" | "nao" | "limite";

const NOMES: Record<string, string> = {
  DEAL: "Campanha do Mercado Livre", MARKETPLACE_CAMPAIGN: "Campanha com ajuda do Mercado Livre", DOD: "Oferta do dia", LIGHTNING: "Oferta relâmpago", PRICE_DISCOUNT: "Desconto próprio", PRE_NEGOTIATED: "Desconto combinado",
  SELLER_CAMPAIGN: "Campanha da loja", SMART: "Campanha com ajuda do Mercado Livre", PRICE_MATCHING: "Preço para ganhar competitividade", PRICE_MATCHING_MELI_ALL: "Preço competitivo pago pelo Mercado Livre", UNHEALTHY_STOCK: "Liquidação de estoque do Full", BANK: "Desconto no Pix",
};
/** Cupom fica fora da conta (regra do dono), e desconto por quantidade não é um preço só. */
const FORA = new Set(["SELLER_COUPON_CAMPAIGN", "COUPON", "VOLUME"]);
const SITUACAO: Record<string, SituacaoDaPromocao> = { started: "ativa", active: "ativa", pending: "programada", scheduled: "programada", programmed: "programada", candidate: "oferecida" };

const numero = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const centavos = (v: number) => Math.round(v * 100) / 100;

/** A resposta de `seller-promotions/items/{MLB}`, só com o que serve para decidir. */
export function lerPromocoes(bruto: unknown): PromocaoLida[] {
  const lista = Array.isArray(bruto) ? bruto : Array.isArray((bruto as { results?: unknown[] } | null)?.results) ? (bruto as { results: unknown[] }).results : [];
  return lista.flatMap((x): PromocaoLida[] => {
    const p = (x ?? {}) as Record<string, unknown>, tipo = String(p.type ?? "").toUpperCase(), situacao = SITUACAO[String(p.status ?? "").toLowerCase()];
    if (!tipo || FORA.has(tipo) || !situacao) return [];
    const cheio = numero(p.original_price), pctDoML = numero(p.meli_percentage);
    return [{
      id: String(p.id ?? p.ref_id ?? tipo), tipo, nome: String(p.name ?? "").trim() || NOMES[tipo] || "Promoção", situacao,
      preco: numero(p.price), maximo: numero(p.max_discounted_price), minimo: numero(p.min_discounted_price),
      ajudaDoML: cheio && pctDoML ? centavos((cheio * pctDoML) / 100) : 0,
      inicio: String(p.start_date ?? "").slice(0, 10), fim: String(p.finish_date ?? p.end_date ?? "").slice(0, 10),
    }];
  });
}

export function contaNoPreco(preco: number, c: CustosNoPreco, ajudaDoML = 0): ContaDaPromocao | null {
  if (!(preco > 0) || !(c.custo > 0) || c.frete == null) return null;
  // A ajuda do ML vira desconto na tarifa, e não passa dela.
  const tarifa = Math.max(c.comissao - ajudaDoML, 0), imposto = preco * (c.impostoPct / 100), recebe = preco - tarifa - c.frete, lucro = recebe - c.custo - imposto;
  return { preco, recebe: centavos(recebe), lucro: centavos(lucro), margem: (lucro / preco) * 100, certa: c.freteReal, partes: { tarifa: centavos(tarifa), envio: c.frete, custo: centavos(c.custo), imposto: centavos(imposto) } };
}

/**
 * Os preços que deixam a margem pedida, de 10 em 10 centavos, do mais alto para o mais
 * baixo. Quase sempre é um pedaço só ("de R$ 18,50 para cima"), mas o envio pula na virada
 * de faixa: às vezes R$ 80 não dá e R$ 78,90 dá, e dizer só um dos dois seria errado.
 */
export function faixasQueDeixam(minima: number, piso: number, topo: number, custosEm: (preco: number) => CustosNoPreco | null): FaixaDePreco[] {
  const faixas: FaixaDePreco[] = [], comeco = Math.ceil(topo * 10);
  let aberta: FaixaDePreco | null = null;
  for (let decimos = comeco; decimos / 10 > piso; decimos--) {
    const preco = decimos / 10, custos = custosEm(preco), c = custos && contaNoPreco(preco, custos);
    if (!c || margemVisivel(c.margem) < minima) { aberta = null; continue; }
    if (aberta) aberta.de = preco;
    else faixas.push((aberta = { de: preco, ate: decimos === comeco ? null : preco }));
  }
  return faixas;
}

/** "pode", "nao" ou "limite" (perto demais dos 10% com frete estimado). */
export function veredictoDaMargem(c: ContaDaPromocao, minima = MARGEM_DA_PROMOCAO): Veredicto {
  const m = margemVisivel(c.margem);
  if (!c.certa && Math.abs(m - minima) < FOLGA_DO_ESTIMADO) return "limite";
  return m >= minima ? "pode" : "nao";
}

const sobra = (c: ContaDaPromocao) => `${c.lucro < 0 ? `você perde ${fmtBRL(-c.lucro)}` : c.lucro >= 1 && c.lucro < 2 ? `sobra ${fmtBRL(c.lucro)}` : `sobram ${fmtBRL(c.lucro)}`} por venda, ${pctBR(c.margem)} de margem`;
const recebendo = (c: ContaDaPromocao) => `A ${fmtBRL(c.preco)} você recebe ${fmtBRL(c.recebe)} e ${sobra(c)}.`;
/** " O menor preço que deixa 10% é R$ 18,50.", ou os dois pedaços quando o envio muda no meio. */
function quaisValem(f: readonly FaixaDePreco[]): string {
  if (!f.length) return "";
  const [alta, baixa] = f;
  if (!baixa && alta.ate == null) return ` O menor preço que deixa ${MARGEM_DA_PROMOCAO}% é ${fmtBRL(alta.de)}.`;
  const texto = (x: FaixaDePreco) => (x.ate == null ? `de ${fmtBRL(x.de)} para cima` : `de ${fmtBRL(x.de)} a ${fmtBRL(x.ate)}`);
  return ` Deixam ${MARGEM_DA_PROMOCAO}% os preços ${texto(alta)}${baixa ? `, ou ${texto(baixa)}, em que o envio é mais barato` : ""}.`;
}
const REGRA = `Só entra em promoção que deixa pelo menos ${MARGEM_DA_PROMOCAO}%. Cupom fica fora da conta.`;
const CONFERIR = "Confira a marca da extensão nessa promoção, na aba de promoções do Mercado Livre, antes de entrar: lá aparece a margem exata.";
const ate = (p: PromocaoLida) => (p.fim ? ` até ${diaCurto(p.fim)}` : "");

function promocaoAtiva(a: AnuncioNaPromocao): FichaDePromocao["emPromocao"] {
  const ativa = a.promocoes.filter((p) => p.situacao === "ativa" && p.preco != null).sort((x, y) => x.preco! - y.preco!)[0], cheio = a.cheio ?? a.precoAtual;
  return ativa || cheio - a.precoAtual > 0.009 ? { nome: ativa?.nome ?? "", preco: ativa?.preco ?? a.precoAtual, cheio, noCheio: a.noCheio ?? null, ...(a.queima ? { queima: a.queima } : {}) } : undefined;
}
const daFicha = (a: AnuncioNaPromocao) => { const emPromocao = promocaoAtiva(a); return { id: a.mlb, nome: a.nome, produto: a.produto, canal: a.canal, regra: REGRA, avisos: [] as string[], ...(emPromocao ? { emPromocao } : {}), ...(a.valem.length ? { precoMinimo: quaisValem(a.valem).trim() } : {}) }; };

/** A pessoa disse o preço: entra ou não entra. */
function doPreco(a: AnuncioNaPromocao, c: ContaDaPromocao): FichaDePromocao {
  const v = veredictoDaMargem(c), base = daFicha(a), em = a.promocaoPerguntada ? `É a "${a.promocaoPerguntada}". ` : "";
  if (v === "limite") return { ...base, grupo: "conferir", titulo: `No limite: ${pctBR(c.margem)}`, porque: `${em}${recebendo(c)} O envio aqui é o da tabela do Mercado Livre, porque ainda não teve venda nesta faixa de preço.`, avisos: [CONFERIR] };
  if (v === "pode") return { ...base, grupo: "mexer", titulo: `Pode entrar a ${fmtBRL(c.preco)}`, porque: `${em}${recebendo(c)}` };
  return { ...base, grupo: "deixar", titulo: `Não entre a ${fmtBRL(c.preco)}`, porque: `${em}${recebendo(c)}${quaisValem(a.valem)}`, avisos: a.queima ? [`Este produto está em ${a.queima}: se a ideia é vender barato, quem decide é o Cauã.`] : [] };
}

type ComConta = PromocaoLida & { conta: ContaDaPromocao };
const temConta = (p: AnuncioNaPromocao["promocoes"][number]): p is ComConta => p.conta != null;

/** Sem preço: olha o que está ativo e o que o ML oferece, e diz o que fazer. */
/** Bem mais barato para quem compra, deixando quase o mesmo por venda: é o que a ajuda do ML permite. */
const BARATEIA = { preco: 0.95, lucro: 0.9 };
function comAjuda(boas: readonly ComConta[], hoje: ContaDaPromocao): string[] {
  const x = boas.filter((p) => p.ajudaDoML > 0 && p.conta.preco <= hoje.preco * BARATEIA.preco && p.conta.lucro >= hoje.lucro * BARATEIA.lucro).sort((p, q) => q.conta.lucro - p.conta.lucro)[0];
  return x ? [`Em "${x.nome}" o preço cai para ${fmtBRL(x.conta.preco)} e sobra ${fmtBRL(x.conta.lucro)} por venda, porque o Mercado Livre paga parte. Veja com o Cauã se vale trocar.`] : [];
}

function doAnuncio(a: AnuncioNaPromocao): FichaDePromocao {
  const base = daFicha(a);
  const ativas = a.promocoes.filter((p) => p.situacao === "ativa").filter(temConta).sort((x, y) => x.conta.preco - y.conta.preco), ativa = ativas[0];
  const ofertas = a.promocoes.filter((p) => p.situacao === "oferecida").filter(temConta).sort((x, y) => y.conta.lucro - x.conta.lucro);
  const boas = ofertas.filter((p) => veredictoDaMargem(p.conta) === "pode"), melhor = boas[0];
  // As que deixam a loja escolher o preço: servem se o ML aceita um preço que deixe 10%.
  const abertas = a.promocoes.filter((p) => p.situacao === "oferecida" && p.preco == null).flatMap((p) => {
    const f = a.valem.map((x) => ({ de: Math.max(x.de, p.minimo ?? 0), ate: Math.min(x.ate ?? Infinity, p.maximo ?? Infinity) })).find((x) => x.de <= x.ate);
    return f ? [{ nome: p.nome, ...f }] : [];
  });
  // Tem preço e não deu para fazer a conta: dizer "não vale" seria chute.
  const semConta = a.promocoes.filter((p) => p.preco != null && !p.conta && p.situacao !== "programada");

  if (ativa && veredictoDaMargem(ativa.conta) !== "nao") {
    const troca = boas.find((p) => p.conta.lucro - ativa.conta.lucro >= 0.05 && Math.abs(p.conta.preco - ativa.conta.preco) / ativa.conta.preco <= PRECO_PARECIDO);
    if (troca) {
      return { ...base, grupo: "mexer", titulo: `Dá para ganhar mais em "${troca.nome}"`, porque: `Hoje ele está em "${ativa.nome}". ${recebendo(ativa.conta)} Na outra: ${recebendo(troca.conta)} São ${fmtBRL(troca.conta.lucro - ativa.conta.lucro)} a mais por venda, com preço parecido.` };
    }
    return { ...base, grupo: "deixar", titulo: "Já está numa promoção boa", porque: `${ativa.nome}${ate(ativa)}. ${recebendo(ativa.conta)}`, avisos: comAjuda(boas, ativa.conta) };
  }
  if (ativa && a.queima) return { ...base, grupo: "deixar", titulo: `Está abaixo de ${MARGEM_DA_PROMOCAO}% de propósito`, porque: `${ativa.nome}${ate(ativa)}. ${recebendo(ativa.conta)}`, regra: `Este produto está em ${a.queima}, por decisão do Cauã. Deixe como está.` };
  if (ativa) {
    return {
      ...base, grupo: "conferir", titulo: `A promoção ativa deixa menos de ${MARGEM_DA_PROMOCAO}%`, porque: `${ativa.nome}${ate(ativa)}. ${recebendo(ativa.conta)}${quaisValem(a.valem)}`,
      avisos: ["Fale com o Cauã antes de sair dela: ele pode estar queimando este estoque."],
    };
  }
  if (semConta.length && !melhor) return { ...base, grupo: "conferir", titulo: "Não consegui fazer a conta", porque: `O Mercado Livre não informou a tarifa ou o envio de "${semConta[0].nome}" agora. Pergunte de novo em um minuto.`, regra: "" };
  if (melhor) {
    return { ...base, grupo: "mexer", titulo: `Pode entrar em "${melhor.nome}"`, porque: `${recebendo(melhor.conta)}${melhor.ajudaDoML ? ` O Mercado Livre paga ${fmtBRL(melhor.ajudaDoML)} do desconto.` : ""}${boas.length > 1 ? ` Das ${ofertas.length} ofertas, é a que deixa mais.` : ""}` };
  }
  if (abertas.length) {
    const [x] = abertas;
    return { ...base, grupo: "mexer", titulo: `Pode entrar ${x.ate === Infinity ? `com ${fmtBRL(x.de)} ou mais` : `de ${fmtBRL(x.de)} a ${fmtBRL(x.ate)}`}`, porque: `Em "${x.nome}" é a loja que escolhe o preço.${quaisValem(a.valem)}${x.ate !== Infinity && x.ate > x.de ? " Comece mais perto do maior, e só desça se não vender." : ""}` };
  }
  const duvida = ofertas.find((p) => veredictoDaMargem(p.conta) === "limite");
  if (duvida) return { ...base, grupo: "conferir", titulo: `"${duvida.nome}" está no limite: ${pctBR(duvida.conta.margem)}`, porque: `${recebendo(duvida.conta)} O envio aqui é o da tabela do Mercado Livre, porque ainda não teve venda nesta faixa de preço.`, avisos: [CONFERIR] };
  if (ofertas.length) return { ...base, grupo: "deixar", titulo: ofertas.length === 1 ? "Não entre na que o ML oferece" : `Não entre em nenhuma das ${ofertas.length} que o ML oferece`, porque: `A melhor é "${ofertas[0].nome}". ${recebendo(ofertas[0].conta)}${quaisValem(a.valem)}` };
  return { ...base, grupo: "deixar", titulo: "O ML não oferece promoção com preço para ele agora", porque: a.hoje ? `Hoje ele está a ${fmtBRL(a.precoAtual)}, e ${sobra(a.hoje)}.` : `Hoje ele está a ${fmtBRL(a.precoAtual)}.` };
}

const ORDEM = { mexer: 0, conferir: 1, esperar: 2, deixar: 3 };

/** Todas as contas do anúncio, da que deixa mais para a que deixa menos. */
function contasDe(a: AnuncioNaPromocao): FichaDePromocao["contas"] {
  const linha = (nome: string, situacao: SituacaoDaPromocao | "perguntada", conta: ContaDaPromocao | null) => ({ nome, situacao, conta, veredicto: conta && veredictoDaMargem(conta) });
  return [
    ...(a.perguntado ? [linha(a.promocaoPerguntada ?? "O preço que você perguntou", "perguntada", a.perguntado)] : []),
    ...a.promocoes.filter((p) => !(a.promocaoPerguntada && p.nome === a.promocaoPerguntada && p.conta?.preco === a.perguntado?.preco))
      .map((p) => ({ ...linha(p.nome, p.situacao, p.conta), ...(p.preco == null ? { aberta: true } : {}) })).sort((x, y) => (y.conta?.lucro ?? -Infinity) - (x.conta?.lucro ?? -Infinity)),
  ];
}

export function decidirPromocoes(anuncios: readonly AnuncioNaPromocao[]): FichaDePromocao[] {
  const fichas = anuncios.map((a): FichaDePromocao => {
    const fora = (titulo: string, porque: string, regra: string): FichaDePromocao => ({ ...daFicha(a), grupo: "conferir", titulo, porque, regra });
    if (a.semCusto) return fora("Falta o custo do produto", "Sem o custo cadastrado no Estoque não dá para saber a margem de nenhuma promoção.", "Cadastre o custo antes de entrar. Se não souber qual é, fale com o Cauã.");
    if (a.semLeitura && !a.perguntado) return fora("O Mercado Livre não respondeu as promoções dele", "Pergunte de novo em um minuto.", "");
    return { ...(a.perguntado ? doPreco(a, a.perguntado) : doAnuncio(a)), contas: contasDe(a) };
  });
  // Dois anúncios do mesmo produto com a mesma resposta: uma ficha basta. Com respostas diferentes, o número diz qual é qual.
  const vistas = new Set<string>(), unicas = fichas.filter((f) => { const k = `${f.nome}|${f.titulo}|${f.porque}`; return vistas.has(k) ? false : (vistas.add(k), true); });
  return unicas.map((f) => (unicas.filter((x) => x.nome === f.nome).length > 1 ? { ...f, nome: `${f.nome} (anúncio #${f.id.replace(/^MLB/, "")})` } : f)).sort((x, y) => ORDEM[x.grupo] - ORDEM[y.grupo]);
}

/**
 * O estoque antes da promoção: acabando sem nada chegando a tempo, quem está sai e quem não
 * está não entra (estoque-acabando.ts). Só a queima de estoque decidida pelo dono fica.
 */
export function segurarPorEstoque(fichas: readonly FichaDePromocao[], estoques: readonly EstoqueNoCanal[], hoje: string): FichaDePromocao[] {
  return fichas.map((f): FichaDePromocao => {
    const e = estoques.find((x) => x.canal === f.canal && x.produto === f.produto), porque = e && acabando(e, hoje), p = f.emPromocao;
    if (!e || !porque || e.queima || p?.queima) return f;
    if (p) {
      return {
        ...f, grupo: "mexer", tirar: true, titulo: "Tire da promoção e deixe no preço cheio", regra: regraDoCheio(), avisos: [],
        porque: `${porque} Hoje ele está ${p.nome ? `em "${p.nome}"` : "em promoção"}, a ${fmtBRL(p.preco)}. ${p.noCheio ? `No preço cheio, ${fmtBRL(p.cheio)}, ${sobra(p.noCheio)}. Se não vender, o estoque dura ${e.estoque!.chegando ? "até chegar mais" : "mais tempo"}.` : `O preço cheio é ${fmtBRL(p.cheio)}. ${falaDoCheio(e.estoque!)}`}`,
      };
    }
    // Já não valia pela conta: o "não" de antes explica melhor.
    if (f.grupo === "deixar" || !f.contas) return f;
    return { ...f, grupo: "deixar", titulo: "Não entre agora", porque: `${porque} Promoção vende mais rápido, e ele acaba antes. Deixe no preço cheio até chegar mais.`, regra: regraDoCheio(), avisos: [] };
  }).sort((x, y) => ordemDe(x) - ordemDe(y));
}
const ordemDe = (f: FichaDePromocao) => (f.tirar ? -1 : ORDEM[f.grupo]);

/** "Qual o preço mínimo do coador?": só o preço, anúncio por anúncio. */
export function textoDoMinimo(fichas: readonly FichaDePromocao[]): string {
  if (!fichas.length) return "Não achei anúncio ativo deste produto.";
  const linhas = fichas.map((f) => ({ f, frase: f.precoMinimo ?? "Não deu para fazer a conta agora." }));
  const texto = linhas.length === 1 ? linhas[0].frase : linhas.map((x) => `• ${x.f.nome}: ${x.frase}`).join("\n");
  return `${texto}\n\nEsse é o mínimo para entrar em promoção. Mudar o preço cheio é com o Cauã.`;
}

export function textoDasPromocoes(fichas: readonly FichaDePromocao[], preco: number | null): string {
  const n = (g: FichaDePromocao["grupo"]) => fichas.filter((f) => f.grupo === g && !f.tirar).length, pode = n("mexer"), conferir = n("conferir"), nao = n("deixar"), tirar = fichas.filter((f) => f.tirar).length;
  if (!fichas.length) return "Não achei anúncio ativo deste produto.";
  if (tirar === fichas.length) return `${preco != null ? "Não. " : ""}O estoque está acabando: tire da promoção e deixe no preço cheio.`;
  if (preco != null) {
    if (fichas.length === 1) return pode ? "Pode entrar." : conferir ? "Está no limite. Confira antes." : "Não entre.";
    if (!pode && !conferir) return "Não entre em nenhum dos anúncios.";
    if (!nao && !conferir && !tirar) return "Pode entrar.";
    return "Depende do anúncio. Veja cada um:";
  }
  if (fichas.length === 1) return pode ? "Tem promoção que vale." : conferir ? "Confira antes de mexer." : "Não tem promoção para entrar agora.";
  const doEstoque = tirar ? `${tirar} para tirar da promoção, porque o estoque está acabando. ` : "";
  return `${doEstoque}${pode ? `${pode} ${pode === 1 ? "anúncio pode" : "anúncios podem"} entrar em promoção` : "Nenhum anúncio tem promoção nova que valha"}${conferir ? `, ${conferir} para conferir` : ""} e ${nao} para deixar como está.`;
}
