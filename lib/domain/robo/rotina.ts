/**
 * O que o robô diz do dia: o resumo da manhã, quem espera resposta, a meta, a reputação e as
 * tarefas. A ordem da manhã é a do dono: cliente, margem de ontem, Ads, promoções, estoque.
 * O que não deu para ler vira "não consegui ler", nunca "não tem". Puro.
 */
import type { MetaDoDia } from "../ao-vivo";
import { fmtBRL } from "../calc";
import { diasNoMesDe } from "./dias-do-mes";
import { acabando } from "./estoque-acabando";
import type { MargemDoDia } from "./margem-do-dia";
import type { FichaDePromocao } from "./promocoes";
import { margemVisivel, pctBR, type DecisaoAds } from "./regras-ads";
import { MINUTOS_DA_RESPOSTA } from "./regras-da-loja";
import { planoDoFull, type ForaDeLinha } from "./reposicao-full";
import type { LeituraPronta, Resposta } from "./responder";

/** Só contagem: nome e texto de comprador não saem do servidor. `null` = não consegui ler. */
export type AtendimentoDoRobo = { perguntas: number | null; conversas: number | null; reclamacoes: { abertas: number; /** AAAA-MM-DD da mais antiga. */ desde: string | null } | null };
export type TarefasDoDia = { titulo: string; atrasada: boolean; hoje: boolean; fazendo: boolean }[];

const contar = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;
const juntar = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);
const maiuscula = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
const diaMes = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const PERGUNTAS_DA_MANHA = { clientes: "Quem está esperando resposta?", margem: "Como foi ontem?", ads: "O que eu faço no Ads hoje?", promocoes: "Quais promoções valem a pena?", estoque: "O que está acabando?", full: "O que mando para o Full?", tarefas: "Quais são as minhas tarefas?" } as const;

// ── clientes ──────────────────────────────────────────────────────────────

function esperando(a: AtendimentoDoRobo): string {
  const tem = [a.perguntas ? contar(a.perguntas, "pergunta", "perguntas") : "", a.conversas ? contar(a.conversas, "mensagem", "mensagens") : ""].filter(Boolean), total = (a.perguntas ?? 0) + (a.conversas ?? 0);
  const faltou = [a.perguntas == null ? "as perguntas" : "", a.conversas == null ? "as mensagens" : ""].filter(Boolean);
  const nota = faltou.length ? ` Não consegui ler ${juntar(faltou)}: olhe na aba Atendimento.` : "";
  return tem.length ? `${juntar(tem)} esperando resposta.${nota}` : faltou.length === 2 ? "não consegui ler agora. Olhe na aba Atendimento." : `${total === 0 && !faltou.length ? "ninguém esperando resposta." : ""}${nota}`.trim();
}
const daReclamacao = (a: AtendimentoDoRobo, dono: boolean) => {
  const r = a.reclamacoes;
  if (!r) return "Não consegui ler as reclamações: olhe no Mercado Livre.";
  if (!r.abertas) return "";
  return `${contar(r.abertas, "reclamação aberta", "reclamações abertas")}${r.desde ? `, ${r.abertas === 1 ? "de" : "a mais antiga de"} ${diaMes(r.desde)}` : ""}. ${dono ? "Veja hoje." : "Mostre para o Cauã hoje, antes de responder."}`;
};

export function responderClientes(a: AtendimentoDoRobo | null, dono: boolean, soReclamacao = false): Resposta {
  if (!a) return { texto: "Não consegui ler o atendimento agora. Olhe na aba Atendimento." };
  const reclamacao = daReclamacao(a, dono);
  if (soReclamacao) return { texto: reclamacao || "Nenhuma reclamação aberta.", seguintes: ["Chegou uma reclamação. O que eu faço?"] };
  const tem = (a.perguntas ?? 0) + (a.conversas ?? 0) > 0;
  return { texto: [`${maiuscula(esperando(a))}${tem ? ` Responda na aba Atendimento, das mais antigas para as mais novas.${a.perguntas ? ` Pergunta é em até ${MINUTOS_DA_RESPOSTA} minutos.` : ""}` : ""}`, reclamacao].filter(Boolean).join("\n\n"), ...(a.reclamacoes?.abertas ? { seguintes: ["Chegou uma reclamação. O que eu faço?"] } : {}) };
}

// ── metas ─────────────────────────────────────────────────────────────────

/** O mês sai do alvo de hoje: ele é o que falta do mês até ontem ÷ os dias que restam. */
export function responderMetas(v: { hoje: string; vendasHoje: number; meta: MetaDoDia | null } | null): Resposta {
  if (!v) return { texto: "Não consegui ler as vendas de hoje agora. Tente de novo em um minuto." };
  const m = v.meta, vendeu = `Hoje a loja vendeu ${fmtBRL(v.vendasHoje)}`;
  if (!m) return { texto: `${vendeu}. Não tem meta cadastrada para este mês.` };
  if (m.mesBatido) return { texto: `${vendeu}. A meta do mês já foi batida: ${fmtBRL(m.metaDoMes)}.` };
  const resta = diasNoMesDe(v.hoje) - Number(v.hoje.slice(8, 10)) + 1, faltaNoMes = Math.max(m.alvo * resta - v.vendasHoje, 0), mes = m.metaDoMes - faltaNoMes;
  const dia = m.batida || m.falta <= 0 ? "Hoje a meta do dia já foi batida." : `Faltam ${fmtBRL(m.falta)} para a meta de hoje, que é ${fmtBRL(m.alvo)}.`;
  return { texto: `${dia} ${vendeu} até agora.\n\nNo mês, a Meta ${m.metaIndex} é ${fmtBRL(m.metaDoMes)}. A loja já vendeu ${fmtBRL(mes)}, e faltam ${fmtBRL(faltaNoMes)}${resta > 1 ? ` em ${resta} dias, contando hoje` : " hoje"}.`, seguintes: ["Como foi ontem?"] };
}

// ── reputação ─────────────────────────────────────────────────────────────

export type ReputacaoDoML = { level_id?: string | null; power_seller_status?: string | null; metrics?: Partial<Record<"claims" | "cancellations" | "delayed_handling_time", { rate?: number } | null>> | null };
/** Os limites do MercadoLíder: lib/domain/mercadolider-requisitos.ts. */
const LIMITES = [["Reclamações", "claims", 0.01], ["Cancelamentos", "cancellations", 0.005], ["Envios atrasados", "delayed_handling_time", 0.06]] as const;
const CORES: Record<string, string> = { "5_green": "verde, a melhor", "4_light_green": "verde-clara", "3_yellow": "amarela", "2_orange": "laranja", "1_red": "vermelha" };
const LIDER: Record<string, string> = { silver: "MercadoLíder", gold: "MercadoLíder Gold", platinum: "MercadoLíder Platinum" };
const PERTO = 0.7;
const pct2 = (r: number) => `${(r * 100).toFixed(2).replace(".", ",").replace(/,?0+$/, "")}%`;

export function responderReputacao(r: ReputacaoDoML | null): Resposta {
  if (!r?.level_id) return { texto: "Não consegui ler a reputação agora. Ela aparece no Mercado Livre, em Reputação." };
  const lidos = LIMITES.flatMap(([nome, campo, limite]) => { const taxa = r.metrics?.[campo]?.rate; return taxa == null ? [] : [{ nome, taxa, limite }]; });
  const passou = lidos.filter((x) => x.taxa >= x.limite), perto = lidos.filter((x) => x.taxa < x.limite && x.taxa >= x.limite * PERTO), nomes = (xs: typeof lidos) => juntar(xs.map((x) => x.nome.toLowerCase()));
  const selo = LIDER[r.power_seller_status ?? ""];
  return { texto: [
    `A reputação está ${CORES[r.level_id] ?? "com um nível que eu não conheço"}${selo ? `, com o selo ${selo}` : ""}.`,
    lidos.map((x) => `• ${x.nome}: ${pct2(x.taxa)} (o limite é ${pct2(x.limite)})`).join("\n"),
    passou.length ? `Passou do limite em ${nomes(passou)}: fale com o Cauã hoje.` : perto.length ? `Está perto do limite em ${nomes(perto)}: avise o Cauã.` : lidos.length ? "Está tudo dentro do limite." : "",
    "Este número muda uma vez por dia.",
  ].filter(Boolean).join("\n\n") };
}

// ── tarefas ───────────────────────────────────────────────────────────────

const NA_LISTA = 8;
export function responderTarefas(t: TarefasDoDia | null): Resposta {
  if (!t) return { texto: "Não consegui ler as suas tarefas agora. Olhe na aba Tarefas." };
  const dia = t.filter((x) => x.atrasada || x.hoje).sort((a, b) => Number(b.atrasada) - Number(a.atrasada)), resto = t.length - dia.length;
  const depois = resto ? `\n\nMais ${contar(resto, "tarefa", "tarefas")} para os próximos dias ou sem prazo, na aba Tarefas.` : "";
  if (!dia.length) return { texto: `Nenhuma tarefa sua para hoje.${depois}` };
  const linhas = dia.slice(0, NA_LISTA).map((x) => `• ${x.atrasada ? "ATRASADA: " : ""}${x.titulo}${x.fazendo ? " (já começou)" : ""}`), sobra = dia.length - linhas.length;
  return { texto: `${contar(dia.length, "tarefa sua", "tarefas suas")} para hoje:\n\n${linhas.join("\n")}${sobra > 0 ? `\n• e mais ${sobra}, na aba Tarefas` : ""}${depois}` };
}

// ── a manhã ───────────────────────────────────────────────────────────────

export type DadosDaManha = { atendimento: AtendimentoDoRobo | null; margem: MargemDoDia | null; ads: LeituraPronta | null; /** Já com o estoque conferido. */ promocoes: FichaDePromocao[] | null; tarefas: TarefasDoDia | null; metaLiquida: number; dono: boolean; foraDeLinha?: ForaDeLinha };
const URGENTES = 3;

/** Margem ruim primeiro, da que mais perde para a que menos perde. A nova que quase não aparece gasta centavos: não é urgente. */
const SEGURA_A_PERDA: ReadonlySet<DecisaoAds["acao"]> = new Set(["subir_roas", "cortar_verba", "tirar_promocao"]);
export function maisUrgentes(l: LeituraPronta, quantas = URGENTES): DecisaoAds[] {
  const lucro = new Map(l.campanhas.map((c) => [c.id, c.lucroDireto ?? Infinity]));
  return [...l.analise.porGrupo.mexer].sort((a, b) => { const g = Number(SEGURA_A_PERDA.has(b.acao)) - Number(SEGURA_A_PERDA.has(a.acao)); if (g) return g; const x = lucro.get(a.id) ?? Infinity, y = lucro.get(b.id) ?? Infinity; return x === y ? 0 : x - y; }).slice(0, quantas);
}

export function resumoDaManha(d: DadosDaManha): Resposta {
  const NAO_LI = "não consegui ler agora. Toque no assunto aqui embaixo para tentar de novo.";
  const clientes = d.atendimento ? [esperando(d.atendimento), daReclamacao(d.atendimento, d.dono)].filter(Boolean).join(" ") : NAO_LI;

  const m = d.margem, margem = !m ? NAO_LI : m.margem == null ? "não teve venda." : `${pctBR(m.margem)}${margemVisivel(m.margem) >= d.metaLiquida ? `, dentro da meta de ${d.metaLiquida}%.` : `, abaixo da meta de ${d.metaLiquida}%. Veja qual produto puxou.`}`;

  const mexer = d.ads?.analise.porGrupo.mexer.length ?? 0, decisoes = d.ads ? maisUrgentes(d.ads) : [];
  const ads = !d.ads ? NAO_LI : !mexer ? "nenhuma campanha para mexer hoje." : `${contar(mexer, "campanha", "campanhas")} para mexer. ${mexer > URGENTES ? `As ${URGENTES} mais urgentes estão` : mexer === 1 ? "Ela está" : "Elas estão"} aqui embaixo.`;

  const p = d.promocoes, sair = p?.filter((f) => f.tirar).length ?? 0, entrar = p?.filter((f) => f.grupo === "mexer" && !f.tirar).length ?? 0, conferir = p?.filter((f) => f.grupo === "conferir").length ?? 0;
  const promocoes = !p ? NAO_LI : sair + entrar + conferir ? `${juntar([sair ? `${sair} para tirar` : "", entrar ? `${entrar} para entrar` : "", conferir ? `${conferir} para conferir` : ""].filter(Boolean))}.` : "nada para mudar.";

  const estoques = d.ads?.estoques, plano = estoques?.length ? planoDoFull(estoques, undefined, d.foraDeLinha) : null, coleta = plano ? [...plano.agora, ...plano.junto].filter((i) => i.enviar > 0) : [];
  const acabam = estoques?.filter((e) => acabando(e, d.ads!.hoje, d.ads!.regras)).length ?? 0, comprar = plano?.agora.filter((i) => !i.enviar).length ?? 0;
  const partes = [coleta.length ? `agende a coleta do Full (${contar(coleta.length, "produto", "produtos")}, ${contar(plano!.unidades, "unidade", "unidades")}).` : "", comprar ? `${contar(comprar, "produto do Full precisa", "produtos do Full precisam")} de compra: avise o Cauã.` : "", acabam ? `${contar(acabam, "produto acaba", "produtos acabam")} antes de chegar mais.` : ""].filter(Boolean);
  const estoque = !plano ? NAO_LI : partes.length ? partes.join(" ") : "nada acabando e nada para mandar ao Full.";

  const t = d.tarefas, hoje = t?.filter((x) => x.atrasada || x.hoje).length ?? 0, atrasadas = t?.filter((x) => x.atrasada).length ?? 0;
  const tarefas = !t ? "" : hoje ? `\n\nVocê tem ${contar(hoje, "tarefa", "tarefas")} para hoje${atrasadas ? `, ${contar(atrasadas, "atrasada", "atrasadas")}` : ""}.` : "";

  const Q = PERGUNTAS_DA_MANHA;
  return {
    texto: `Siga nesta ordem:\n\n1. Clientes: ${clientes}\n2. Margem de ontem: ${margem}\n3. Ads: ${ads}\n4. Promoções: ${promocoes}\n5. Estoque: ${estoque}${tarefas}\n\nToque em qual você quer ver:`,
    ...(decisoes.length ? { decisoes } : {}),
    seguintes: [Q.clientes, Q.margem, Q.ads, Q.promocoes, ...(coleta.length || comprar || !acabam ? [Q.full] : []), ...(acabam ? [Q.estoque] : []), ...(hoje ? [Q.tarefas] : [])],
  };
}
