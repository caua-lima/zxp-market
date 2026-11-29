/**
 * "O Full começou a dar entrada no seu estoque" — quando avisar, e com o quê.
 *
 * O motivo do aviso é prático: assim que o produto volta a ter estoque no
 * Full, alguém precisa entrar no Mercado Livre e religar as promoções de quem
 * estava no Full ou em ruptura. Por isso são dois momentos:
 *
 *  1. INÍCIO: a primeira unidade do envio deu entrada;
 *  2. LIBEROU: depois disso, produtos que ainda não tinham sido anunciados
 *     ficaram à venda (o ML libera um por um, às vezes em dias diferentes).
 *
 * A régua é UNIDADE, nunca a data de chegada: o envio chega ao centro
 * (`recebidoEm`) e pode passar dias sem uma única unidade processada
 * (#80517703: chegou em 25/11 22h37; em 29/11, 0 de 1.750).
 *
 * Duas fontes, e vale a maior de cada número: o painel do ML lido pela
 * extensão (só com o Chrome aberto) e as operações de estoque da API oficial
 * (funcionam com o computador desligado).
 *
 * Puro e autossuficiente (sem `@/`).
 */
import type { EnvioFullML } from "./envios-full-ml";

/** Uma operação de estoque do Full ligada a um envio (API oficial). */
export type OperacaoDeEntrada = {
  inboundId: string;
  inventoryId: string;
  /** Unidades que entraram prontas pra vender nesta operação. */
  disponivel: number;
  /** Unidades que entraram retidas (avaria, revisão…). */
  retido: number;
};

export type ProdutoNaEntrada = { chave: string; nome: string; declarado: number; recebido: number; disponivel: number };

export type LeituraDaEntrada = {
  inboundId: string;
  declarado: number;
  recebido: number;
  disponivel: number;
  produtos: ProdutoNaEntrada[];
};

export type EstadoDoAviso = {
  inboundId: string;
  /** Já vimos este envio sem nenhuma unidade (a entrada que vier depois é notícia). */
  vistoSemEntrada: boolean;
  /** Estoque à venda no Full ANTES da entrada, por produto — zero = estava em ruptura. */
  estoqueAntes: Record<string, number>;
  iniciadoEm: number | null;
  /** Produtos (chave) que já saíram num aviso como "à venda". */
  anunciados: string[];
  concluido: boolean;
};

export type AvisoDeEntrada = { chave: string; titulo: string; corpo: string };

export function estadoNovo(inboundId: string): EstadoDoAviso {
  return { inboundId, vistoSemEntrada: false, estoqueAntes: {}, iniciadoEm: null, anunciados: [], concluido: false };
}

export const chaveDoProduto = (p: { inventoryId?: string; itemId?: string }) => String(p.inventoryId || p.itemId || "");

const maior = (a: number, b: number) => Math.max(Number(a) || 0, Number(b) || 0);

export function juntarLeituras(envio: EnvioFullML, operacoes: readonly OperacaoDeEntrada[]): LeituraDaEntrada {
  const produtos = new Map<string, ProdutoNaEntrada & { inventoryId: string }>();
  for (const p of envio.produtos) {
    const chave = chaveDoProduto(p);
    if (!chave) continue;
    const a = produtos.get(chave)
      ?? { chave, inventoryId: p.inventoryId, nome: p.sku || p.titulo || chave, declarado: 0, recebido: 0, disponivel: 0 };
    a.declarado += p.declarado;
    a.recebido += p.recebido;
    a.disponivel += p.aVenda;
    produtos.set(chave, a);
  }
  const doEnvio = operacoes.filter((o) => o.inboundId === envio.id);
  let opsRecebido = 0;
  let opsDisponivel = 0;
  for (const o of doEnvio) { opsRecebido += o.disponivel + o.retido; opsDisponivel += o.disponivel; }
  const lista = [...produtos.values()].map(({ inventoryId, ...p }) => {
    const ops = doEnvio.filter((o) => o.inventoryId && o.inventoryId === inventoryId);
    const disp = ops.reduce((s, o) => s + o.disponivel, 0);
    const retido = ops.reduce((s, o) => s + o.retido, 0);
    return { ...p, recebido: maior(p.recebido, disp + retido), disponivel: maior(p.disponivel, disp) };
  });
  const soma = (f: (p: ProdutoNaEntrada) => number) => lista.reduce((s, p) => s + f(p), 0);
  return {
    inboundId: envio.id,
    declarado: maior(envio.declarado, soma((p) => p.declarado)),
    recebido: maior(maior(envio.recebido, opsRecebido), soma((p) => p.recebido)),
    disponivel: maior(maior(envio.aVenda, opsDisponivel), soma((p) => p.disponivel)),
    produtos: lista,
  };
}

/** Os nomes, com quem estava em ruptura na frente e marcado. Corta pra caber no celular. */
function listar(produtos: readonly ProdutoNaEntrada[], antes: Record<string, number>, max = 8): string {
  const zerado = (p: ProdutoNaEntrada) => antes[p.chave] === 0;
  const ordenados = [...produtos].sort((a, b) => Number(zerado(b)) - Number(zerado(a)));
  const texto = ordenados.slice(0, max).map((p) => (zerado(p) ? `${p.nome} (estava zerado)` : p.nome)).join(", ");
  return ordenados.length > max ? `${texto} e mais ${ordenados.length - max}` : texto;
}

export function decidirAviso(
  leitura: LeituraDaEntrada,
  estado: EstadoDoAviso,
  finalizado: boolean,
  agoraMs: number,
): { aviso: AvisoDeEntrada | null; estado: EstadoDoAviso } {
  const id = leitura.inboundId;
  const entrou = leitura.recebido > 0 || leitura.disponivel > 0;
  const aVenda = leitura.produtos.filter((p) => p.disponivel > 0);

  if (!entrou) return { aviso: null, estado: { ...estado, vistoSemEntrada: true, concluido: finalizado } };

  if (!estado.iniciadoEm) {
    const iniciado: EstadoDoAviso = { ...estado, iniciadoEm: agoraMs, anunciados: aVenda.map((p) => p.chave), concluido: finalizado };
    // Envio que já terminou antes de a gente olhar não é notícia.
    if (finalizado && !estado.vistoSemEntrada) return { aviso: null, estado: iniciado };
    const quanto = leitura.recebido > 0
      ? `${leitura.recebido} de ${leitura.declarado} un já deram entrada.`
      : `${leitura.disponivel} un já estão à venda.`;
    const proximo = aVenda.length
      ? ` À venda: ${listar(aVenda, estado.estoqueAntes)}. Entre no Mercado Livre e ative as promoções.`
      : " Nada à venda ainda: chega outro aviso quando liberar.";
    return {
      aviso: { chave: `full_entrada:${id}:inicio`, titulo: `Full começou a processar o envio #${id}`, corpo: quanto + proximo },
      estado: iniciado,
    };
  }

  const novos = aVenda.filter((p) => !estado.anunciados.includes(p.chave));
  const depois: EstadoDoAviso = { ...estado, anunciados: [...estado.anunciados, ...novos.map((p) => p.chave)], concluido: finalizado };
  if (!novos.length) return { aviso: null, estado: depois };
  return {
    aviso: {
      chave: `full_entrada:${id}:liberou:${novos.map((p) => p.chave).sort().join("+")}`.slice(0, 300),
      titulo: `Mais produtos à venda no Full · #${id}`,
      corpo: `Liberados: ${listar(novos, estado.estoqueAntes)}. Ative as promoções no Mercado Livre.`,
    },
    estado: depois,
  };
}

const DIAS_ESPERANDO = 30;

/**
 * Quais envios ainda podem render aviso. Passou do prazo de editar ou o ML já
 * mexeu nele; finalizado só se a gente já o acompanhava.
 */
export function enviosAAcompanhar<T extends EnvioFullML>(
  envios: readonly T[],
  estados: ReadonlyMap<string, EstadoDoAviso>,
  situacao: (e: T, agoraMs: number) => string,
  agoraMs: number,
): T[] {
  return envios.filter((e) => {
    const estado = estados.get(e.id);
    if (estado?.concluido) return false;
    const quando = Date.parse(e.coletaEm ?? e.recebidoEm ?? "");
    if (Number.isFinite(quando) && agoraMs - quando > DIAS_ESPERANDO * 86400000) return false;
    const s = situacao(e, agoraMs);
    return s === "travado" || s === "recebendo" || (s === "finalizado" && !!estado);
  });
}
