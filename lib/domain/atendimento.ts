/**
 * Atendimento: perguntas de comprador e mensagens pós-venda — a parte PURA.
 *
 * ─── DE ONDE VEM CADA REGRA ─────────────────────────────────────────────
 *
 * Documentação oficial do Mercado Livre, conferida em 08/12/2026:
 *   · "Perguntas e Respostas" / "Gerenciamento de perguntas e respostas":
 *     GET /questions/{id}?api_version=4, GET /questions/search?seller_id=&status=
 *     UNANSWERED&api_version=4, POST /answers { question_id, text } — até 2.000
 *     caracteres.
 *   · "Gestão de mensagens pós-venda" (atualizada em 30/11/2026):
 *     GET /messages/packs/{pack}/sellers/{seller}?tag=post_sale — MARCA COMO LIDA
 *     a menos que vá `mark_as_read=false`; POST na mesma rota (ou em
 *     .../conversations/{type} quando `conversation_status.path` traz esse
 *     trecho) com { from, to, text } — até 350 caracteres
 *     (`seller_max_message_length`), uma mensagem por vez. No Brasil, desde
 *     02/02/2026 a conversa passa por um AGENTE do ML: a mensagem do comprador
 *     chega com `from` = id do agente e a resposta vai com `to` = id do agente.
 *     O vendedor nunca inicia conversa.
 *   · "Mensagens pendentes": GET /messages/unread?role=seller&tag=post_sale.
 *   · "Notificações": tópico `questions` (resource "/questions/{id}") e tópico
 *     `messages` (resource = id da mensagem, actions ["created"] ou ["read"]).
 *
 * Tudo aqui é puro (sem rede, sem Firestore): é o que os testes exercitam com
 * respostas do ML montadas à mão. Nenhum teste fala com o ML de verdade —
 * responder um comprador real "pra testar" não tem volta.
 */

/** Id do agente de mensageria do ML no Brasil (tabela "IDs dos Agentes por país"). */
export const AGENTE_MENSAGERIA_MLB = "3037675074";

/** Máximo do texto de uma resposta a pergunta (POST /answers). */
export const LIMITE_RESPOSTA_PERGUNTA = 2000;

/** Máximo da mensagem do vendedor quando a conversa não diz (`seller_max_message_length`). */
export const LIMITE_MENSAGEM_PADRAO = 350;

// ── assinatura ──────────────────────────────────────────────────────────

/**
 * O fecho de TODA resposta do Atendimento (pergunta e pós-venda), pedido do
 * dono em 11/12/2026. Escolhido por quatro razões:
 *  - "Qualquer dúvida, conte com a gente!" convida a voltar sem prometer
 *    prazo nem desconto, e serve para venda, dúvida e reclamação;
 *  - nome e cargo de gente de verdade passam confiança, e o "CEO" diz ao
 *    comprador que quem responde é o dono da loja;
 *  - a marca (VAZXPRESS) é o apelido que o comprador vê no ML, e liga a
 *    resposta à loja;
 *  - é curto (~70 caracteres), porque o pós-venda tem teto de 350, e não leva
 *    telefone, e-mail nem link, que o ML proíbe e modera.
 */
export const FECHO_DA_RESPOSTA = "Qualquer dúvida, conte com a gente!";
export const ASSINATURA_DA_RESPOSTA = "Att., Cauã Lima | CEO VAZXPRESS";
const BLOCO_DA_ASSINATURA = `${FECHO_DA_RESPOSTA}\n${ASSINATURA_DA_RESPOSTA}`;

/**
 * A resposta com o fecho e a assinatura no fim, separados por uma linha em
 * branco. Nunca assina duas vezes: se a pessoa já assinou à mão (a última
 * linha começa com "Att" ou já tem "Cauã Lima"), o texto vai como está. Texto
 * vazio continua vazio, para a validação recusar.
 */
export function assinarResposta(bruto: string): string {
  const texto = String(bruto ?? "").replace(/\r\n?/g, "\n").trim();
  if (!texto) return "";
  const ultima = texto.split("\n").pop()!.trim();
  const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/^att\b/i.test(normal(ultima)) || normal(texto.slice(-80)).includes("caua lima")) return texto;
  return `${texto}\n\n${BLOCO_DA_ASSINATURA}`;
}

// ── utilitários ─────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** O texto numa linha só e cortado — pro push e pra lista, nunca pro que se envia. */
export function trecho(texto: string, max = 120): string {
  const limpo = String(texto ?? "").replace(/\s+/g, " ").trim();
  return limpo.length > max ? `${limpo.slice(0, Math.max(1, max - 1)).trimEnd()}…` : limpo;
}

function instante(v: unknown): number | null {
  const s = str(v);
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

// ── perguntas ───────────────────────────────────────────────────────────

export type Pergunta = {
  id: string;
  texto: string;
  itemId: string;
  vendedorId: string;
  compradorId: string;
  /** UNANSWERED, ANSWERED, BANNED, CLOSED_UNANSWERED, DELETED, DISABLED, UNDER_REVIEW. */
  status: string;
  criadaEm: number | null;
  resposta: { texto: string; status: string; criadaEm: number | null } | null;
};

/** Lê uma pergunta como o ML devolve (api_version=4). `null` = não é uma pergunta. */
export function lerPergunta(cru: unknown): Pergunta | null {
  const q = obj(cru);
  const id = str(q?.id);
  if (!q || !/^\d{1,20}$/.test(id)) return null;
  const resp = obj(q.answer);
  return {
    id,
    texto: typeof q.text === "string" ? q.text : "",
    itemId: str(q.item_id),
    vendedorId: str(q.seller_id),
    compradorId: str(obj(q.from)?.id),
    status: str(q.status).toUpperCase(),
    criadaEm: instante(q.date_created),
    resposta: resp ? { texto: typeof resp.text === "string" ? resp.text : "", status: str(resp.status), criadaEm: instante(resp.date_created) } : null,
  };
}

/** A pergunta ainda espera resposta? Só UNANSWERED: banida, apagada ou fechada não tem o que responder. */
export function perguntaAberta(p: Pick<Pergunta, "status">): boolean {
  return p.status === "UNANSWERED";
}

/** Identidade do aviso: uma pergunta, um aviso — o retry do ML e a varredura não repetem. */
export function dedupeDaPergunta(questionId: string): string {
  return `question_new:${questionId}`;
}

export function conteudoDoAvisoDePergunta(produto: string, texto: string): { title: string; body: string } {
  const nome = trecho(produto, 60);
  const pergunta = trecho(texto, 140) || "(sem texto)";
  return { title: "Nova pergunta de comprador", body: nome ? `${nome}: “${pergunta}”` : `“${pergunta}”` };
}

// ── mensagens pós-venda ─────────────────────────────────────────────────

export type Mensagem = {
  id: string;
  de: string;
  para: string;
  texto: string;
  criadaEm: number | null;
  lidaEm: number | null;
  /** available, pending_review, moderated, rejected… */
  status: string;
  /** O pack da conversa, ou o pedido quando a venda não tem pack (a doc manda usar o pedido no lugar). */
  packId: string | null;
};

function packDosRecursos(recursos: unknown): string | null {
  if (!Array.isArray(recursos)) return null;
  const achar = (nome: string) => recursos.map(obj).find((r) => r && str(r.name) === nome);
  const pack = achar("packs") ?? achar("orders");
  const id = str(pack?.id);
  return /^\d{1,24}$/.test(id) ? id : null;
}

/** Uma mensagem no formato da conversa (`messages[]`) ou no formato antigo por id (`message_id`, `text.plain`). */
function lerUmaMensagem(m: Record<string, unknown>): Mensagem | null {
  const id = str(m.id) || str(m.message_id);
  if (!/^[0-9A-Za-z]{8,64}$/.test(id)) return null;
  const datas = obj(m.message_date);
  const textoBruto = m.text;
  const texto = typeof textoBruto === "string" ? textoBruto : str(obj(textoBruto)?.plain);
  const recursoAntigo = str(m.resource);
  const packAntigo = (recursoAntigo === "packs" || recursoAntigo === "orders") && /^\d{1,24}$/.test(str(m.resource_id)) ? str(m.resource_id) : null;
  return {
    id,
    de: str(obj(m.from)?.user_id),
    para: str(obj(m.to)?.user_id),
    texto,
    criadaEm: instante(datas?.created ?? m.date_created ?? m.date),
    lidaEm: instante(datas?.read ?? m.date_read),
    status: str(m.status).toLowerCase(),
    packId: packDosRecursos(m.message_resources) ?? packAntigo,
  };
}

/** GET /messages/{id}?tag=post_sale — o ML devolve um dos dois formatos (com ou sem o cabeçalho de conversa). */
export function lerMensagem(cru: unknown): Mensagem | null {
  const o = obj(cru);
  if (!o) return null;
  if (Array.isArray(o.messages)) {
    const primeira = o.messages.map(obj).find(Boolean);
    return primeira ? lerUmaMensagem(primeira) : null;
  }
  return lerUmaMensagem(o);
}

export type Conversa = {
  mensagens: Mensagem[];
  /** active, blocked… */
  status: string;
  substatus: string | null;
  /** `conversation_status.path` — decide a rota de envio. */
  caminho: string | null;
  /** Até quantos caracteres a loja pode mandar. */
  limite: number;
  total: number;
};

/** GET /messages/packs/{pack}/sellers/{seller}?tag=post_sale. Mensagens em ordem cronológica. */
export function lerConversa(cru: unknown): Conversa {
  const o = obj(cru) ?? {};
  const status = obj(o.conversation_status);
  const mensagens = (Array.isArray(o.messages) ? o.messages : [])
    .map(obj).filter((m): m is Record<string, unknown> => m !== null)
    .map(lerUmaMensagem).filter((m): m is Mensagem => m !== null)
    .sort((a, b) => (a.criadaEm ?? 0) - (b.criadaEm ?? 0));
  const limite = Number(o.seller_max_message_length);
  return {
    mensagens,
    status: str(status?.status).toLowerCase() || "desconhecido",
    substatus: str(status?.substatus) || null,
    caminho: str(status?.path) || null,
    limite: Number.isFinite(limite) && limite > 0 ? Math.min(limite, 5000) : LIMITE_MENSAGEM_PADRAO,
    total: Number(obj(o.paging)?.total) || mensagens.length,
  };
}

export function ehDaLoja(m: Pick<Mensagem, "de">, sellerId: string): boolean {
  return m.de !== "" && m.de === String(sellerId).trim();
}

/**
 * "Mensagens não respondidas" — o filtro da tela de pós-venda do ML: a ÚLTIMA
 * mensagem da conversa é do comprador (ou do agente que fala por ele).
 * "Não lida" é outra coisa: a loja pode ter lido no app do ML e não respondido.
 */
export function aguardandoResposta(mensagens: Mensagem[], sellerId: string): boolean {
  const ultima = mensagens[mensagens.length - 1];
  return Boolean(ultima) && !ehDaLoja(ultima, sellerId);
}

/** Em qual das duas abas a tela abre, para nenhuma mensagem ficar atrás de um "0 perguntas". */
export function abaQueEspera(perguntas: number | null, conversas: number | null): "perguntas" | "mensagens" {
  return !perguntas && conversas ? "mensagens" : "perguntas";
}

/** "Nenhuma pergunta e 1 mensagem esperando resposta". `null` = ainda não leu, e aí não afirma nada. */
export function resumoDaEspera(perguntas: number | null, conversas: number | null): string {
  if (perguntas == null || conversas == null) return "Perguntas e mensagens de compradores";
  if (!perguntas && !conversas) return "Ninguém esperando resposta";
  const contar = (n: number, nome: string) => (n ? `${n} ${nome}${n > 1 ? "s" : ""}` : `nenhuma ${nome}`);
  const t = `${contar(perguntas, "pergunta")} e ${contar(conversas, "mensagem").replace("mensagems", "mensagens")} esperando resposta`;
  return `${t[0].toUpperCase()}${t.slice(1)}`;
}

/** Quantas mensagens do comprador chegaram depois da última resposta da loja. */
export function naoRespondidas(mensagens: Mensagem[], sellerId: string): number {
  let n = 0;
  for (let i = mensagens.length - 1; i >= 0; i--) {
    if (ehDaLoja(mensagens[i], sellerId)) break;
    n++;
  }
  return n;
}

/**
 * Pra onde vai a resposta: `to.user_id`.
 *
 * Na conversa intermediada (MLB desde 02/02/2026) o comprador aparece como o
 * agente, e a resposta vai pro agente. Na conversa antiga, vai pro comprador.
 * Em vez de adivinhar qual é o caso, usa quem FALOU com a loja por último — e,
 * se o caminho já diz que é conversa intermediada, o agente do Brasil.
 * `null` = ninguém falou com a loja: o vendedor não pode iniciar conversa.
 */
export function destinatarioDaResposta(conversa: Pick<Conversa, "mensagens" | "caminho">, sellerId: string): string | null {
  const doOutroLado = [...conversa.mensagens].reverse().find((m) => !ehDaLoja(m, sellerId) && m.de !== "");
  if (!doOutroLado) return null;
  if (conversa.caminho && /\/conversations\/[A-Za-z0-9_-]+/.test(conversa.caminho)) return AGENTE_MENSAGERIA_MLB;
  return doOutroLado.de;
}

/** A rota do POST, escolhida pelo `conversation_status.path` (doc: "Escolha a rota de envio"). */
export function rotaDeEnvio(packId: string, sellerId: string, caminho: string | null): string {
  const tipo = caminho?.match(/\/conversations\/([A-Za-z0-9_-]{1,64})\/?$/)?.[1];
  const base = `/messages/packs/${encodeURIComponent(packId)}/sellers/${encodeURIComponent(sellerId)}`;
  return tipo ? `${base}/conversations/${tipo}?tag=post_sale` : `${base}?tag=post_sale`;
}

/** A conversa aceita resposta? Bloqueada (prazo, mediação, pedido cancelado) não aceita. */
export function conversaAceitaResposta(c: Pick<Conversa, "status">): boolean {
  return c.status !== "blocked";
}

export function dedupeDaMensagem(messageId: string): string {
  return `message_new:${messageId}`;
}

export function conteudoDoAvisoDeMensagem(produto: string, texto: string): { title: string; body: string } {
  const nome = trecho(produto, 60);
  const msg = trecho(texto, 140) || "(mensagem sem texto — talvez um anexo)";
  return { title: "Nova mensagem pós-venda", body: nome ? `${nome}: “${msg}”` : `“${msg}”` };
}

// ── o texto da resposta ─────────────────────────────────────────────────

export type TextoValidado =
  | { ok: true; texto: string }
  | { ok: false; motivo: "vazio" | "longo" | "marcacao"; mensagem: string };

/**
 * Confere o texto ANTES de mandar ao ML, com a mensagem que a pessoa entende.
 *
 * A doc de mensagens recusa (HTTP 403) quebra de linha CRLF, caracteres de
 * controle U+007F–U+009F e "etiquetas incompletas" (`A<B`, `a</>b`): CRLF vira
 * LF e os de controle saem — nenhum dos dois é visível; `<` grudado em letra ou
 * barra é recusado aqui, porque trocar o que a pessoa escreveu em silêncio
 * mudaria o sentido. O tamanho conta o texto já normalizado.
 */
export function validarTextoDaResposta(bruto: unknown, limite: number, opcoes: { mensagem?: boolean } = {}): TextoValidado {
  const texto = String(typeof bruto === "string" ? bruto : "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .trim();
  if (!texto) return { ok: false, motivo: "vazio", mensagem: "Escreva a resposta antes de enviar." };
  if (texto.length > limite) {
    return { ok: false, motivo: "longo", mensagem: `O Mercado Livre aceita até ${limite} caracteres aqui — tem ${texto.length}.` };
  }
  if (opcoes.mensagem && /<[A-Za-z/!?]/.test(texto)) {
    return { ok: false, motivo: "marcacao", mensagem: "O Mercado Livre recusa “<” colado em letra ou barra (parece código). Separe com espaço ou tire o símbolo." };
  }
  return { ok: true, texto };
}

// ── envio sem duplicar ──────────────────────────────────────────────────

/** Uma trava por envio, gravada ANTES do POST ao ML. */
export type TravaDeEnvio = { estado: "enviando" | "enviada" | "falhou"; em: number; por?: string };

/**
 * Quanto uma trava "enviando" vale. O POST ao ML tem uma tentativa só, com
 * timeout bem menor que isso: passou daqui, o processo que travou morreu.
 */
export const TRAVA_ENVIO_MS = 90_000;

export type DecisaoDaTrava = "tomar" | "ja_enviada" | "em_andamento" | "incerto";

/**
 * Pode mandar agora? Responder é escrita que não se desfaz, e o mesmo toque
 * pode chegar duas vezes (duplo toque, rede que reenvia, duas pessoas na mesma
 * pergunta). A trava é por PERGUNTA, ou por (conversa, id do rascunho) na
 * mensagem.
 *
 * Trava "enviando" vencida é ambígua: o ML pode ter aceitado e o processo
 * morrido antes de gravar. Na pergunta isso se resolve relendo a pergunta (o ML
 * recusa a segunda resposta e o status diz se a primeira entrou) — então toma.
 * Na mensagem não há essa garantia: devolve "incerto" e a tela pede pra conferir
 * a conversa antes de mandar de novo.
 */
export function decidirTrava(atual: TravaDeEnvio | null | undefined, agora: number, tipo: "pergunta" | "mensagem"): DecisaoDaTrava {
  if (!atual) return "tomar";
  if (atual.estado === "enviada") return "ja_enviada";
  if (atual.estado === "falhou") return "tomar";
  if (agora - Number(atual.em || 0) < TRAVA_ENVIO_MS) return "em_andamento";
  return tipo === "pergunta" ? "tomar" : "incerto";
}

/** O id que a tela gera pra cada rascunho de mensagem — o mesmo toque repetido leva o mesmo id. */
export function idDeEnvioValido(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(v);
}

export function chaveDaTrava(tipo: "pergunta", questionId: string): string;
export function chaveDaTrava(tipo: "mensagem", packId: string, idEnvio: string): string;
export function chaveDaTrava(tipo: "pergunta" | "mensagem", id: string, idEnvio?: string): string {
  return tipo === "pergunta" ? `pergunta_${id}` : `mensagem_${id}_${idEnvio}`;
}

// ── erros do ML, na língua de quem usa ──────────────────────────────────

export type ErroDoAtendimento = {
  codigo:
    | "sem_permissao_ml" | "conversa_bloqueada" | "mediacao" | "full_nao_entregue" | "texto_longo"
    | "caractere_nao_suportado" | "pergunta_indisponivel" | "token" | "limite_ml" | "ml_indisponivel"
    | "recusado_pelo_ml" | "nao_encontrado";
  mensagem: string;
  /** Status HTTP que a NOSSA rota devolve. */
  http: number;
};

/**
 * Traduz a recusa do ML. O corpo é lido como texto e comparado por trecho — o
 * ML mistura `message`, `error` e `code` conforme o recurso, e o texto exato
 * da doc é o que se tem.
 */
export function explicarErroDoML(status: number, corpoBruto: unknown): ErroDoAtendimento {
  const corpo = typeof corpoBruto === "string" ? corpoBruto : JSON.stringify(corpoBruto ?? "");
  const tem = (t: string) => corpo.toLowerCase().includes(t.toLowerCase());

  if (status === 401) return { codigo: "token", http: 502, mensagem: "A conexão com o Mercado Livre venceu. Reconecte a conta ML no app e tente de novo." };
  if (tem("PA_UNAUTHORIZED_RESULT_FROM_POLICIES")) {
    return {
      codigo: "sem_permissao_ml", http: 502,
      mensagem: "O aplicativo do ZXP no Mercado Livre não tem a permissão “Comunicação pré e pós-venda”. Ative no DevCenter (leitura e escrita) e reconecte a conta.",
    };
  }
  if (tem("blocked_conversation")) return { codigo: "conversa_bloqueada", http: 409, mensagem: "O Mercado Livre bloqueou esta conversa (prazo vencido, pedido cancelado ou reclamação). Não dá pra responder por aqui." };
  if (tem("mediation")) return { codigo: "mediacao", http: 409, mensagem: "Há uma mediação em andamento neste pedido: o Mercado Livre não aceita mensagem agora." };
  if (tem("Fulfillment") || tem("Full and has not been")) return { codigo: "full_nao_entregue", http: 409, mensagem: "Pedido do Full ainda não entregue: o Mercado Livre só libera mensagem da loja depois da entrega." };
  if (tem("too long") || tem("max characters")) return { codigo: "texto_longo", http: 400, mensagem: "O Mercado Livre achou o texto longo demais." };
  if (tem("not supported") || (status === 403 && tem("forbidden") && !tem("access"))) {
    return { codigo: "caractere_nao_suportado", http: 400, mensagem: "O Mercado Livre recusou algum caractere do texto (alguns emojis e símbolos não passam). Tente sem eles." };
  }
  if (tem("invalid_question") || tem("already answered") || tem("question_answered") || tem("deleted")) {
    return { codigo: "pergunta_indisponivel", http: 409, mensagem: "Esta pergunta não aceita mais resposta (já respondida, apagada ou fechada). Atualize a lista." };
  }
  if (status === 404) return { codigo: "nao_encontrado", http: 404, mensagem: "O Mercado Livre não achou este item. Atualize a lista." };
  if (status === 429) return { codigo: "limite_ml", http: 503, mensagem: "O Mercado Livre pediu pra esperar (limite de chamadas). Tente em um minuto." };
  if (status >= 500) return { codigo: "ml_indisponivel", http: 503, mensagem: "O Mercado Livre não respondeu agora. Tente de novo em instantes." };
  return { codigo: "recusado_pelo_ml", http: 502, mensagem: `O Mercado Livre recusou (HTTP ${status}).` };
}

// ── quem atende ─────────────────────────────────────────────────────────

/**
 * Quem recebe o aviso de pergunta e de mensagem: quem pode atender, e só.
 * Lista ordenada e sem repetição (o evento direcionado grava um item no feed
 * de cada pessoa).
 */
export function audienciaDoAtendimento(
  time: Iterable<[string, { pode: boolean }]>,
): string[] {
  const emails = new Set<string>();
  for (const [email, { pode }] of time) {
    const e = String(email ?? "").trim().toLowerCase();
    if (pode && e) emails.add(e);
  }
  return [...emails].sort();
}

// ── o comprador, pra chamar pelo nome ───────────────────────────────────

/**
 * Nome e apelido do comprador, só pra tela (nunca gravados no banco).
 * `nome` é o primeiro nome quando o ML entrega (no pedido, ao vendedor);
 * na pergunta o ML costuma dar só o apelido (`nickname`).
 */
export type Comprador = { nome: string | null; apelido: string | null };

/** "JOÃO CARLOS" / "joão" → "João". O ML devolve o nome como a pessoa digitou. */
export function primeiroNome(bruto: unknown): string | null {
  const primeiro = String(typeof bruto === "string" ? bruto : "").trim().split(/\s+/)[0] ?? "";
  if (!/^[\p{L}][\p{L}'-]{0,39}$/u.test(primeiro)) return null;
  return primeiro.charAt(0).toLocaleUpperCase("pt-BR") + primeiro.slice(1).toLocaleLowerCase("pt-BR");
}

/** De `buyer` do pedido ou de GET /users/{id}: `{ first_name, nickname }`. */
export function lerComprador(cru: unknown): Comprador | null {
  const o = obj(cru);
  if (!o) return null;
  const nome = primeiroNome(o.first_name);
  const apelido = str(o.nickname) || null;
  return nome || apelido ? { nome, apelido } : null;
}

/** "Olá, João!" — ou `null` quando não há nome (apelido não serve pra saudação). */
export function saudacao(c: Comprador | null | undefined): string | null {
  return c?.nome ? `Olá, ${c.nome}!` : null;
}
