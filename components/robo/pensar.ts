"use client";

import { authedFetch } from "@/lib/api/authed-fetch";
import type { Topico } from "@/lib/domain/ajuda";
import { normalizar } from "@/lib/domain/busca-texto";
import { hojeNaOperacao, somarDias } from "@/lib/domain/periodos";
import { ajudaParaORobo, cobre, topicoTocado } from "@/lib/domain/robo/ajuda";
import { fatosDoAds, type RespostaDaIA, type Turno } from "@/lib/domain/robo/conversa";
import { campanhasCitadas, citamOProduto, entender, explicada, falamDisso, palavrasSoltas, parecidas, produtoNaPergunta, QUASE_IGUAL, temSigla, type Entendimento } from "@/lib/domain/robo/entender";
import { pedeACampanha } from "@/lib/domain/robo/entender-historico";
import type { FichaDoRobo } from "@/lib/domain/robo/ficha";
import { responderHistorico } from "@/lib/domain/robo/historico-respostas";
import { acabando, acabaramDe, citadosEm, comoEsta, jaAcabou, responderAcabando } from "@/lib/domain/robo/estoque-acabando";
import { fichasDaMargem, jeitoDaMargem, quemNoDia, seguintesDaMargem, textoDaMargem, textoDoProduto, type MargemDoDia } from "@/lib/domain/robo/margem-do-dia";
import { segurarPorEstoque, textoDasPromocoes, textoDoMinimo, type FichaDePromocao } from "@/lib/domain/robo/promocoes";
import { responderReposicao } from "@/lib/domain/robo/reposicao-full";
import { responderClientes, responderMetas, responderReputacao, responderTarefas, resumoDaManha } from "@/lib/domain/robo/rotina";
import { REGRAS_ADS } from "@/lib/domain/robo/regras-ads";
import { regrasEscritas, type MetasDoRobo } from "@/lib/domain/robo/regras-escritas";
import { NAO_SEI, responderCampanha, responderFaixa, responderLista, type LeituraPronta, type Resposta } from "@/lib/domain/robo/responder";
import { diaDe, type Saber } from "@/lib/domain/robo/saber";
import { historicoAgora, lerHistorico } from "./historico";
import { lerAds } from "./leitura";
import { lerAtendimento, lerMetas, lerReputacao, lerTarefas } from "./rotina";

export type RespostaDoRobo = Resposta & {
  topicos?: Topico[]; fichas?: FichaDoRobo[]; promocoes?: FichaDePromocao[];
  /** Palavra do dono: a resposta dele, ou as parecidas que podem servir. */
  saberes?: Saber[];
  /** O texto foi escrito pela IA (e conferido). A tela avisa. */
  daIA?: boolean;
  /** Algo que a pessoa precisa saber sobre esta resposta: a IA parou, por exemplo. */
  nota?: string;
  /** Do que era a pergunta, para a próxima poder continuar dela ("e o Boldo?"). */
  e?: Entendimento;
};
/** `saber`: só o que vale para qualquer pergunta. Recado de campanha já vai na ficha dela. `ia`: a conversa livre está ligada. `antes`: a pergunta anterior. */
export type Contexto = { aba: string; metas: MetasDoRobo; produtos: readonly string[]; saber: readonly Saber[]; ia: boolean; conversa: readonly Turno[]; antes: Entendimento | null; /** Quem pergunta é quem ensina o robô. */ ensino?: boolean; /** Quem pergunta está em treinamento. */ emTreino?: boolean };

const SEM_NOMES = "Os produtos da loja ainda não carregaram aqui, e sem eles eu não sei de qual você fala. Espere um pouco e pergunte de novo.";
const SEM_LEITURA = "Não consegui ler o Mercado Livre agora. Tente de novo em um minuto.";
/** Palavras que só fazem sentido com as campanhas na mão: aí vale ler o Ads antes de entender. */
const PARECE_ADS = /\b(ads|campanha|campanhas|roas|verba|orçamento|orcamento|publicidade|clique|cliques|pauso|pausar|mexo|mexer)\b/i;
type Dizer = (o: string) => void;
/** Depois da regra, a pergunta que olha os números de agora. */
const SEGUINTES_DA_REGRA: Record<string, string[]> = {
  "reposicao-full": ["O que mando para o Full?"],
  "venda-caiu": ["Quais promoções valem a pena?", "O que eu faço no Ads hoje?", "O que mando para o Full?"],
  concorrente: ["Quais promoções valem a pena?"], "meta-e-margem": ["Como está a meta?", "Quais promoções valem a pena?"], "tempo-de-resposta": ["Quem está esperando resposta?"],
};

/** Sem as campanhas na mão não dá para saber se o nome citado é de uma delas. */
function precisaDoAds(e: Entendimento, pergunta: string, ctx: Contexto): boolean {
  if (e.assunto === "lista" || e.assunto === "campanha" || e.assunto === "acabando") return true;
  // "O que eu faço com CP, TG?": sem as campanhas na mão, a sigla parece uma pergunta sem nome.
  if (e.assunto === "incompleta") return temSigla(pergunta);
  if (["saber", "promocao", "estoque", "faixa", "conversa", "rotina"].includes(e.assunto)) return false;
  // O histórico da loja não precisa das campanhas de agora. O de uma campanha traz a ficha dela junto.
  if (e.assunto === "historico") return e.alvos.length > 0;
  if (ctx.aba === "ads" || PARECE_ADS.test(pergunta)) return true;
  // "O que eu faço com a caneca?" fora da aba Ads. Com palavra que ele não conhece, é outro assunto: não vale a espera.
  const loja = { campanhas: [], produtos: ctx.produtos };
  return e.assunto !== "margem_do_dia" && produtoNaPergunta(pergunta, loja) !== "" && palavrasSoltas(pergunta, loja).every(pedeACampanha);
}

/**
 * A resposta para uma pergunta escrita, lendo só o que ela precisa. `dizer` conta o que está sendo lido.
 *
 * A regra responde primeiro, na hora e de graça. A IA só entra quando a pergunta tem um
 * porém que a regra não conhece, e mesmo assim quase sempre só para dizer do que se trata.
 */
export async function pensar(pergunta: string, ctx: Contexto, dizer: Dizer = () => {}): Promise<RespostaDoRobo> {
  const tocado = topicoTocado(pergunta);
  if (tocado) return { texto: "", topicos: [tocado], e: { assunto: "outro" } };

  const regras = regrasEscritas(REGRAS_ADS, ctx.metas, ctx.emTreino);
  const ler = (campanhas: LeituraPronta["campanhas"]) => entender(pergunta, { hoje: hojeNaOperacao(), aba: ctx.aba, campanhas, produtos: ctx.produtos, regras, saber: ctx.saber, antes: ctx.antes });

  let e: Entendimento = ler([]);
  let leitura: LeituraPronta | null = null;
  if (precisaDoAds(e, pergunta, ctx)) {
    // "Terminei, e agora?": a leitura de antes ainda não tem o que ela acabou de mudar.
    leitura = await lerAds(e.assunto === "lista" && e.reler === true);
    if (leitura) e = ler(leitura.campanhas);
  }

  // Uma palavra que ele não conhece já é um porém: com a IA ligada, é ela que lê.
  const soltas = ["saber", "conversa", "historico"].includes(e.assunto) ? 0 : palavrasSoltas(pergunta, { campanhas: leitura?.campanhas ?? [], produtos: ctx.produtos }).filter((p) => !explicada(p, e)).length;
  const semResposta = e.assunto === "outro" || (e.assunto === "incompleta" && ctx.conversa.length > 0);
  if (!semResposta && !soltas) return { ...(await responder(e, pergunta, ctx, leitura, dizer)), e };

  // Sem os nomes não dá para saber se a palavra desconhecida é um produto.
  if (!ctx.produtos.length && e.assunto !== "campanha") return { texto: SEM_NOMES, e };

  let nota = "";
  if (ctx.ia) {
    dizer("Pensando na sua pergunta…");
    const r = await perguntarAIA(pergunta, ctx, leitura, dizer);
    if ("resposta" in r) return r.resposta;
    nota = r.nota;
  }
  // Sem a IA, com muita palavra desconhecida o assunto que a regra achou pode ser outro: melhor dizer que não sabe.
  const firme: Entendimento = soltas >= 2 && e.assunto !== "campanha" ? { assunto: "outro" } : e;
  const resposta = await responder(firme, pergunta, ctx, leitura, dizer);
  // A campanha já avisa na frase dela. Nas outras, a palavra que ele não conhece podia mudar tudo.
  const meia = soltas > 0 && !["campanha", "outro", "incompleta"].includes(firme.assunto) && resposta.texto !== "";
  return { ...resposta, ...(meia ? { texto: `Não entendi a pergunta toda. O que eu sei sobre isso:\n\n${resposta.texto}` } : {}), e: firme, ...(soltas && !resposta.topicos ? { perguntarAoDono: true } : {}), ...(nota ? { nota } : {}) };
}

async function responder(e: Entendimento, pergunta: string, ctx: Contexto, leitura: LeituraPronta | null, dizer: Dizer): Promise<RespostaDoRobo> {
  switch (e.assunto) {
    case "saber": { const s = ctx.saber.find((x) => x.id === e.id)!; return { texto: `${s.resposta}\n\nResposta do ${s.por}, de ${diaDe(s.em)}.`, saberes: [s] }; }
    case "regra": return { texto: regrasEscritas(REGRAS_ADS, ctx.metas, ctx.emTreino).find((r) => r.id === e.id)!.resposta, ...(e.id === "estoque-acabando" ? { seguintes: ["O que está acabando?", "Quais eu tiro da promoção?"] } : SEGUINTES_DA_REGRA[e.id] ? { seguintes: SEGUINTES_DA_REGRA[e.id] } : {}) };
    case "campanha": {
      if (!leitura) return { texto: SEM_LEITURA };
      const r = responderCampanha(e, leitura);
      return e.alvos.length ? r : comOQueEleDisse(r, produtoNaPergunta(pergunta, { campanhas: leitura.campanhas, produtos: ctx.produtos }), /\b(linha|ads|campanhas?|volta\w*)\b/, ctx);
    }
    case "lista": return leitura ? responderLista(e, leitura) : { texto: SEM_LEITURA };
    case "acabando": {
      if (!leitura) return { texto: SEM_LEITURA };
      const r = responderAcabando(e, leitura, ctx.produtos);
      return r.fichas?.length ? r : comOQueEleDisse(r, e.produto, /\b(linha|volta\w*|cheg\w*|fornecedor|compra\w*|repor|reposicao)\b/, ctx);
    }
    case "historico": if (!historicoAgora().h) dizer("Lendo o histórico das campanhas…");
      await lerHistorico();
      return responderHistorico(e, historicoAgora().h, leitura);
    // Só o nome: a busca do Estoque quer todas as palavras no produto, e "quanto tempo dura a…" não achava nada.
    case "estoque": { const nome = produtoNaPergunta(pergunta, { campanhas: leitura?.campanhas ?? [], produtos: ctx.produtos }); return estoque(nome ? `estoque de ${nome}` : pergunta); }
    case "margem_do_dia": return margem(e, pergunta, ctx, dizer);
    case "rotina": return rotina(e, ctx, dizer);
    case "promocao": return promocao(e, ctx, dizer);
    case "faixa": return { texto: responderFaixa(e, ctx.metas, ctx.aba === "pedidos") };
    case "conversa": if (e.qual === "errou") return naoConcorda(ctx);
      return { texto: e.qual === "oi" ? "Oi! Pode perguntar de uma campanha, de uma promoção, dos clientes ou da margem de hoje." : "Combinado. Se aparecer outra dúvida, é só escrever.", ...(e.qual === "oi" ? { seguintes: ["Por onde eu começo o dia?"] } : {}) };
    case "incompleta": return { texto: "Escreva a pergunta inteira, com o nome da campanha ou do produto. Por exemplo: por que não posso subir a verba do Menta Limão?" };
    default: {
      const nome = produtoNaPergunta(pergunta, { campanhas: leitura?.campanhas ?? [], produtos: ctx.produtos });
      // A palavra do dono vem antes da ajuda do sistema.
      if (parecidas(pergunta, ctx.saber, QUASE_IGUAL).length || falamDisso(pergunta, nome, ctx.saber, ctx.produtos).length) return naoSei(pergunta, ctx, leitura);
      const achados = ajudaParaORobo(pergunta, ctx.aba).map((t) => ({ t, quanto: cobre(pergunta, t, nome) }));
      const topicos = achados.filter((x) => x.quanto === 1).map((x) => x.t);
      if (topicos.length) return { texto: topicos.length > 1 ? "Achei estas respostas:" : "", topicos };
      // Só parte da pergunta em comum: oferece o título para tocar, sem abrir como se fosse a resposta.
      const r = naoSei(pergunta, ctx, leitura), talvez = r.saberes || r.seguintes ? [] : achados.filter((x) => x.quanto >= 0.5).slice(0, 2).map((x) => x.t.pergunta);
      return talvez.length ? { ...r, texto: `${r.texto}\n\nSe a dúvida for uma destas, toque nela:`, seguintes: talvez } : r;
    }
  }
}

/** Não tem o que fazer com o produto agora: o que o dono já disse dele ("saiu de linha") explica mais que o número. */
function comOQueEleDisse(r: RespostaDoRobo, produto: string, sobre: RegExp, ctx: Contexto): RespostaDoRobo {
  const ditos = produto ? citamOProduto(produto, ctx.saber, ctx.produtos).filter((x) => sobre.test(normalizar(`${x.pergunta} ${x.resposta}`))).slice(0, 2) : [];
  return ditos.length ? { ...r, texto: `${r.texto}\n\nO Cauã já falou deste produto:`, saberes: ditos, perguntarAoDono: true } : r;
}

/** "Isso está errado": para tudo e põe o dono na conversa. A tela manda junto a resposta de que ela discordou. */
function naoConcorda(ctx: Contexto): RespostaDoRobo {
  if (!ctx.conversa.length) return { texto: "Qual resposta está errada? Escreva a pergunta com o nome da campanha ou do produto." };
  return { texto: ctx.ensino ? "Então me ensine a certa, no botão aqui embaixo." : "Então não mexa ainda. Toque aqui embaixo e eu mando a resposta para o Cauã conferir.", perguntarAoDono: true };
}

/**
 * Não sabe: mostra o que o dono já respondeu de parecido, sem afirmar que serve. E, se ela
 * citou uma campanha, deixa a um toque a pergunta que ele sabe responder.
 */
function naoSei(pergunta: string, ctx: Contexto, leitura: LeituraPronta | null): RespostaDoRobo {
  const conhecidos = { campanhas: leitura?.campanhas ?? [], produtos: ctx.produtos }, quase = parecidas(pergunta, ctx.saber).map((id) => ctx.saber.find((s) => s.id === id)!);
  const iguais = quase.length ? quase : falamDisso(pergunta, produtoNaPergunta(pergunta, conhecidos), ctx.saber, ctx.produtos).slice(0, 2);
  const citadas = campanhasCitadas(pergunta, conhecidos);
  const seguintes = citadas.length > 0 && citadas.length <= 2 ? citadas.map((id) => `O que eu faço com ${leitura!.campanhas.find((c) => c.id === id)!.nome}?`) : [];
  return {
    ...(iguais.length ? { texto: `${parecidas(pergunta, ctx.saber, QUASE_IGUAL).length ? "" : "Isso eu não sei com certeza. "}O Cauã já respondeu parecido. Veja se serve:`, saberes: iguais } : { texto: NAO_SEI }),
    perguntarAoDono: true, ...(seguintes.length ? { seguintes } : {}),
  };
}

async function perguntarAIA(pergunta: string, ctx: Contexto, leitura: LeituraPronta | null, dizer: Dizer): Promise<{ resposta: RespostaDoRobo } | { nota: string }> {
  const r = await authedFetch("/api/robo/conversa", {
    method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
    body: JSON.stringify({ pergunta, aba: ctx.aba, conversa: ctx.conversa, produtos: ctx.produtos, metas: ctx.metas, emTreino: ctx.emTreino === true, ads: leitura ? fatosDoAds(leitura, historicoAgora().h) : null }),
  }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { r?: RespostaDaIA; details?: string } | null;
  if (!r?.ok || !j?.r) return { nota: j?.details ?? "" };
  const ia = j.r;

  switch (ia.tipo) {
    case "nao_sei": return { resposta: { ...naoSei(pergunta, ctx, leitura), e: { assunto: "outro" } } };
    case "ajuda": { const t = ajudaParaORobo(pergunta, ctx.aba).find((x) => x.id === ia.id); return t ? { resposta: { texto: "", topicos: [t] } } : { nota: "" }; }
    case "falta_ads": {
      const lida = leitura ?? await lerAds();
      return lida && !leitura ? perguntarAIA(pergunta, ctx, lida, dizer) : { resposta: { texto: SEM_LEITURA } };
    }
    case "encaminhar": return { resposta: { ...(await responder(ia.e, ia.produto ? `estoque de ${ia.produto}` : pergunta, ctx, leitura, dizer)), e: ia.e } };
    default: {
      const decisoes = ia.campanhas.flatMap((id) => leitura?.analise.decisoes.find((d) => d.id === id) ?? []);
      return { resposta: { texto: ia.texto, daIA: true, ...(decisoes.length ? { decisoes, e: { assunto: "campanha", alvos: decisoes.map((d) => d.id), acao: null, jaFez: false, certeza: true } } : {}) } };
    }
  }
}

/** Lê uma rota do robô. Falhou, vem a frase que explica. */
async function pedir<T>(caminho: string): Promise<{ ok: true; j: T } | { ok: false; texto: string }> {
  const r = await authedFetch(caminho, { cache: "no-store" }).catch(() => null), j = (await r?.json().catch(() => null)) as (T & { details?: string }) | null;
  return r?.ok && j ? { ok: true, j } : { ok: false, texto: j?.details ?? (r ? SEM_LEITURA : "Sem internet agora. Tente de novo.") };
}

/** "Quais produtos saíram de linha?": o que o dono ensinou tira o produto da conta do Full. */
const SAIU_DE_LINHA = /\b(fora|sai(u|ram|r|o)?|saem|tir\w*) (de |da )?linha\b/;
const foraDeLinha = (ads: LeituraPronta | null, ctx: Contexto): Set<string> => {
  const ditos = ctx.saber.filter((x) => SAIU_DE_LINHA.test(normalizar(x.pergunta)));
  return new Set(ditos.length ? (ads?.estoques ?? []).map((e) => e.produto).filter((p) => citamOProduto(p, ditos, ctx.produtos).length > 0) : []);
};

/** O dia da loja, fora de uma campanha: por onde começar, clientes, Full, meta, reputação e tarefas. */
async function rotina(e: Extract<Entendimento, { assunto: "rotina" }>, ctx: Contexto, dizer: Dizer): Promise<RespostaDoRobo> {
  const dono = ctx.ensino === true;
  switch (e.qual) {
    case "clientes": case "reclamacao": dizer("Vendo quem está esperando…"); return responderClientes(await lerAtendimento(pedir), dono, e.qual === "reclamacao");
    case "metas": dizer("Vendo as vendas de hoje…"); return responderMetas(await lerMetas(pedir));
    case "reputacao": dizer("Vendo a reputação…"); return responderReputacao(await lerReputacao(pedir));
    case "tarefas": dizer("Vendo as suas tarefas…"); return responderTarefas(await lerTarefas());
    case "reposicao": {
      dizer("Vendo o estoque do Full…");
      const ads = await lerAds(), citado = e.produto && ads?.estoques ? citadosEm(e.produto, ads.estoques, ctx.produtos) : null, r = responderReposicao(ads?.estoques, citado, foraDeLinha(ads, ctx));
      // "Só vai nas agências", "a compra chega dia tal": o que o dono disse do produto vale mais que a conta.
      const ditos = (f: NonNullable<typeof r.fichas>[number]) => citamOProduto(f.nome.replace(/ - Full$/, ""), ctx.saber, ctx.produtos).filter((x) => !SAIU_DE_LINHA.test(normalizar(x.pergunta)) && /\b(full|agencias?|compra\w*)\b/.test(normalizar(`${x.pergunta} ${x.resposta}`))).slice(0, 1);
      return { ...r, ...(r.fichas ? { fichas: r.fichas.map((f) => ({ ...f, avisos: [...f.avisos, ...ditos(f).map((x) => `O Cauã já falou deste produto: ${x.resposta}`)] })) } : {}) };
    }
    default: {
      dizer("Olhando clientes, margem, Ads, promoções e estoque. Leva uns 20 segundos…");
      const ontem = somarDias(hojeNaOperacao(), -1);
      const [atendimento, margem, ads, promocoes, tarefas] = await Promise.all([lerAtendimento(pedir), pedir<{ margem: MargemDoDia }>(`/api/robo/margem?dia=${ontem}`), lerAds(), pedir<{ fichas: FichaDePromocao[] }>("/api/robo/promocoes"), lerTarefas()]);
      return resumoDaManha({ atendimento, margem: margem.ok ? margem.j.margem : null, ads, promocoes: promocoes.ok ? (ads ? segurarPorEstoque(promocoes.j.fichas, ads.estoques ?? [], ads.hoje) : promocoes.j.fichas) : null, tarefas, metaLiquida: ctx.metas.liquida, dono, foraDeLinha: foraDeLinha(ads, ctx) });
    }
  }
}

async function margem(e: Extract<Entendimento, { assunto: "margem_do_dia" }>, pergunta: string, ctx: Contexto, dizer: Dizer): Promise<RespostaDoRobo> {
  dizer("Comparando com os 7 dias antes…");
  const r = await pedir<{ margem: MargemDoDia }>(`/api/robo/margem?dia=${e.dia}`);
  if (!r.ok) return { texto: r.texto };
  const m = r.j.margem, nomes = m.produtos.map((p) => p.nome), quem = e.quem && m.margem != null ? quemNoDia(m, e.quem) : null;
  if (quem && !quem.produtos) return { texto: quem.texto, seguintes: seguintesDaMargem(m) };
  const produtos = quem?.produtos ? quem.produtos : e.produto ? campanhasCitadas(e.produto, { produtos: ctx.produtos, campanhas: nomes.map((n) => ({ id: n, nome: n, produtos: [n], canal: null })) }) : [];
  // Só lê o Ads quando a causa é ele: a ficha já diz o que fazer na campanha.
  const olhar = produtos.length ? m.produtos.filter((p) => produtos.includes(p.nome)) : m.baixaram.slice(0, 3);
  const ads = olhar.some((p) => (p.pontos < 0 || quem) && (p.causa === "ads" || p.causa === "so_ads")) ? (dizer("Vendo o Ads de quem puxou…"), await lerAds()) : null;
  const noAds = (produto: string) => {
    const delas = ads?.campanhas.filter((c) => c.produtos.includes(produto)).flatMap((c) => ads.analise.decisoes.filter((d) => d.id === c.id)) ?? [];
    return delas.length ? delas.map((d) => (delas.length > 1 ? `${d.nome}: ${d.titulo}` : d.titulo)).join(". ") : null;
  };
  return {
    texto: quem ? quem.texto : (e.produto && textoDoProduto(m, produtos)) || `${textoDaMargem(m, ctx.metas.liquida, jeitoDaMargem(pergunta))}${e.produto && !produtos.length ? "\n\nNão achei venda desse produto no dia nem na semana. Estes foram os que mais pesaram:" : ""}`,
    fichas: fichasDaMargem(m, { produtos, noAds, perdas: Boolean(quem) }), seguintes: seguintesDaMargem(m),
  };
}

async function promocao(e: Extract<Entendimento, { assunto: "promocao" }>, ctx: Contexto, dizer: Dizer): Promise<RespostaDoRobo> {
  if (!e.produto && !e.todos) return { texto: "De qual produto? Escreva o nome junto com o preço. Por exemplo: posso vender o Menta Limão a R$ 19,90?" };
  dizer(e.todos ? "Lendo as promoções de todos os anúncios. Leva uns 20 segundos…" : "Lendo as promoções no Mercado Livre…");
  const v = new URLSearchParams({ ...(e.produto ? { q: e.produto } : {}), ...(e.canal ? { canal: e.canal } : {}), ...(e.preco != null ? { preco: String(e.preco) } : {}) });
  const r = await pedir<{ texto: string; fichas: FichaDePromocao[] }>(`/api/robo/promocoes?${v}`);
  if (!r.ok) return { texto: r.texto };
  // Nenhum anúncio no ar: o mais comum é ter acabado, e aí é isso que ela precisa saber.
  if (!r.j.fichas.length && e.produto) {
    const fora = acabaramDe(e.produto, (await lerAds())?.estoques, e.canal, ctx.produtos);
    return { texto: fora.length ? `${fora.map((x) => comoEsta(x)).join("\n")}\n\nCom o anúncio fora do ar não tem promoção para mexer.` : r.j.texto };
  }
  if (e.minimo) return { texto: textoDoMinimo(r.j.fichas) };
  // Nem está em promoção nem tem onde entrar: o estoque não muda a resposta.
  if (!r.j.fichas.some((f) => f.grupo === "mexer" || f.emPromocao)) return e.sair && r.j.fichas.length ? { texto: "Ele não está em promoção agora: já está no preço cheio.", promocoes: r.j.fichas } : { texto: r.j.texto, promocoes: r.j.fichas };
  // O estoque decide antes da conta. A leitura é a mesma do Ads, que costuma já estar na mão.
  dizer("Conferindo o estoque…");
  const ads = await lerAds(), fichas = ads ? segurarPorEstoque(r.j.fichas, ads.estoques ?? [], ads.hoje) : r.j.fichas;
  if (e.sair) return sairDaPromocao(fichas, ads);
  return { texto: textoDasPromocoes(fichas, e.preco), promocoes: fichas };
}

/** "Tiro da promoção?": sim se o estoque está acabando. Por outro motivo, não tem regra: é com o dono. */
function sairDaPromocao(fichas: FichaDePromocao[], ads: LeituraPronta | null): RespostaDoRobo {
  const nela = fichas.filter((f) => f.emPromocao), tirar = nela.filter((f) => f.tirar);
  if (tirar.length) return { texto: tirar.length === nela.length ? "Sim. O estoque está acabando: deixe no preço cheio." : `Só ${tirar.length === 1 ? "este" : "estes"}, que ${tirar.length === 1 ? "está" : "estão"} com o estoque acabando:`, promocoes: tirar };
  if (nela.every((f) => f.emPromocao!.queima)) return { texto: `Não. Este produto está em ${nela[0].emPromocao!.queima}, por decisão do Cauã.`, promocoes: nela };
  const noCanal = (f: FichaDePromocao) => ads?.estoques?.find((x) => x.produto === f.produto && x.canal === f.canal), leu = nela.every((f) => noCanal(f)?.estoque);
  // O outro anúncio dele pode estar acabando, já no preço cheio: é desse que ela pode estar falando.
  const jaCheio = fichas.filter((f) => { const x = f.emPromocao ? undefined : noCanal(f); return x?.promocao === null && acabando(x, ads!.hoje, ads!.regras); }).map((f) => `${f.nome}: o estoque está acabando, e ele já está no preço cheio. Deixe assim.\n\n`).join("");
  // E o que acabou de vez nem aparece aqui.
  const fora = (ads?.estoques ?? []).filter((x) => jaAcabou(x) && fichas.some((f) => f.produto === x.produto) && !fichas.some((f) => f.produto === x.produto && f.canal === x.canal)).map((x) => `${comoEsta(x)} Nesse não tem o que tirar.\n\n`).join("");
  const estoque = nela.length === 1 && (fichas.length > 1 || fora) ? `o estoque de ${nela[0].nome}` : "o estoque dele";
  return { texto: `${fora}${jaCheio}${leu ? `${estoque[0].toUpperCase()}${estoque.slice(1)} não está acabando, e a regra só manda tirar da promoção nesse caso.` : `Não consegui ler ${estoque} agora. A regra só manda tirar da promoção quando o estoque está acabando.`} Para tirar por outro motivo, fale com o Cauã.`, promocoes: nela, perguntarAoDono: true };
}

async function estoque(pergunta: string): Promise<RespostaDoRobo> {
  const r = await authedFetch(`/api/estoque/consulta?q=${encodeURIComponent(pergunta)}`, { cache: "no-store" }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as { respostas?: string[] } | null;
  return j?.respostas?.length ? { texto: j.respostas.join("\n\n") } : { texto: "Não consegui conferir o estoque agora. Tente de novo em instantes." };
}
