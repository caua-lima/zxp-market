"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import { buscarTopicos, type Topico } from "@/lib/domain/ajuda";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { acharCampanhas, entender, parecidas, type Entendimento } from "@/lib/domain/robo/entender";
import type { FichaDoRobo } from "@/lib/domain/robo/ficha";
import { fichasDaMargem, seguintesDaMargem, textoDaMargem, type MargemDoDia } from "@/lib/domain/robo/margem-do-dia";
import { segurarPorEstoque, textoDasPromocoes, type FichaDePromocao } from "@/lib/domain/robo/promocoes";
import { REGRAS_ADS } from "@/lib/domain/robo/regras-ads";
import { regrasEscritas, type MetasDoRobo } from "@/lib/domain/robo/regras-escritas";
import { NAO_SEI, responderCampanha, responderLista, type Resposta } from "@/lib/domain/robo/responder";
import { diaDe, type Saber } from "@/lib/domain/robo/saber";
import { lerAds } from "./leitura";

export type RespostaDoRobo = Resposta & {
  topicos?: Topico[]; fichas?: FichaDoRobo[]; promocoes?: FichaDePromocao[];
  /** Palavra do dono: a resposta dele, ou as parecidas que podem servir. */
  saberes?: Saber[];
};
/** `saber`: só o que vale para qualquer pergunta. Recado de campanha já vai na ficha dela. */
export type Contexto = { aba: string; metas: MetasDoRobo; produtos: readonly string[]; saber: readonly Saber[] };

const SEM_LEITURA = "Não consegui ler o Mercado Livre agora. Tente de novo em um minuto.";
/** Palavras que só fazem sentido com as campanhas na mão: aí vale ler o Ads antes de entender. */
const PARECE_ADS = /\b(ads|campanha|campanhas|roas|verba|orçamento|orcamento|publicidade|clique|cliques|pauso|pausar|mexo|mexer)\b/i;

/** A resposta para uma pergunta escrita, lendo só o que ela precisa. `dizer` conta o que está sendo lido. */
export async function pensar(pergunta: string, ctx: Contexto, dizer: (o: string) => void = () => {}): Promise<RespostaDoRobo> {
  const regras = regrasEscritas(REGRAS_ADS, ctx.metas);
  const ler = (campanhas: Parameters<typeof entender>[1]["campanhas"]) => entender(pergunta, { hoje: hojeNaOperacao(), aba: ctx.aba, campanhas, produtos: ctx.produtos, regras, saber: ctx.saber });

  let e: Entendimento = ler([]);
  let leitura = null;
  // Sem as campanhas não dá para saber se o nome citado é uma delas.
  if (e.assunto === "lista" || e.assunto === "campanha" || (e.assunto !== "saber" && e.assunto !== "promocao" && e.assunto !== "estoque" && (ctx.aba === "ads" || PARECE_ADS.test(pergunta) || e.assunto === "outro"))) {
    leitura = ctx.aba === "ads" || PARECE_ADS.test(pergunta) || e.assunto === "lista" ? await lerAds() : null;
    if (leitura) e = ler(leitura.campanhas);
  }

  switch (e.assunto) {
    case "saber": { const s = ctx.saber.find((x) => x.id === e.id)!; return { texto: `${s.resposta}\n\nResposta do ${s.por}, de ${diaDe(s.em)}.`, saberes: [s] }; }
    case "regra": return { texto: regras.find((r) => r.id === e.id)!.resposta };
    case "campanha": return leitura ? responderCampanha(e, leitura) : { texto: SEM_LEITURA };
    case "lista": return leitura ? responderLista(e, leitura) : { texto: SEM_LEITURA };
    case "estoque": return estoque(pergunta);
    case "margem_do_dia": return margem(e, ctx, dizer);
    case "promocao": return promocao(e, dizer);
    default: {
      const topicos = buscarTopicos(pergunta, ctx.aba);
      if (topicos.length) return { texto: topicos.length > 1 ? "Achei estas respostas:" : "", topicos };
      const iguais = parecidas(pergunta, ctx.saber).map((id) => ctx.saber.find((s) => s.id === id)!);
      return iguais.length ? { texto: "Isso eu não sei com certeza. O Cauã já respondeu parecido, veja se serve:", saberes: iguais, perguntarAoDono: true } : { texto: NAO_SEI, perguntarAoDono: true };
    }
  }
}

/** Lê uma rota do robô. Falhou, vem a frase que explica. */
async function pedir<T>(caminho: string): Promise<{ ok: true; j: T } | { ok: false; texto: string }> {
  const r = await authedFetch(caminho, { cache: "no-store" }).catch(() => null), j = (await r?.json().catch(() => null)) as (T & { details?: string }) | null;
  return r?.ok && j ? { ok: true, j } : { ok: false, texto: j?.details ?? (r ? SEM_LEITURA : "Sem internet agora. Tente de novo.") };
}

async function margem(e: Extract<Entendimento, { assunto: "margem_do_dia" }>, ctx: Contexto, dizer: (o: string) => void): Promise<RespostaDoRobo> {
  dizer("Comparando com os 7 dias antes…");
  const r = await pedir<{ margem: MargemDoDia }>(`/api/robo/margem?dia=${e.dia}`);
  if (!r.ok) return { texto: r.texto };
  const m = r.j.margem, nomes = m.produtos.map((p) => p.nome);
  const produtos = e.produto ? acharCampanhas(e.produto, nomes.map((n) => ({ id: n, nome: n, produtos: [], canal: null }))) : [];
  // Só lê o Ads quando a causa é ele: a ficha já diz o que fazer na campanha.
  const olhar = produtos.length ? m.produtos.filter((p) => produtos.includes(p.nome)) : m.baixaram.slice(0, 3);
  const ads = olhar.some((p) => p.pontos < 0 && (p.causa === "ads" || p.causa === "so_ads")) ? (dizer("Vendo o Ads de quem puxou…"), await lerAds()) : null;
  const noAds = (produto: string) => {
    const delas = ads?.campanhas.filter((c) => c.produtos.includes(produto)).flatMap((c) => ads.analise.decisoes.filter((d) => d.id === c.id)) ?? [];
    return delas.length ? delas.map((d) => (delas.length > 1 ? `${d.nome}: ${d.titulo}` : d.titulo)).join(". ") : null;
  };
  return {
    texto: `${textoDaMargem(m, ctx.metas.liquida)}${e.produto && !produtos.length ? "\n\nNão achei venda desse produto no dia nem na semana. Estes foram os que mais pesaram:" : ""}`,
    fichas: fichasDaMargem(m, { produtos, noAds }), seguintes: seguintesDaMargem(m),
  };
}

async function promocao(e: Extract<Entendimento, { assunto: "promocao" }>, dizer: (o: string) => void): Promise<RespostaDoRobo> {
  if (!e.produto && !e.todos) return { texto: "De qual produto? Escreva o nome junto com o preço. Por exemplo: posso vender o Menta Limão a R$ 19,90?" };
  dizer(e.todos ? "Lendo as promoções de todos os anúncios. Leva uns 20 segundos…" : "Lendo as promoções no Mercado Livre…");
  const v = new URLSearchParams({ ...(e.produto ? { q: e.produto } : {}), ...(e.canal ? { canal: e.canal } : {}), ...(e.preco != null ? { preco: String(e.preco) } : {}) });
  const r = await pedir<{ texto: string; fichas: FichaDePromocao[] }>(`/api/robo/promocoes?${v}`);
  if (!r.ok) return { texto: r.texto };
  if (!r.j.fichas.some((f) => f.grupo === "mexer")) return { texto: r.j.texto, promocoes: r.j.fichas };
  // Antes de dizer "pode entrar", o estoque: a leitura é a mesma do Ads, que costuma já estar na mão.
  dizer("Conferindo o estoque…");
  const ads = await lerAds(), fichas = ads ? segurarPorEstoque(r.j.fichas, ads.campanhas, ads.hoje) : r.j.fichas;
  return { texto: textoDasPromocoes(fichas, e.preco), promocoes: fichas };
}

async function estoque(pergunta: string): Promise<RespostaDoRobo> {
  const r = await authedFetch(`/api/estoque/consulta?q=${encodeURIComponent(pergunta)}`, { cache: "no-store" }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { respostas?: string[] } | null;
  return j?.respostas?.length ? { texto: j.respostas.join("\n\n") } : { texto: "Não consegui conferir o estoque agora. Tente de novo em instantes." };
}
