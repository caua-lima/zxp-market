/**
 * As perguntas do dia que não são de uma campanha: por onde começar, quem espera resposta,
 * o que mandar para o Full, a meta, a reputação e as tarefas. Puro.
 *
 * Só entra quando a pergunta é claramente disso. "O cliente pediu desconto, o que eu falo?"
 * não é "quem está esperando resposta?": essa não tem regra, e vai para o dono.
 */
export type AssuntoDaRotina = "manha" | "clientes" | "reclamacao" | "reposicao" | "metas" | "reputacao" | "tarefas";
export type PerguntaDaRotina = { assunto: "rotina"; qual: AssuntoDaRotina; /** Só na reposição: o produto citado. */ produto?: string };
export type RegraDaRotina = { assunto: "regra"; id: "reposicao-full" | "reclamacao" | "responder-cliente" };

const DIA_INTEIRO = /\b(comec\w*|inici\w*|abr(o|ir)|organiz\w*)\b.*\b(o|meu) dia\b|\b(resumo|rotina|lista) (da|de|desta) manha\b|\b(minha|a) rotina\b|\bmeu dia\b/;
const POR_ONDE = /^(e |entao )?(por|de) onde (eu |a gente )?comec\w*( hoje| agora| primeiro)?$/;
const O_QUE_TEM = /^(e |entao )?(o )?que (eu |a gente |voce )?(faco|devo fazer|preciso fazer|tenho que fazer|vou fazer|tenho (para|pra) fazer|tem (para|pra) fazer|tem (para|pra)|falta fazer)( (de )?(hoje|agora|primeiro))*$/;

const PERGUNTAS = /\b(perguntas?|mensage(m|ns)|conversas?|atendimento)\b/, PESSOAS = /\b(clientes?|compradores?|alguem|quem)\b/;
const ESPERANDO = /\b(esperando|aguardando|sem respo\w*|nao respondid\w*|pendentes?|(para|pra|falta) respond\w*)\b/, TEM = /\b(tem|tenho|quantas|novas?|abert[ao]s?|cheg(ou|aram)|como (esta|ta|anda))\b/;
const CASO = /\b(posso|falo|digo|pediu|quer|perguntou|reclamou|disse|falou|devolv\w*|nota|desconto)\b/;
const RECLAMACAO = /\b(reclamac(ao|oes)|mediac(ao|oes))\b/;
const COMO = /\b(como|o que|faco|fazer|devo|posso|regra|quando)\b/;

const PARA_O_FULL = /\b(mand\w*|envi\w*|rep(or|onho|omos)|reposicao|abastec\w*|lev(o|ar|amos))\b.*\bfull\b|\bfull\b.*\b(mand\w*|envi(o|ar|amos)|repor|reposicao|abastec\w*)\b/;
const DA_COLETA = /\b(agend\w*|marc(o|ar|amos)|precis\w*|tem|proxima)\b.*\bcoleta\b|\bcoleta\b.*\b(agend\w*|marc(o|ar)|hoje|full)\b/;
const REPOR = /^(o )?que (eu )?(preciso |tenho que |devo )?(repor|reponho|mando|mandar)( hoje| agora| primeiro)?$/;

const NAO_E_META = /\b(margem|roas|verba|ads|campanhas?|liquida|bruta|configur\w*|cadastr\w*|defin\w*|calcul\w*|mud(o|ar)|(o )?que (e|significa))\b|%/;
const TAREFAS = /\b(minhas?|quais|quantas|tenho|tem|hoje|atrasad\w*|pendentes?|falta\w*|ver)\b/, MEXE_NA_TAREFA = /\b(como|cri\w*|apag\w*|exclu\w*|mud\w*|atribu\w*|serve|travei|passa\w*)\b/;

export function daRotina(p: { t: string; semNome: boolean; doProduto: string; noAds: boolean; falaDeAds: boolean; falaDePromocao: boolean; /** Quantas palavras eu não conheço, fora as destes assuntos. */ estranhas: number }): PerguntaDaRotina | RegraDaRotina | null {
  const { t } = p, r = (qual: AssuntoDaRotina): PerguntaDaRotina => ({ assunto: "rotina", qual }), regra = (id: RegraDaRotina["id"]): RegraDaRotina => ({ assunto: "regra", id });
  if (p.falaDeAds || p.falaDePromocao || p.estranhas > 1) return null;

  // "Quanto mando da tigela para o Full?" pede a conta. "Posso mandar?" é outra pergunta, e quem sabe é o dono.
  if ((PARA_O_FULL.test(t) || DA_COLETA.test(t) || (p.semNome && REPOR.test(t))) && !/\b(custo|custou|paguei|registr\w*|nota|etiqueta\w*)\b/.test(t)) {
    if (p.doProduto) return /\b(quant[oa]s?|preciso|precisa|quando)\b/.test(t) ? { ...r("reposicao"), produto: p.doProduto } : null;
    if (p.semNome && !/^(como|posso|por ?que)\b/.test(t)) return /\b(quando|regra|quantos dias)\b/.test(t) && !/\b(hoje|agora)\b/.test(t) ? regra("reposicao-full") : r("reposicao");
  }
  if (!p.semNome) return null;

  if (DIA_INTEIRO.test(t) || (!p.noAds && (POR_ONDE.test(t) || O_QUE_TEM.test(t)))) return r("manha");
  if (RECLAMACAO.test(t)) return COMO.test(t) || !TEM.test(t) ? regra("reclamacao") : r("reclamacao");
  if (/^como (eu )?(respondo|responder|atendo|atender)\b/.test(t) && (PERGUNTAS.test(t) || PESSOAS.test(t))) return regra("responder-cliente");
  if (!CASO.test(t) && ((ESPERANDO.test(t) && (PERGUNTAS.test(t) || (PESSOAS.test(t) && /\b(respo\w*|retorno|clientes?|compradores?)\b/.test(t)))) || (PERGUNTAS.test(t) && TEM.test(t)))) return r("clientes");
  if (/\b(reputac(ao|oes)|termometro|mercado ?lider\w*|medalha)\b/.test(t)) return r("reputacao");
  if (/\bmetas?\b/.test(t) && !NAO_E_META.test(t)) return r("metas");
  if (/\btarefas?\b/.test(t) && TAREFAS.test(t) && !MEXE_NA_TAREFA.test(t)) return r("tarefas");
  return null;
}

/** As palavras destes assuntos: aqui elas não são um porém. */
export const DA_ROTINA = /^(client\w*|comprador\w*|pergunt\w*|mensage\w*|convers\w*|atend\w*|respo\w*|retorno|alguem|aguard\w*|pendent\w*|abert[ao]s?|reclamac\w*|mediac\w*|mand\w*|envi\w*|rep(or|onho|osicao)|abastec\w*|lev(o|ar)|colet\w*|agend\w*|marc\w*|proxima|reputac\w*|termometro|lider\w*|mercadolider\w*|medalha|metas?|bat\w*|falt\w*|ating\w*|alcanc\w*|tarefas?|atrasad\w*|minhas?|rotina|manha|comec\w*|inici\w*|organiz\w*|unidades?|chegar\w*|quais|como|longe|perto)$/;
