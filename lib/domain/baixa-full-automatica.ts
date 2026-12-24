import { parseBRNumber } from "./calc";
import type { BaixaPendente } from "./envios-full-ml";
import { planejarTransferencia, type PernaDoLivro } from "./transferencia-estoque";

/**
 * A BAIXA AUTOMÁTICA DO FULL, a parte pura (pedido do dono, 24/12/2026).
 *
 * Dada uma linha de baixa (planejarBaixas, em envios-full-ml.ts), monta o que
 * vai pro livro: a transferência das Agências pro Full, a saída pro Full e o
 * registro de auditoria de cada movimento. Quem grava é o servidor
 * (lib/ml/baixa-full-automatica.ts), na leitura dos envios.
 *
 * É o MESMO trâmite do botão "Dar baixa" (EnviosFullML › darBaixa, que usa
 * envio-full-agencias.ts › trazerDasAgencias): mesmos ids — a baixa à mão e a
 * automática nunca duplicam —, mesmas duas pernas, mesmo tipo `saida_full`.
 * Diferenças de propósito:
 *
 *  - NÃO mexe no anúncio do ML (escolha do dono). O anúncio de agência já
 *    desce quando o prazo de editar o envio passa (planejarTravamento); se a
 *    reserva deste envio não o desceu, vira aviso pra conferir à mão;
 *  - NÃO deixa o estoque de casa negativo. Faltou unidade em casa pra cobrir
 *    o envio, a baixa para e avisa: é compra por lançar, e um número negativo
 *    escondia isso. Lançada a compra, a próxima leitura dá a baixa sozinha.
 *
 * Puro e autossuficiente (sem `@/`): testado em baixa-full-automatica.test.ts.
 */

/** Quem assina a baixa automática no livro e na auditoria — o mesmo autor da reserva e do anúncio que a leitura dos envios mexe. */
export const AUTOR_DA_BAIXA = "ml-sync";

export type ProdutoNaBaixa = { id: string; name?: string; qtdLocal?: number; custoMedio?: number; custo?: unknown };

/** Um movimento pronto pra gravar (o formato de EstoqueMovimento, sem os campos que o servidor põe). */
export type MovimentoDaBaixaAutomatica = {
  id: string;
  productId: string;
  tipo: "saida_full" | "ajuste" | "entrada";
  quantidade: number;
  data: string;
  obs: string;
  custoUnit?: number;
  estoqueAntes?: number;
  custoMedioAntes?: number;
  transferenciaId?: string;
  transferenciaCom?: string;
};

export type RegistroDaAuditoria = {
  id: string;
  acao: "criar";
  entidade: "movimento";
  entidadeId: string;
  entidadeLabel: string;
  detalhe?: string;
  por: string;
  em: number;
};

export type LancamentoDaBaixa = {
  /** As duas pernas da transferência (quando o Full não tinha as unidades) e, por último, a saída pro Full. */
  movimentos: MovimentoDaBaixaAutomatica[];
  /** Um registro por movimento, mesmo id da auditoria do app (mov_{id}_r1). */
  auditoria: RegistroDaAuditoria[];
  /** Quantas unidades vieram das Agências (0 = o livro do Full já tinha). */
  trazido: number;
};

export type MotivoDaParada = "em-casa" | "invalido";

const nomeDe = (p: ProdutoNaBaixa) => String(p.name ?? "").trim() || p.id;
const casa = (p: ProdutoNaBaixa) => Math.max(Number(p.qtdLocal) || 0, 0);
/** O custo médio do cadastro, como a tela lê (estoque-compartilhado.ts › custoMedioDe). */
const custoDe = (p: ProdutoNaBaixa) => p.custoMedio ?? parseBRNumber(p.custo == null ? "" : String(p.custo));

function registro(movId: string, rotulo: string, detalhe: string, agora: number): RegistroDaAuditoria {
  return {
    id: `mov_${movId}_r1`, acao: "criar", entidade: "movimento", entidadeId: movId,
    entidadeLabel: rotulo.slice(0, 200), ...(detalhe ? { detalhe: detalhe.slice(0, 500) } : {}),
    por: AUTOR_DA_BAIXA, em: agora,
  };
}

const semIndefinidos = <T extends Record<string, unknown>>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const perna = (p: PernaDoLivro): MovimentoDaBaixaAutomatica => semIndefinidos({ ...p });

/**
 * O que gravar pra uma linha de baixa. `full` é o produto do Full (achado pelo
 * MLB do envio); `irmao`, o "… Agências" do mesmo sabor (null quando não há —
 * aí o estoque de casa é o do próprio produto). Os dois lidos AGORA: o
 * `qtdLocal` decide quanto vem das Agências.
 */
export function planejarLancamentoAutomatico(e: {
  baixa: BaixaPendente;
  data: string;
  full: ProdutoNaBaixa;
  irmao: ProdutoNaBaixa | null;
  agora: number;
}): { ok: true; lancamento: LancamentoDaBaixa } | { ok: false; codigo: MotivoDaParada; motivo: string } {
  const { baixa, full, irmao, data, agora } = e;
  const q = baixa.falta;
  if (!Number.isInteger(q) || q <= 0) return { ok: false, codigo: "invalido", motivo: "nada a baixar" };
  if (full.id !== baixa.productId) return { ok: false, codigo: "invalido", motivo: "produto diferente do da baixa" };

  const movimentos: MovimentoDaBaixaAutomatica[] = [];
  const auditoria: RegistroDaAuditoria[] = [];
  let trazido = 0;

  if (irmao) {
    const falta = q - casa(full);
    if (falta > 0) {
      const plano = planejarTransferencia({
        de: { id: irmao.id, nome: nomeDe(irmao), emCasa: casa(irmao), estoqueTotal: casa(irmao), custoMedio: custoDe(irmao) },
        para: { id: full.id, nome: nomeDe(full), estoqueTotal: casa(full), custoMedio: custoDe(full) },
        quantidade: falta, data, obs: `envio pro Full #${baixa.inboundId}`,
        // O mesmo id da transferência do botão (trazerDasAgencias): `full-` + o id da baixa.
        idBase: `full-${baixa.idLancamento}`,
      });
      if (!plano.ok) return { ok: false, codigo: "em-casa", motivo: plano.motivo };
      movimentos.push(perna(plano.saida), perna(plano.entrada));
      auditoria.push(
        registro(plano.saida.id, `${nomeDe(irmao)} · Transferência`, `${-plano.saida.quantidade} un para ${nomeDe(full)}`, agora),
        registro(plano.entrada.id, `${nomeDe(full)} · Transferência`, `${plano.entrada.quantidade} un de ${nomeDe(irmao)}${plano.custoUnit != null ? ` a ${plano.custoUnit}` : ""}`, agora),
      );
      trazido = falta;
    }
  } else if (casa(full) < q) {
    const tem = casa(full);
    return {
      ok: false, codigo: "em-casa",
      motivo: tem > 0 ? `Só há ${tem} un em casa em “${nomeDe(full)}” e o envio levou ${q}.` : `Não há estoque em casa em “${nomeDe(full)}” e o envio levou ${q}.`,
    };
  }

  const complemento = baixa.baixado > 0;
  movimentos.push({
    id: baixa.idLancamento, productId: full.id, tipo: "saida_full", quantidade: q, data,
    obs: complemento
      ? `Envio Full #${baixa.inboundId} · baixa automática: complemento de +${q} até as ${baixa.alvo} enviadas (já baixadas ${baixa.baixado})`
      : `Envio Full #${baixa.inboundId} · baixa automática: ${baixa.enviado} enviadas, ML recebeu ${baixa.recebido}`,
  });
  auditoria.push(registro(baixa.idLancamento, nomeDe(full), `baixa automática do envio Full #${baixa.inboundId}: ${q} un`, agora));
  return { ok: true, lancamento: { movimentos, auditoria, trazido } };
}

/**
 * Do que veio das Agências, quanto pode AINDA estar no anúncio de agência do
 * ML: a parte que a reserva deste envio não tirou de lá quando o prazo de
 * editar passou. É a conta de aDescontarDoAnuncio (envio-full-agendado.ts),
 * só que com a reserva do próprio envio.
 */
export function aindaNoAnuncio(trazido: number, reservasDoEnvio: readonly { quantidade: number; anuncioJaBaixado?: boolean }[]): number {
  const fora = reservasDoEnvio.filter((r) => r.anuncioJaBaixado).reduce((s, r) => s + Math.max(Number(r.quantidade) || 0, 0), 0);
  return Math.max(Math.trunc(Number(trazido) || 0) - fora, 0);
}

export type LinhaDoAviso = {
  idLancamento: string;
  nome: string;
  quantidade: number;
  enviado: number;
  recebido: number;
  complemento: boolean;
  /** Unidades que podem ainda estar no anúncio de agência (aindaNoAnuncio). */
  noAnuncio: number;
  /** O cadastro de Agências, pra dizer de qual anúncio se fala. */
  nomeDoAnuncio?: string;
};

export type AvisoDaBaixa = { chave: string; titulo: string; corpo: string };

const diaCurto = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : d);

function listar(partes: string[]): string {
  if (partes.length <= 1) return partes[0] ?? "";
  return `${partes.slice(0, -1).join(", ")} e ${partes[partes.length - 1]}`;
}

/** A notificação de uma baixa lançada: uma por envio, com o que saiu e o que conferir. */
export function avisoDaBaixaAutomatica(inboundId: string, diaDaColeta: string, linhas: readonly LinhaDoAviso[]): AvisoDaBaixa {
  const partes = linhas.map((l) => (l.complemento ? `+${l.quantidade} ${l.nome} (complemento)` : `${l.quantidade} ${l.nome}`));
  const verbo = linhas.length === 1 && linhas[0].quantidade === 1 ? "saiu" : "saíram";
  let corpo = `${listar(partes)} ${verbo} do estoque de casa (coleta ${diaCurto(diaDaColeta)}).`;
  const naoRecebidas = linhas.filter((l) => l.recebido < l.enviado);
  if (naoRecebidas.length) {
    corpo += ` O ML registrou ${listar(naoRecebidas.map((l) => `${l.recebido} de ${l.enviado} ${l.nome}`))}: confira o envio e cobre do ML o que faltar.`;
  }
  const noAnuncio = linhas.filter((l) => l.noAnuncio > 0);
  if (noAnuncio.length) {
    corpo += ` Confira no ML o anúncio de agência: ${listar(noAnuncio.map((l) => `${l.nomeDoAnuncio ?? l.nome} pode ainda ter ${l.noAnuncio} un dessas`))}.`;
  }
  return {
    // Uma chave por lançamento: rodar de novo não avisa de novo; um complemento depois avisa.
    chave: `full_baixa:${inboundId}:${linhas.map((l) => l.idLancamento.replace(/^full-\d+-/, "")).join("+")}`.slice(0, 300),
    titulo: `Baixa automática · envio #${inboundId}`,
    corpo,
  };
}

/** A notificação de uma baixa que não pôde sair sozinha — uma por envio, produto e motivo. */
export function avisoDeBaixaParada(inboundId: string, productId: string, nome: string, codigo: MotivoDaParada, motivo: string): AvisoDaBaixa {
  const saida = codigo === "em-casa"
    ? " Lance no Estoque a compra que falta: a baixa sai sozinha na próxima leitura dos envios."
    : " Dê a baixa à mão na aba Full.";
  return {
    chave: `full_baixa:${inboundId}:${productId}:parada:${codigo}`.slice(0, 300),
    titulo: `Baixa automática parada · envio #${inboundId}`,
    corpo: `${nome}: ${motivo}${saida}`,
  };
}
