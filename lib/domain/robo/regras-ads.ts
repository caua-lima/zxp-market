/**
 * AS DECISÕES DE ADS DO ROBÔ, com as regras que o dono ditou em 27/12/2026.
 *
 * O robô existe para a operação ser tocada do jeito dele quando ele não está. Por
 * isso quem decide é esta conta, e não a IA: a IA só entende a pergunta e explica.
 * A mesma campanha com os mesmos números dá sempre a mesma resposta, e cada regra
 * tem teste.
 *
 * O NÚMERO QUE MANDA é a margem da venda DIRETA da publicidade nos últimos 5 dias
 * ("é isso que é analisado"). A margem do anúncio inteiro fica de fora de propósito:
 * ela esconde a campanha que não se paga.
 *
 * Puro: sem banco, sem rede, sem relógio. Quem junta os dados é lib/robo/ads.ts.
 */
import { fmtBRL } from "../calc";
import { somarDias } from "../periodos";

export type RegrasAds = {
  /** Quantos dias entram na análise, contando hoje. */
  dias: number;
  /** Margem direta até aqui (inclusive) sobe o ROAS. */
  margemRuim: number;
  /** Abaixo daqui, com lucro, a subida é maior. */
  margemApertada: number;
  /** Margem direta acima daqui dá para soltar. */
  margemBoa: number;
  /** Quanto o ROAS objetivo sobe em cada faixa. */
  subida: { prejuizo: number; apertada: number; ruim: number };
  /** A subida quando ela também gasta `pertoDoLimite` da verba ou mais: a verba fica, e não espera os dias (dono, 30/12/2026). */
  subidaForte: { prejuizo: number; ruim: number };
  /** Quanto o ROAS objetivo desce quando dá para soltar. */
  descida: number;
  /** Dias sem mexer de novo depois de mudar o ROAS (e a verba, quando é ela que muda). */
  espera: number;
  /** Com margem boa não há pressa: espera os dias do selo "Aprendendo" do Mercado Livre (dono, 31/12/2026). */
  esperaBoa: number;
  /** Só solta o ROAS com folga: a partir desta margem, em %, e com estas vendas na janela. Menos que isso o ganho é pequeno e recomeça o aprendizado (dono, 31/12/2026). */
  margemComFolga: number;
  vendasParaSoltar: number;
  /** Fração da verba do dia a partir da qual a margem ruim pede a subida forte do ROAS. */
  pertoDoLimite: number;
  /** Fração da verba do dia a partir da qual é a verba que segura a campanha. */
  bateNoLimite: number;
  /** Quanto a verba do dia sobe ou desce, em reais: até `verbaGrande` por dia, e daí para cima. */
  passoDaVerba: number;
  passoDaVerbaGrande: number;
  verbaGrande: number;
  verbaMinima: number;
  /** Até quantos dias de vida o produto é novo. */
  diasDeProdutoNovo: number;
  /** Menos cliques que isto na janela: quase não aparece. */
  poucosCliques: number;
  /** Estoque do canal, em dias de venda, abaixo do qual ele está acabando: sai da promoção. */
  estoqueAcabando: number;
  /** O ROAS objetivo mais alto que o Mercado Livre aceita. */
  roasMaximo: number;
};

export const REGRAS_ADS: RegrasAds = {
  dias: 5,
  margemRuim: 6,
  margemApertada: 3,
  margemBoa: 10,
  subida: { prejuizo: 1.5, apertada: 1, ruim: 0.5 },
  subidaForte: { prejuizo: 3, ruim: 2 },
  descida: 0.5,
  espera: 5,
  esperaBoa: 7,
  margemComFolga: 12,
  vendasParaSoltar: 8,
  pertoDoLimite: 0.7,
  bateNoLimite: 0.9,
  passoDaVerba: 10,
  passoDaVerbaGrande: 15,
  verbaGrande: 50,
  verbaMinima: 10,
  diasDeProdutoNovo: 60,
  poucosCliques: 10,
  estoqueAcabando: 5,
  roasMaximo: 35,
};

/** Uma mudança de verdade na campanha, no dia de Brasília. */
export type Mexida = { dia: string; /** Hora de Brasília da mudança, com fração: 9,5 = 9h30. */ hora?: number; de: number | null; para: number | null };

export type EstoqueDaCampanha = {
  /** Unidades no canal da campanha (Full ou agências). */
  unidades: number;
  /** Dias de venda que isso dá. null = não vendeu, então não dá para medir. */
  dias: number | null;
  /** O que já está a caminho desse canal. */
  chegando: { dia: string; unidades: number } | null;
  /** Campanha com mais de um produto: o que está mais perto de acabar. */
  curto?: { nome: string; unidades: number; dias: number | null; /** Acaba antes de chegar mais, e está em promoção. */ tirar?: EmPromocao };
  /** Campanha do Full: unidades em casa, que dá para mandar para lá. */
  emCasa?: number;
};

/** O preço de hoje, menor que o cheio. `anuncios`: quantos anúncios do produto estão assim no canal. */
export type EmPromocao = { preco: number; cheio: number; anuncios: number; /** Campanha com mais de um produto: o preço é o de um só, e não serve de exemplo. */ varios?: true };

/** Um pedido do dono para uma campanha só. Enquanto vale, ninguém mexe nela. */
export type Recado = { texto: string; /** Último dia em que vale. null = até ele tirar. */ ate: string | null };

export type CampanhaDoRobo = {
  id: string;
  nome: string;
  /** Os produtos dentro dela, pelo nome do Estoque: é assim que a pessoa pergunta. */
  produtos: string[];
  status: "ativa" | "pausada" | "desconhecida";
  canal: "full" | "agencias" | null;
  /** Anúncios dentro da campanha, como o painel conta. null = o ML não disse. */
  anuncios: number | null;
  verba: number;
  roasAlvo: number;
  gasto: number;
  cliques: number;
  impressoes: number;
  receitaDireta: number;
  /** Unidades vendidas pelo clique, como o painel conta. */
  vendasDiretas: number;
  lucroDireto: number | null;
  /** Margem da venda direta depois do Ads, em %. null = sem venda direta ou sem custo. */
  margemDireta: number | null;
  /** Margem do produto antes do Ads, em %. */
  margemAntesAds: number | null;
  /** Quanto uma venda deixa antes do Ads, em reais. */
  lucroDeUmaVenda: number | null;
  /** O produto não tem custo cadastrado: não há lucro a afirmar. */
  semCusto: boolean;
  /** O ML ainda não contou as vendas de ontem. */
  faltaOntem: boolean;
  /** O anúncio roda em mais de uma campanha, e a venda desta é uma divisão pelo gasto. */
  vendaEstimada?: boolean;
  mudouRoas: Mexida | null;
  mudouVerba: Mexida | null;
  /** A última mudança de qualquer tipo, anúncio inclusive: a data do selo "Aprendendo". Sem o campo, vale a mais nova das duas de cima. */
  mudou?: Mexida | null;
  /** Dias desde que o produto começou a ser vendido. null = não sei. */
  diasDoProduto: number | null;
  /** null = não consegui ler. */
  estoque: EstoqueDaCampanha | null;
  /** null = o produto está no preço cheio. Sem o campo = não deu para saber. */
  promocao?: EmPromocao | null;
  /** O dono está vendendo barato de propósito, e por quê: não se tira da promoção. */
  queima?: string;
  recado?: Recado | null;
  /** O que o dono já respondeu sobre ela, sem mudar a decisão. */
  notas?: string[];
};

export type AcaoAds = "subir_roas" | "baixar_roas" | "subir_verba" | "cortar_verba" | "tirar_promocao" | "esperar" | "deixar" | "conferir" | "falar";
/** Como a lista se organiza: o que fazer agora, o que esperar, o que não tocar e o que é do dono. */
export type GrupoDaDecisao = "mexer" | "esperar" | "deixar" | "conferir";

export type DecisaoAds = {
  id: string;
  nome: string;
  acao: AcaoAds;
  grupo: GrupoDaDecisao;
  /** A ordem, pronta para fazer: "Suba o ROAS objetivo de 17,9 para 18,4". */
  titulo: string;
  /** O motivo, com os números desta campanha. */
  porque: string;
  /** A regra do dono que decidiu. */
  regra: string;
  de: number | null;
  para: number | null;
  /** Dia em que dá para olhar esta campanha de novo. */
  olharDeNovo: string | null;
  avisos: string[];
  /** O que as mudanças já feitas dizem deste movimento (historico-ficha.ts). Não muda a decisão. */
  historico?: string[];
  /** Quem decidiu foi o estoque acabando: ROAS e verba ficam parados, porque ele acaba antes de dar para ver o resultado. */
  porEstoque?: true;
};

const DIA_MS = 86_400_000;
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / DIA_MS);

export const roasBR = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const pctBR = (v: number) => `${(Math.round(v * 10) / 10 || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace("-", "−")}%`;
export const verbaBR = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
/** Unidades, e não "vendas": uma compra pode levar duas. */
export const unidades = (n: number) => (n === 1 ? "1 unidade" : `${n} unidades`);
const dias = (n: number) => (n === 1 ? "1 dia" : `${n} dias`);
/** Quanto o estoque dura, sem nunca dizer "0 dias". */
export const duracao = (n: number) => (n < 1 ? "menos de 1 dia" : dias(Math.floor(n)));
const falta = (n: number) => (n === 1 ? "Falta 1 dia" : `Faltam ${n} dias`);

/** A margem como a tela mostra (uma casa): a regra não pode discordar do número que a pessoa lê. */
export const margemVisivel = (m: number) => Math.round(m * 10) / 10 || 0;

/** Quanto subir o ROAS para esta margem. Zero = não é caso de subir. */
export function passoDaSubida(margem: number, r: RegrasAds = REGRAS_ADS): number {
  const m = margemVisivel(margem);
  if (m < 0) return r.subida.prejuizo;
  if (m < r.margemApertada) return r.subida.apertada;
  return m <= r.margemRuim ? r.subida.ruim : 0;
}

/** A subida de quem está ruim e gasta perto do limite do dia. Zero = não é caso de subir. */
export function passoForte(margem: number, r: RegrasAds = REGRAS_ADS): number {
  const m = margemVisivel(margem);
  return m < 0 ? r.subidaForte.prejuizo : m <= r.margemRuim ? r.subidaForte.ruim : 0;
}

/** De quanto em quanto a verba do dia muda: R$ 10 na pequena, R$ 15 na grande (dono, 30/12/2026). */
export const passoDaVerbaDe = (verba: number, r: RegrasAds = REGRAS_ADS) => (verba >= r.verbaGrande ? r.passoDaVerbaGrande : r.passoDaVerba);

/**
 * A verba que faz a campanha gastar menos. Quase nenhuma gasta a verba inteira, e tirar R$ 10
 * de uma verba que sobra não muda nada: tem que ficar abaixo do que ela gasta por dia.
 * null = já está no mínimo, ou gasta tão pouco que não há o que cortar.
 */
export function verbaQueSegura(verba: number, porDia: number, r: RegrasAds = REGRAS_ADS): number | null {
  const abaixoDoGasto = Math.floor((porDia * 0.8) / 5) * 5, nova = Math.max(Math.min(verba - passoDaVerbaDe(verba, r), abaixoDoGasto), r.verbaMinima);
  return nova < verba && nova < porDia ? nova : null;
}

/** O que a regra manda para uma margem solta, sem saber de qual campanha: "4%, o que eu faço?". `passou`: é mais que isso. */
export function oQueFazerComMargem(margem: number, r: RegrasAds = REGRAS_ADS, passou = false): string {
  const passo = passoDaSubida(margem, r), m = `${passou ? "mais de " : ""}${pctBR(margem)}`;
  if (passo) return `Com ${m} de margem na venda direta dos últimos ${r.dias} dias, suba o ROAS objetivo ${roasBR(passo)} e espere ${r.espera} dias. Se ela gasta ${Math.round(r.pertoDoLimite * 100)}% da verba do dia ou mais, suba ${roasBR(passoForte(margem, r))} e deixe a verba como está.`;
  if (margemVisivel(margem) + (passou ? 0.1 : 0) <= r.margemBoa) return `Com ${m} de margem na venda direta dos últimos ${r.dias} dias, não mexa. Só acompanhe.`;
  if (margemVisivel(margem) < r.margemComFolga) return `Com ${m} de margem na venda direta dos últimos ${r.dias} dias, a campanha está boa: mantenha o ROAS. Só baixa ${roasBR(r.descida)} a partir de ${r.margemComFolga}%, com ${r.vendasParaSoltar} vendas ou mais: com pouca folga o ganho é pequeno. Se ela bate no limite do dia, aumente a verba: ${verbaBR(r.passoDaVerba)}, ou ${verbaBR(r.passoDaVerbaGrande)} se ela já é de ${verbaBR(r.verbaGrande)} ou mais.`;
  return `Com ${m} de margem na venda direta dos últimos ${r.dias} dias e ${r.vendasParaSoltar} vendas ou mais, dá para baixar o ROAS objetivo ${roasBR(r.descida)} e vender mais. Se a campanha bate no limite do dia, aumente a verba em vez disso: ${verbaBR(r.passoDaVerba)}, ou ${verbaBR(r.passoDaVerbaGrande)} se ela já é de ${verbaBR(r.verbaGrande)} ou mais. Se ela foi mudada há menos de ${r.esperaBoa} dias, espere completar.`;
}

/** Quanto da verba do dia ela gasta, em fração. `diasPassados` conta o pedaço de hoje. */
export function usoDaVerba(c: Pick<CampanhaDoRobo, "gasto" | "verba">, diasPassados: number): number | null {
  return c.verba > 0 && diasPassados > 0 ? c.gasto / diasPassados / c.verba : null;
}

export type Momento = {
  /** O dia de hoje em Brasília. */
  hoje: string;
  /** Quanto da janela já passou, em dias: 4,5 ao meio-dia do quinto dia. */
  diasPassados: number;
  /** Hora de Brasília agora, com fração. */
  hora?: number;
};

/** O pedaço do dia que já passou não pode ser zero: à meia-noite a conta por dia explodiria. */
export function momentoDe(hoje: string, hora: number, r: RegrasAds = REGRAS_ADS): Momento {
  return { hoje, diasPassados: r.dias - 1 + Math.min(Math.max(hora / 24, 0.05), 1), hora };
}

/**
 * Os 5 dias são inteiros, de hora a hora: mudou em 26/12 às 9h37, libera em 31/12 às 9h37.
 * Contar só a virada do dia liberava à meia-noite, com 4 dias e meio (dono, 31/12/2026).
 */
export function aindaEspera(x: Mexida | null, m: Momento, r: RegrasAds = REGRAS_ADS, espera = r.espera): boolean {
  if (!x) return false;
  const d = diasEntre(x.dia, m.hoje);
  return d < espera || (d === espera && x.hora != null && m.hora != null && m.hora < x.hora);
}
const ultimaMexida = (c: CampanhaDoRobo): Mexida | null =>
  c.mudou ?? [c.mudouRoas, c.mudouVerba].filter((x) => x != null).sort((a, b) => b.dia.localeCompare(a.dia) || (b.hora ?? 0) - (a.hora ?? 0))[0] ?? null;
/** Quantos dias esta campanha espera depois de uma mudança, pela margem de agora. */
export const diasDeEspera = (c: Pick<CampanhaDoRobo, "margemDireta">, r: RegrasAds = REGRAS_ADS) => (c.margemDireta != null && margemVisivel(c.margemDireta) > r.margemBoa ? r.esperaBoa : r.espera);
/** Campanha boa em que mexer não traria ganho que se note. */
export const MANTENHA = "Mantenha como está";
/** "Espere até 31/12", ou a hora quando já é hoje. */
function tituloDaEspera(x: Mexida, m: Momento, libera: string): string {
  if (libera !== m.hoje || x.hora == null) return `Espere até ${diaCurto(libera)}`;
  // Arredonda para cima: na hora escrita, já liberou.
  const min = Math.ceil(x.hora * 60);
  return `Espere até hoje, às ${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
}

/** "o Full dá para 3 dias (5 un) e não vi nada a caminho", quando o estoque acaba antes de a reposição chegar. */
export function acabandoSemReposicao(e: EstoqueDaCampanha, canal: CampanhaDoRobo["canal"], hoje: string, r: RegrasAds = REGRAS_ADS): string | null {
  if (e.unidades <= 0 || e.dias == null || e.dias >= r.estoqueAcabando) return null;
  if (e.chegando && e.chegando.dia <= somarDias(hoje, Math.max(Math.floor(e.dias), 0))) return null;
  return `O estoque ${canal === "full" ? "do Full" : "das agências"} dá para ${duracao(e.dias)} (${e.unidades} un) e ${e.chegando ? `a reposição só chega em ${diaCurto(e.chegando.dia)}` : "não vi nada a caminho"}.`;
}

/** "Hoje está a R$ 19,90 na promoção, e o preço cheio é R$ 29,90." */
export const falaDaPromocao = (p: EmPromocao) => (p.varios ? `Tem ${p.anuncios === 1 ? "1 anúncio dela" : `${p.anuncios} anúncios dela`} em promoção.` : `Hoje está a ${fmtBRL(p.preco)} na promoção, e o preço cheio é ${fmtBRL(p.cheio)}.${p.anuncios > 1 ? ` São ${p.anuncios} anúncios dele em promoção: tire todos.` : ""}`);
/** Por que o preço cheio, quando o estoque não chega até a reposição. */
export const falaDoCheio = (e: EstoqueDaCampanha) => `No preço cheio, se vender, a margem é bem maior. Se não vender, o estoque dura ${e.chegando ? "até chegar mais" : "mais tempo"}.`;

export function decidir(c: CampanhaDoRobo, m: Momento, r: RegrasAds = REGRAS_ADS): DecisaoAds {
  const avisos: string[] = [...(c.notas ?? [])];
  const saida = (d: Omit<DecisaoAds, "id" | "nome" | "avisos" | "de" | "para" | "olharDeNovo"> & Partial<Pick<DecisaoAds, "de" | "para" | "olharDeNovo">>): DecisaoAds =>
    ({ id: c.id, nome: c.nome, de: null, para: null, olharDeNovo: null, avisos, ...d });

  const janela = `nos últimos ${r.dias} dias`;
  const desde = (x: Mexida | null) => (x ? diasEntre(x.dia, m.hoje) : null);
  const diasDoRoas = desde(c.mudouRoas);
  const roasRecente = aindaEspera(c.mudouRoas, m, r);
  const verbaRecente = aindaEspera(c.mudouVerba, m, r);
  const uso = usoDaVerba(c, m.diasPassados);
  const porDia = m.diasPassados > 0 ? c.gasto / m.diasPassados : 0;
  const proximaOlhada = somarDias(m.hoje, r.espera);

  // ── O dono falou desta campanha: vale mais que a regra ───────────────────
  if (c.recado && (c.recado.ate == null || c.recado.ate >= m.hoje)) {
    return saida({
      acao: "deixar", grupo: "deixar", titulo: c.recado.ate ? `Não mexa até ${diaCurto(c.recado.ate)}` : "Não mexa",
      porque: `Recado do Cauã: "${c.recado.texto}"`,
      regra: "Recado do Cauã para esta campanha vale mais que a regra geral.", olharDeNovo: c.recado.ate ? somarDias(c.recado.ate, 1) : null,
    });
  }

  // ── Sem o que decidir ────────────────────────────────────────────────────
  if (c.status === "pausada") {
    return saida({
      acao: "falar", grupo: "conferir", titulo: "Está pausada",
      porque: `Campanha pausada não gasta e não vende pelo Ads. O robô não sabe por que ela foi pausada.${c.estoque && c.estoque.unidades > 0 ? ` Se foi por falta de estoque, agora tem ${c.estoque.unidades} un ${c.canal === "full" ? "no Full" : "nas agências"}.` : ""}`,
      regra: "Só ative de novo depois de falar com o Cauã.",
    });
  }
  const e = c.estoque, onde = c.canal === "full" ? "no Full" : "nas agências";
  if (c.anuncios === 0 && !(e && e.unidades <= 0)) {
    return saida({
      acao: "conferir", grupo: "conferir", titulo: "Está sem nenhum anúncio dentro",
      porque: `Sem anúncio dentro, a campanha não aparece para ninguém. ${e ? `Não é falta de estoque: tem ${e.unidades} un ${onde}.` : "O motivo mais comum é o produto ter ficado sem estoque."}`,
      regra: e ? "O anúncio saiu da campanha. Fale com o Cauã." : "Veja o estoque deste produto. Se tem estoque e o anúncio saiu da campanha, fale com o Cauã.",
    });
  }

  // ── Estoque acabando: preço cheio, com o Ads ligado (dono, 28/12/2026) ─────────────────────────
  if (e && e.unidades <= 0) {
    const paraMandar = c.canal === "full" && !e.chegando && e.emCasa ? e.emCasa : 0, chega = e.chegando;
    if (paraMandar) avisos.push(`Tem ${paraMandar} un em casa. Agende a coleta do Full hoje.`);
    // Com mais chegando é só esperar o dia. Sem nada a fazer, ninguém precisa conferir isto todo dia.
    const grupo = chega ? "esperar" : paraMandar ? "conferir" : "deixar";
    return saida({
      acao: grupo, grupo, titulo: chega ? `Espere o estoque chegar em ${diaCurto(chega.dia)}` : "O estoque deste canal acabou",
      porque: `Não tem unidade ${onde}${chega ? `, e chegam ${chega.unidades} un em ${diaCurto(chega.dia)}` : ""}. O Mercado Livre para o anúncio sozinho, então a campanha não gasta.`,
      regra: `Não mexa na campanha. ${c.anuncios === 0 ? "Quando o estoque voltar, confira se o anúncio voltou para dentro dela." : "Quando o estoque voltar, ela volta junto."}`,
      olharDeNovo: chega?.dia ?? null,
    });
  }
  const acabando = e && acabandoSemReposicao(e, c.canal, m.hoje, r);
  if (e && acabando) {
    if (c.canal === "full" && !e.chegando && e.emCasa) avisos.push(`Tem ${e.emCasa} un em casa. Agende a coleta do Full hoje.`);
    const p = c.queima ? undefined : c.promocao;
    if (c.queima) avisos.push(`Este produto está em ${c.queima}, por decisão do Cauã: deixe a promoção como está.`);
    const regra = `Estoque acabando: fica no preço cheio, com o Ads ligado, e não mexe no ROAS nem na verba. Acabando é ter menos de ${r.estoqueAcabando} dias de venda e nada chegando antes.`;
    if (p) {
      return saida({
        acao: "tirar_promocao", grupo: "mexer", porEstoque: true, titulo: "Tire da promoção e deixe o Ads ligado",
        porque: `${acabando} ${falaDaPromocao(p)} ${falaDoCheio(e)}`, regra: `${regra} Se você sabe de uma compra que chega a tempo, não mexa.`,
      });
    }
    if (p === undefined && !c.queima) {
      return saida({
        acao: "conferir", grupo: "conferir", porEstoque: true, titulo: "Veja se o produto está em promoção",
        porque: `${acabando} Não consegui ler o preço dele agora. Se estiver em promoção, tire e deixe no preço cheio.`, regra,
      });
    }
    return saida({
      acao: "deixar", grupo: "deixar", porEstoque: true, titulo: c.queima ? "Não mexa" : "Não mexa: o preço já está cheio",
      porque: `${acabando} ${c.queima ? "O Ads pode ficar ligado." : "Deixe no preço cheio, com o Ads ligado."}`, regra: c.queima ? "Estoque acabando não pausa campanha." : regra,
    });
  }
  if (e?.chegando && e.dias != null && e.dias < r.estoqueAcabando) avisos.push(`O estoque dá para ${duracao(e.dias)}, mas chegam ${e.chegando.unidades} un em ${diaCurto(e.chegando.dia)}.`);

  if (e?.curto && (e.curto.unidades <= 0 || (e.curto.dias != null && e.curto.dias < r.estoqueAcabando))) {
    avisos.push(`${e.curto.nome} ${e.curto.unidades <= 0 ? "está sem estoque" : `só tem estoque para ${duracao(e.curto.dias!)}`}, e os outros produtos desta campanha não. Deixe a campanha ligada: ${e.curto.tirar ? `tire só ele da promoção (hoje a ${fmtBRL(e.curto.tirar.preco)}), deixe no preço cheio (${fmtBRL(e.curto.tirar.cheio)}) e avise o Cauã` : "fale com o Cauã"}.`);
  }

  if (c.semCusto) {
    return saida({
      acao: "conferir", grupo: "conferir", titulo: "Falta o custo do produto",
      porque: "Sem o custo cadastrado no Estoque não dá para saber a margem desta campanha.",
      regra: "Cadastre o custo antes de mexer. Se não souber qual é, fale com o Cauã.",
    });
  }

  // ── A leitura dos 5 dias ─────────────────────────────────────────────────
  const semVenda = c.receitaDireta <= 0;
  const margem = c.margemDireta;
  const lucro = c.lucroDireto;
  const leitura = semVenda
    ? `Gastou ${fmtBRL(c.gasto)} e não vendeu nada pelo clique ${janela}`
    : `A venda do clique deu ${margem != null ? `${pctBR(margem)} de margem` : "margem desconhecida"} ${janela} (${unidades(c.vendasDiretas)}, ${fmtBRL(c.receitaDireta)}, gasto de ${fmtBRL(c.gasto)}${lucro != null ? `, ${lucro < 0 ? "prejuízo" : "lucro"} de ${fmtBRL(Math.abs(lucro))}` : ""})`;

  if (c.vendaEstimada) avisos.push("A venda desta campanha é estimada: o mesmo anúncio roda em mais de uma campanha, e o Mercado Livre entrega as vendas somadas.");
  if (c.margemAntesAds != null && c.margemAntesAds <= 0 && !semVenda) {
    avisos.push("Este produto já dá prejuízo antes do Ads. O problema é preço ou custo, e subir o ROAS não resolve sozinho: avise o Cauã.");
  }

  // Quanto subir. Sem venda, só quando o gasto passa do que uma venda deixaria.
  let passo = 0;
  if (semVenda) {
    if (c.gasto > 0 && c.lucroDeUmaVenda == null) {
      return saida({
        acao: "falar", grupo: "conferir", titulo: "Gastou e não vendeu, e falta a conta do produto",
        porque: `${leitura}. O produto também não vendeu por fora nos últimos 30 dias, então não dá para saber quanto uma venda deixaria.`,
        regra: "Fora da regra: fale com o Cauã.",
      });
    }
    if (c.lucroDeUmaVenda != null && c.gasto > Math.max(c.lucroDeUmaVenda, 0)) passo = r.subida.prejuizo;
  } else if (margem != null) {
    passo = passoDaSubida(margem, r);
  } else {
    return saida({
      acao: "falar", grupo: "conferir", titulo: "Não consegui calcular a margem",
      porque: `${leitura}. Falta a margem do produto para fechar a conta.`,
      regra: "Fora da regra: fale com o Cauã.",
    });
  }

  // ── Está ruim ────────────────────────────────────────────────────────────
  if (passo > 0) {
    if (c.faltaOntem) {
      return saida({
        acao: "esperar", grupo: "esperar", titulo: "Espere as vendas de ontem entrarem",
        porque: `${leitura}. Só que o Mercado Livre ainda não contou as vendas de ontem: o gasto já está na conta e a venda não.`,
        regra: "Olhe de novo mais tarde, hoje mesmo, antes de mexer.", olharDeNovo: m.hoje,
      });
    }
    // Ruim e gastando quase toda a verba: sobe forte, sem esperar os dias (dono, 30/12/2026). No dia da mudança ainda não há o que ler.
    const forte = uso != null && uso >= r.pertoDoLimite;
    if (roasRecente && !(forte && diasDoRoas! >= 1)) {
      const libera = forte ? somarDias(c.mudouRoas!.dia, 1) : somarDias(c.mudouRoas!.dia, r.espera);
      const mudou = `O ROAS foi mudado em ${diaCurto(c.mudouRoas!.dia)}${c.mudouRoas!.de != null && c.mudouRoas!.para != null ? ` (de ${roasBR(c.mudouRoas!.de)} para ${roasBR(c.mudouRoas!.para)})` : ""}`;
      if (forte) {
        return saida({
          acao: "esperar", grupo: "esperar", titulo: "Espere até amanhã",
          porque: `${leitura}. ${mudou}, hoje mesmo, e ela gasta ${fmtBRL(porDia)} por dia, perto do limite.`,
          regra: "O ROAS muda no máximo uma vez por dia. Se amanhã ela continuar ruim e gastando perto do limite, sobe de novo.", olharDeNovo: libera,
        });
      }
      return saida({
        acao: "esperar", grupo: "esperar", titulo: tituloDaEspera(c.mudouRoas!, m, libera),
        porque: `${leitura}. ${mudou}. ${libera === m.hoje ? `Ainda não completou ${r.espera} dias inteiros.` : `${falta(diasEntre(m.hoje, libera))} para os ${r.dias} dias serem todos com o ROAS novo.`}`,
        regra: `Depois de mudar o ROAS, espera ${r.espera} dias para mudar de novo.`, olharDeNovo: libera,
      });
    }
    // Já no teto do Mercado Livre: o ROAS não tem mais para onde subir, e quem segura o gasto é a verba (dono, 30/12/2026).
    if (c.roasAlvo >= r.roasMaximo) {
      const teto = `O ROAS já está em ${roasBR(c.roasAlvo)}, o máximo do Mercado Livre`, regraDoTeto = `Margem de ${r.margemRuim}% ou menos com o ROAS no máximo: corta a verba.`;
      if (verbaRecente) {
        const libera = somarDias(c.mudouVerba!.dia, r.espera);
        return saida({ acao: "esperar", grupo: "esperar", titulo: tituloDaEspera(c.mudouVerba!, m, libera), porque: `${leitura}. ${teto}, e a verba foi mudada em ${diaCurto(c.mudouVerba!.dia)}.`, regra: `Depois de mudar a verba, espera ${r.espera} dias para mudar de novo.`, olharDeNovo: libera });
      }
      const nova = verbaQueSegura(c.verba, porDia, r);
      if (nova == null) {
        return saida({
          acao: "falar", grupo: "conferir", titulo: "O ROAS está no máximo e a verba não tem o que cortar",
          porque: `${leitura}. ${teto}, e ela gasta só ${fmtBRL(porDia)} por dia. Pode ser preço ou custo.`, regra: "Fora da regra: fale com o Cauã.",
        });
      }
      return saida({
        acao: "cortar_verba", grupo: "mexer", titulo: `Baixe a verba do dia de ${verbaBR(c.verba)} para ${verbaBR(nova)}`,
        porque: `${leitura}. ${teto}. Ela gasta ${fmtBRL(porDia)} por dia, e a verba nova fica abaixo disso para o corte valer.`,
        regra: regraDoTeto, de: c.verba, para: nova, olharDeNovo: proximaOlhada,
      });
    }
    if (forte) passo = semVenda ? r.subidaForte.prejuizo : passoForte(margem!, r);
    const alvo = Math.min(Math.round((c.roasAlvo + passo) * 100) / 100, r.roasMaximo), ateOTeto = c.roasAlvo > 0 && alvo - c.roasAlvo < passo - 0.001;
    const faixa = semVenda ? `gasto acima do que 1 venda deixa (${fmtBRL(Math.max(c.lucroDeUmaVenda ?? 0, 0))})`
      : margemVisivel(margem!) < 0 ? "dando prejuízo" : margemVisivel(margem!) < r.margemApertada ? `margem de 0% a ${r.margemApertada}%` : `margem de ${r.margemApertada}% a ${r.margemRuim}%`;
    return saida({
      acao: "subir_roas", grupo: "mexer",
      titulo: c.roasAlvo > 0 ? `Suba o ROAS objetivo de ${roasBR(c.roasAlvo)} para ${roasBR(alvo)}` : `Suba o ROAS objetivo em ${roasBR(passo)}`,
      porque: `${leitura}.${forte ? ` Ela gasta ${fmtBRL(porDia)} por dia, perto do limite de ${verbaBR(c.verba)}.` : ""}`,
      regra: `${faixa[0].toUpperCase()}${faixa.slice(1)}${forte ? " e gasto perto do limite do dia" : ""}: sobe ${roasBR(passo)}${ateOTeto ? `, até o máximo do Mercado Livre, ${roasBR(r.roasMaximo)}` : ""}${forte ? ", com a verba como está. Se continuar assim, sobe de novo sem esperar." : `. Depois espera ${r.espera} dias.`}`,
      de: c.roasAlvo > 0 ? c.roasAlvo : null, para: c.roasAlvo > 0 ? alvo : null, olharDeNovo: proximaOlhada,
    });
  }

  // ── Sem venda, mas gastando pouco ────────────────────────────────────────
  if (semVenda) {
    const novo = c.diasDoProduto != null && c.diasDoProduto <= r.diasDeProdutoNovo;
    const quaseNaoAparece = c.cliques < r.poucosCliques;
    if (quaseNaoAparece && novo && !roasRecente && c.roasAlvo > r.descida) {
      const alvo = Math.round((c.roasAlvo - r.descida) * 100) / 100;
      return saida({
        acao: "baixar_roas", grupo: "mexer", titulo: `Baixe o ROAS objetivo de ${roasBR(c.roasAlvo)} para ${roasBR(alvo)}`,
        porque: `Quase não aparece: ${c.cliques === 1 ? "1 clique" : `${c.cliques} cliques`} e ${fmtBRL(c.gasto)} ${janela}. O produto é novo (${dias(c.diasDoProduto!)}) e precisa aparecer para começar a vender.`,
        regra: `Produto novo, nos primeiros ${r.diasDeProdutoNovo} dias, que quase não aparece: baixa o ROAS. Produto antigo: deixa.`,
        de: c.roasAlvo, para: alvo, olharDeNovo: proximaOlhada,
      });
    }
    if (roasRecente && novo && quaseNaoAparece) {
      const libera = somarDias(c.mudouRoas!.dia, r.espera);
      return saida({
        acao: "esperar", grupo: "esperar", titulo: tituloDaEspera(c.mudouRoas!, m, libera),
        porque: `Quase não aparece, mas o ROAS foi mudado em ${diaCurto(c.mudouRoas!.dia)}.`,
        regra: `Depois de mudar o ROAS, espera ${r.espera} dias para mudar de novo.`, olharDeNovo: libera,
      });
    }
    return saida({
      acao: "deixar", grupo: "deixar", titulo: "Não mexa",
      porque: c.gasto > 0
        ? `${leitura}, mas o gasto ainda não passou do que 1 venda deixa${c.lucroDeUmaVenda != null ? ` (${fmtBRL(c.lucroDeUmaVenda)})` : ""}.`
        : `Não gastou nada ${janela}.`,
      regra: "Sem venda, só sobe o ROAS quando o gasto passa do lucro de 1 venda do produto.",
    });
  }

  // ── No meio: só acompanha ────────────────────────────────────────────────
  const visivel = margemVisivel(margem!);
  if (visivel <= r.margemBoa) {
    return saida({
      acao: "deixar", grupo: "deixar", titulo: "Não mexa",
      porque: `${leitura}.`, regra: `Entre ${r.margemRuim}% e ${r.margemBoa}% não mexe. Só acompanha.`,
    });
  }

  // ── Está boa: vende mais. Estoque curto não segura (dono, 30/12/2026); acabando já saiu lá em cima ──
  if (!e) {
    return saida({
      acao: "deixar", grupo: "deixar", titulo: "Não mexa ainda",
      porque: `${leitura}. Daria para soltar um pouco, mas não consegui ler o estoque agora.`,
      regra: "Sem ler o estoque não dá para saber se ele está acabando. Toque em Atualizar daqui a pouco.",
    });
  }
  const noLimite = uso != null && uso >= r.bateNoLimite, semFolga = visivel < r.margemComFolga, poucaVenda = c.vendasDiretas < r.vendasParaSoltar;
  if (!noLimite && (semFolga || poucaVenda)) {
    return saida({
      acao: "deixar", grupo: "deixar", titulo: MANTENHA,
      porque: `${leitura}. Está boa, mas ${poucaVenda ? `com ${unidades(c.vendasDiretas)} em ${r.dias} dias ainda não dá para confiar na margem` : "a folga é pequena"}. Baixar o ROAS agora traria pouco e recomeçaria o aprendizado.`,
      regra: `Só baixa o ROAS com margem de ${r.margemComFolga}% ou mais e ${r.vendasParaSoltar} vendas ou mais em ${r.dias} dias. Fora disso, campanha boa se mantém.`,
    });
  }
  // Margem boa não tem pressa: espera o selo "Aprendendo" sair, qualquer que seja a mudança que o acendeu (dono, 31/12/2026).
  const mexida = ultimaMexida(c);
  if (mexida && aindaEspera(mexida, m, r, r.esperaBoa)) {
    const libera = somarDias(mexida.dia, r.esperaBoa);
    return saida({
      acao: "esperar", grupo: "esperar", titulo: tituloDaEspera(mexida, m, libera),
      porque: `${leitura}. Está boa, mas foi mudada em ${diaCurto(mexida.dia)} e o Mercado Livre ainda está aprendendo.`,
      regra: `Margem acima de ${r.margemBoa}%: espera os ${r.esperaBoa} dias do selo “Aprendendo” antes de mexer de novo.`, olharDeNovo: libera,
    });
  }
  const olharABoa = somarDias(m.hoje, r.esperaBoa);
  if (noLimite) {
    return saida({
      acao: "subir_verba", grupo: "mexer", titulo: `Aumente a verba do dia de ${verbaBR(c.verba)} para ${verbaBR(c.verba + passoDaVerbaDe(c.verba, r))}`,
      porque: `${leitura}. Ela gasta ${fmtBRL(porDia)} por dia, no limite da verba: é a verba que está segurando.`,
      regra: `Margem acima de ${r.margemBoa}% e batendo no limite do dia: aumenta a verba.`,
      de: c.verba, para: c.verba + passoDaVerbaDe(c.verba, r), olharDeNovo: olharABoa,
    });
  }
  if (c.roasAlvo <= r.descida) {
    return saida({ acao: "deixar", grupo: "deixar", titulo: "Não mexa", porque: `${leitura}. Não consegui ler o ROAS objetivo dela.`, regra: "Sem o ROAS de hoje não dá para dizer o novo." });
  }
  const alvo = Math.round((c.roasAlvo - r.descida) * 100) / 100;
  return saida({
    acao: "baixar_roas", grupo: "mexer", titulo: `Baixe o ROAS objetivo de ${roasBR(c.roasAlvo)} para ${roasBR(alvo)}`,
    porque: `${leitura}. Está boa e não bate no limite da verba${uso != null ? ` (gasta ${fmtBRL(porDia)} de ${verbaBR(c.verba)} por dia)` : ""}: dá para soltar um pouco e vender mais.`,
    regra: `Margem de ${r.margemComFolga}% ou mais, com ${r.vendasParaSoltar} vendas ou mais: baixa ${roasBR(r.descida)}. Se a baixa não trouxer mais lucro, mantém. Se a margem cair para ${r.margemRuim}% ou menos, volta.`,
    de: c.roasAlvo, para: alvo, olharDeNovo: olharABoa,
  });
}

const ORDEM_DA_ACAO: Record<AcaoAds, number> = { tirar_promocao: 0, subir_roas: 1, cortar_verba: 2, baixar_roas: 3, subir_verba: 4, conferir: 5, falar: 6, esperar: 7, deixar: 8 };

export type AnaliseDeAds = {
  /** Todas, inclusive a pausada: é aqui que se procura a campanha citada. */
  decisoes: DecisaoAds[];
  /** As que entram na lista do dia. */
  lista: DecisaoAds[];
  porGrupo: Record<GrupoDaDecisao, DecisaoAds[]>;
};

/** Na lista do dia: a que não está pausada, ou que gastou nos 5 dias. A outra só aparece se perguntarem por ela. */
export const noRadar = (c: Pick<CampanhaDoRobo, "status" | "gasto">) => c.status !== "pausada" || c.gasto > 0;

/** Todas as campanhas decididas: o que mexer primeiro em cima, e dentro disso o maior gasto. */
export function analisarAds(campanhas: readonly CampanhaDoRobo[], m: Momento, r: RegrasAds = REGRAS_ADS): AnaliseDeAds {
  const gasto = new Map(campanhas.map((c) => [c.id, c.gasto]));
  const decisoes = campanhas.map((c) => decidir(c, m, r))
    .sort((a, b) => ORDEM_DA_ACAO[a.acao] - ORDEM_DA_ACAO[b.acao] || (gasto.get(b.id) ?? 0) - (gasto.get(a.id) ?? 0));
  const doDia = new Set(campanhas.filter(noRadar).map((c) => c.id)), lista = decisoes.filter((d) => doDia.has(d.id)), de = (g: GrupoDaDecisao) => lista.filter((d) => d.grupo === g);
  return { decisoes, lista, porGrupo: { mexer: de("mexer"), esperar: de("esperar"), deixar: de("deixar"), conferir: de("conferir") } };
}
