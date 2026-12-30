/**
 * O QUE MANDAR PARA O FULL (regra do dono, 30/12/2026).
 *
 * Com 20 dias de estoque no Full já se agenda a coleta, e vai o bastante para ficar com 40
 * dias QUANDO CHEGAR. Na mesma coleta entra quem tem até 30 dias. O estoque de casa é o mesmo
 * das agências: o Full vai na frente, mas ficam em casa os próximos dias de venda delas.
 *
 * "Dias no Full" conta o que já está a caminho: senão ele mandaria agendar de novo todo dia. Puro.
 */
import type { FichaDoRobo } from "./ficha";
import type { EstoqueNoCanal } from "./montar-ads";
import type { Resposta } from "./responder";

export type RegrasDoFull = {
  /** Com até tantos dias no Full, agenda a coleta. */ coletar: number;
  /** Dias de venda que ele tem que ter quando o envio chegar. */ alvo: number;
  /** Até tantos dias, vai junto na coleta que já vai sair. */ juntar: number;
  /** Do agendamento até ficar à venda. */ chegada: number;
  /** Dias de venda das agências que ficam em casa. */ reserva: number;
};
export const REGRAS_FULL: RegrasDoFull = { coletar: 20, alvo: 40, juntar: 30, chegada: 10, reserva: 10 };

/** O que a conta do Full precisa, além do estoque. */
export type DadosDaReposicao = {
  /** Vendas por dia no Full. null = não vendeu no mês. */
  porDia: number | null;
  /** Tudo que já está indo para o Full, em todos os envios. */
  aCaminho: number;
  /** Unidades em casa. null = o produto não tem anúncio das agências, e o Dash não vê a prateleira. */
  emCasa: number | null;
  /** Do que está em casa, quanto já está num envio agendado. */
  separado: number;
  /** Vendas por dia nas agências, que saem do mesmo estoque de casa. */
  porDiaEmCasa: number;
};

export type ItemDaReposicao = {
  produto: string; quando: "agora" | "junto";
  noFull: number; aCaminho: number; porDia: number; dias: number;
  /** Quanto o Full precisa para ficar com o alvo na chegada. */ precisa: number;
  enviar: number; falta: number;
  emCasa: number | null; reserva: number; queima?: string;
};
export type PlanoDoFull = { agora: ItemDaReposicao[]; junto: ItemDaReposicao[]; semLer: string[]; unidades: number };

export function itemDaReposicao(e: EstoqueNoCanal, r: RegrasDoFull = REGRAS_FULL): Omit<ItemDaReposicao, "quando"> | null {
  const d = e.reposicao;
  if (e.canal !== "full" || !e.estoque || !d?.porDia) return null;
  const noFull = Math.max(e.estoque.unidades, 0), tem = noFull + d.aCaminho;
  // Até chegar, o que está lá continua vendendo. Se acabar antes, não vende abaixo de zero.
  const naChegada = Math.max(tem - d.porDia * r.chegada, 0), precisa = Math.max(Math.ceil(d.porDia * r.alvo - naChegada - 1e-9), 0);
  const reserva = Math.ceil(d.porDiaEmCasa * r.reserva - 1e-9), livre = d.emCasa == null ? Infinity : Math.max(d.emCasa - d.separado - reserva, 0), enviar = Math.min(precisa, livre);
  return { produto: e.produto, noFull, aCaminho: d.aCaminho, porDia: d.porDia, dias: Math.floor(tem / d.porDia + 1e-9), precisa, enviar, falta: precisa - enviar, emCasa: d.emCasa, reserva, ...(e.queima ? { queima: e.queima } : {}) };
}

export function planoDoFull(estoques: readonly EstoqueNoCanal[], r: RegrasDoFull = REGRAS_FULL): PlanoDoFull {
  const itens = estoques.flatMap((e) => itemDaReposicao(e, r) ?? []).sort((a, b) => a.dias - b.dias || b.porDia - a.porDia);
  const agora = itens.filter((i) => i.dias <= r.coletar).map((i) => ({ ...i, quando: "agora" as const }));
  // Sem nada para mandar agora não tem coleta para aproveitar.
  const tem = agora.some((i) => i.enviar > 0 && !i.queima);
  const junto = tem ? itens.filter((i) => i.dias > r.coletar && i.dias <= r.juntar && i.enviar > 0 && !i.queima).map((i) => ({ ...i, quando: "junto" as const })) : [];
  return { agora, junto, semLer: estoques.filter((e) => e.canal === "full" && !e.estoque).map((e) => e.produto), unidades: [...agora, ...junto].reduce((s, i) => s + (i.queima ? 0 : i.enviar), 0) };
}

const ritmo = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1).replace(".", ",").replace(/,0$/, ""));
const dias = (n: number) => (n < 1 ? "menos de 1 dia" : n === 1 ? "1 dia" : `${n} dias`);
const contar = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;
export const regraDoFull = (r: RegrasDoFull = REGRAS_FULL) => `Com ${r.coletar} dias ou menos no Full, agende a coleta. Mande o bastante para ter ${r.alvo} dias quando chegar.`;

export function fichaDaReposicao(i: ItemDaReposicao, r: RegrasDoFull = REGRAS_FULL): FichaDoRobo {
  const base = { id: `full|${i.produto}`, nome: `${i.produto} - Full` };
  const como = `Vende ${ritmo(i.porDia)} por dia. Tem ${i.noFull} un no Full${i.aCaminho ? ` e ${i.aCaminho} a caminho` : ""}: ${i.noFull + i.aCaminho > 0 ? `dá para ${dias(i.dias)}` : "acabou"}.`;
  if (i.queima) return { ...base, grupo: "conferir", titulo: "Fale com o Cauã antes de mandar", porque: como, regra: `Este produto está em ${i.queima}, por decisão do Cauã.`, avisos: [] };
  const casa = i.emCasa == null ? "" : ` Em casa tem ${i.emCasa} un${i.reserva ? `, e ${i.reserva} ficam para as agências` : ""}.`;
  const avisos = [
    i.emCasa == null ? "O Dash não vê quanto tem deste em casa. Conte antes de agendar." : "",
    i.falta && i.enviar ? `Faltam ${i.falta} un para chegar nos ${r.alvo} dias. Compra é com o Cauã.` : "",
    i.noFull <= 0 ? "Ele ficou sem estoque no Full, então pode vender mais por dia do que a conta mostra." : "",
  ].filter(Boolean);
  if (!i.enviar) return { ...base, grupo: "conferir", titulo: `Precisa de ${i.falta} un, e em casa não sobra`, porque: `${como}${casa}`, regra: "Compra é com o Cauã: avise ele hoje.", avisos };
  return { ...base, grupo: "mexer", titulo: `Mande ${i.enviar} un`, porque: `${como}${casa}`, regra: i.quando === "junto" ? `Tem até ${r.juntar} dias: aproveite a coleta que já vai sair.` : regraDoFull(r), avisos };
}

/** "O que mando para o Full?" e "quanto mando da tigela?". `citado`: só os anúncios do produto da pergunta. */
export function responderReposicao(estoques: readonly EstoqueNoCanal[] | undefined, citado: readonly EstoqueNoCanal[] | null, r: RegrasDoFull = REGRAS_FULL): Resposta & { fichas?: FichaDoRobo[] } {
  if (!estoques?.length) return { texto: "Não consegui ler o estoque agora. Tente de novo em um minuto." };
  const p = planoDoFull(estoques, r);
  if (citado) {
    const noFull = citado.filter((e) => e.canal === "full");
    if (!noFull.length) return { texto: "Este produto não tem anúncio no ar no Full. Se é para mandar, fale com o Cauã.", perguntarAoDono: true };
    const linhas: string[] = [], fichas: FichaDoRobo[] = [];
    for (const e of noFull) {
      const i = itemDaReposicao(e, r), noPlano = [...p.agora, ...p.junto].find((x) => x.produto === e.produto);
      if (noPlano) fichas.push(fichaDaReposicao(noPlano, r));
      else if (!e.estoque) linhas.push(`${e.produto}: não consegui ler o estoque agora.`);
      else if (!i) linhas.push(`${e.produto}: não vendeu no Full nos últimos 30 dias, então não dá para calcular. Fale com o Cauã.`);
      else linhas.push(`${e.produto}: não precisa mandar agora. Tem ${i.noFull} un no Full${i.aCaminho ? ` e ${i.aCaminho} a caminho` : ""}, e dá para ${dias(i.dias)}. ${i.dias <= r.juntar ? `Só vale se já for sair uma coleta: aí mande ${i.enviar} un.` : `Agende quando chegar em ${r.coletar} dias.`}`);
    }
    return { texto: linhas.join("\n\n") || (fichas.some((f) => f.grupo === "mexer") ? "Sim, mande na próxima coleta:" : "Ele precisa de estoque no Full:"), ...(fichas.length ? { fichas } : {}) };
  }
  const nota = p.semLer.length ? `\n\nNão consegui ler o estoque de ${p.semLer.length <= 3 ? p.semLer.join(", ") : `${p.semLer.length} produtos`} agora.` : "";
  if (!p.agora.length) return { texto: `Nada para mandar agora. Todos os produtos do Full têm mais de ${r.coletar} dias de estoque, contando o que já está a caminho.${nota}` };
  const mandar = p.agora.filter((i) => i.enviar > 0 && !i.queima), comprar = p.agora.filter((i) => !i.enviar && !i.queima).length, q = mandar.length + p.junto.length;
  const fichas = [...mandar, ...p.agora.filter((i) => !mandar.includes(i)), ...p.junto].map((i) => fichaDaReposicao(i, r));
  if (!mandar.length) return { texto: `Tem produto acabando no Full, mas em casa não sobra para mandar. Avise o Cauã:${nota}`, fichas };
  return {
    texto: [
      `Agende uma coleta hoje: ${contar(q, "produto", "produtos")}, ${contar(p.unidades, "unidade", "unidades")} no total.`,
      p.junto.length ? `${contar(p.junto.length, "deles ainda não é urgente, mas aproveita", "deles ainda não são urgentes, mas aproveitam")} a mesma viagem.` : "",
      comprar ? `${contar(comprar, "produto precisa", "produtos precisam")} de compra: em casa não sobra.` : "",
      `Contei ${r.chegada} dias entre agendar e ficar à venda.`,
    ].filter(Boolean).join(" ") + nota, fichas,
  };
}
