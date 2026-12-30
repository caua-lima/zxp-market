/**
 * Quanto a IA custa, em dólar.
 *
 * O ChatGPT Plus e a API são contas separadas: o Plus não dá crédito nenhum pra
 * API, que cobra por uso. Por isso o Dash soma o que gastou no mês e para
 * sozinho no limite que o dono escolheu — é uma trava nossa, além da que existe
 * no painel da OpenAI.
 *
 * Preços da tabela da OpenAI em 25/12/2026, por milhão de tokens. Se mudarem,
 * mudam aqui: o contador é uma estimativa boa, a fatura é a deles.
 */

export const MODELO_TEXTO = "gpt-6.2-sol";
export const MODELO_IMAGEM = "gpt-image-2.6-sunburst";

const PRECO_TEXTO = { entrada: 2, saida: 10 } as const;
const PRECO_IMAGEM = { texto: 5, imagem: 8, saida: 30 } as const;
/** Cada busca na internet, fora os tokens do que ela trouxe. */
const PRECO_BUSCA = 0.01;
const MILHAO = 1_000_000;

/** `conversar` é o robô do dono (lib/robo/conversar.ts); as outras são do Criar anúncio. */
export type Tarefa = "ler_fotos" | "avaliar_fotos" | "escrever" | "imagem" | "conferir_imagem" | "pesquisar" | "conversar";

/** Usada antes de chamar (cabe no limite?) e quando a resposta não diz o uso. */
export const ESTIMATIVA_USD: Record<Tarefa, number> = { ler_fotos: 0.05, avaliar_fotos: 0.04, escrever: 0.07, imagem: 0.06, conferir_imagem: 0.012, pesquisar: 0.15, conversar: 0.03 };

export const LIMITE_PADRAO_USD = 10;
export const LIMITE_MAXIMO_USD = 500;

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function custoDoTexto(usage: unknown, tarefa: Tarefa): number {
  const u = obj(usage), entrada = n(u.input_tokens), saida = n(u.output_tokens);
  return entrada || saida ? (entrada * PRECO_TEXTO.entrada + saida * PRECO_TEXTO.saida) / MILHAO : ESTIMATIVA_USD[tarefa];
}

/** A pesquisa na internet cobra os tokens e mais um tanto por busca feita. */
export const custoDaPesquisa = (usage: unknown, buscas: number): number => custoDoTexto(usage, "pesquisar") + n(buscas) * PRECO_BUSCA;

export function custoDaImagem(usage: unknown): number {
  const u = obj(usage), d = obj(u.input_tokens_details), saida = n(u.output_tokens);
  if (!saida) return ESTIMATIVA_USD.imagem;
  const imagem = n(d.image_tokens);
  // Sem o detalhe, conta tudo no preço maior: errar pra cima não estoura limite.
  const texto = "text_tokens" in d ? n(d.text_tokens) : Math.max(0, n(u.input_tokens) - imagem);
  const semDetalhe = !("image_tokens" in d);
  return ((semDetalhe ? 0 : texto) * PRECO_IMAGEM.texto + (semDetalhe ? n(u.input_tokens) : imagem) * PRECO_IMAGEM.imagem + saida * PRECO_IMAGEM.saida) / MILHAO;
}

/** O mês do contador, no fuso da loja: "2026-12". */
export function mesDoUso(agora: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date(agora)).slice(0, 7);
}

export function lerLimite(v: unknown): number {
  const x = Math.round(Number(v) * 100) / 100;
  return Number.isFinite(x) && x >= 0 ? Math.min(LIMITE_MAXIMO_USD, x) : LIMITE_PADRAO_USD;
}

export const cabeNoLimite = (e: { gasto: number; limite: number; tarefa: Tarefa }): boolean => e.gasto + ESTIMATIVA_USD[e.tarefa] <= e.limite;

export const emDolar = (usd: number): string => `US$ ${usd.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ── erro da OpenAI em português ─────────────────────────────────────────

export type ErroDaIA = {
  codigo: "chave" | "credito" | "limite" | "verificacao" | "ocupada" | "bloqueada" | "pedido" | "indisponivel";
  texto: string;
  /** Tentar de novo do mesmo jeito pode dar certo. */
  repetir: boolean;
};

const ERROS: Record<ErroDaIA["codigo"], Omit<ErroDaIA, "codigo">> = {
  chave: { texto: "A OpenAI recusou a chave. Crie outra em platform.openai.com e cole de novo.", repetir: false },
  credito: { texto: "Acabou o crédito da API da OpenAI (ele é separado do ChatGPT Plus). Coloque crédito em platform.openai.com ou use o botão de copiar o pedido pro ChatGPT.", repetir: false },
  limite: { texto: "A conta da OpenAI chegou no limite de gasto definido lá. Aumente o limite em platform.openai.com ou use o botão de copiar o pedido.", repetir: false },
  verificacao: { texto: "A OpenAI pede pra verificar a organização antes de gerar imagem. É em platform.openai.com, em Settings › Organization › Verify. Até lá, use o botão de copiar o pedido.", repetir: false },
  ocupada: { texto: "A OpenAI está ocupada agora. Espere um minuto e tente de novo.", repetir: true },
  bloqueada: { texto: "O filtro da OpenAI recusou este pedido. Mude a cena ou a foto e tente de novo.", repetir: false },
  pedido: { texto: "A OpenAI não aceitou o pedido.", repetir: false },
  indisponivel: { texto: "A OpenAI não respondeu. Tente de novo em instantes.", repetir: true },
};

export function traduzirErroDaIA(status: number, corpo: unknown): ErroDaIA {
  const e = obj(obj(corpo).error), codigo = String(e.code ?? ""), tipo = String(e.type ?? ""), mensagem = String(e.message ?? "");
  const como = (c: ErroDaIA["codigo"], extra = ""): ErroDaIA => ({ codigo: c, ...ERROS[c], ...(extra ? { texto: `${ERROS[c].texto} ${extra}` } : {}) });
  if (codigo === "credit_balance_exhausted" || codigo === "insufficient_quota") return como("credito");
  if (/spend_limit_exceeded|usage_limit_exceeded|billing_hard_limit/.test(codigo)) return como("limite");
  if (/must be verified|verify your organization|organization verification/i.test(mensagem)) return como("verificacao");
  if (codigo === "moderation_blocked" || codigo === "content_policy_violation") return como("bloqueada");
  if (status === 401) return como("chave");
  if (tipo === "insufficient_quota") return como("credito");
  if (status === 429 || status === 503) return como("ocupada");
  if (status >= 500 || status === 0) return como("indisponivel");
  if (status === 403) return como("chave", "Se a chave for restrita, libere Responses, Images e Models pra ela.");
  if (codigo === "model_not_found") return como("pedido", "A chave não tem acesso ao modelo de IA que o Dash usa.");
  return como("pedido", mensagem ? `Ela disse: "${mensagem.replace(/sk-[\w*-]+/g, "[chave]").slice(0, 200)}"` : "");
}
