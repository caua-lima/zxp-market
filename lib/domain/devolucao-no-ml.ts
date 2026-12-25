/**
 * DEVOLUÇÃO NO ML — quando a devolução a caminho volta SOZINHA pro estoque.
 *
 * Pedido do dono (24/12/2026): a devolução chega, ele tem um prazo pra
 * conferir no ML ("tudo certo" ou "chegou com problema"); se não fizer nada,
 * o ML encerra como recebida. Quando o ML encerrar como recebida, o anúncio de
 * agência tem de voltar a ter a unidade — o mesmo "Chegou" do Estoque, sem
 * clique. Decisões dele, no mesmo dia:
 *  · encerrou como recebida → "Chegou" automático + aviso no celular;
 *  · ele marcou no ML que chegou com problema → sai da lista sem voltar pro
 *    anúncio, marca avariada (o custo do produto entra no DRE) + aviso;
 *  · venda não entregue (volta pelo correio, sem prazo de conferir): "Chegou"
 *    quando o ML disser que o pacote voltou; extraviado ou danificado no
 *    caminho não sobe e avisa.
 *
 * ─── O QUE O ML INFORMA (levantado em 24/12/2026) ──────────────────────
 *
 * Devolução com reclamação (o comprador manda o produto de volta):
 *  · `/post-purchase/v1/claims/{id}` — `status` "opened"/"closed". Enquanto a
 *    conferência está aberta, o vendedor (`players[]`, `role: "respondent"`)
 *    tem em `available_actions[]` a ação `return_review_ok`/`return_review_fail`
 *    (ou as `return_review_unified_*`), com `due_date`. Fechada, a lista some.
 *  · `/post-purchase/v2/claims/{id}/returns` — `status`, `shipments[]`
 *    (`status` handling → ready_to_ship → shipped → delivered; `type`;
 *    `destination.name` seller_address ou warehouse) e `orders[]`
 *    (`item_id`, `return_quantity`). `related_entities` cita "reviews".
 *  · `/post-purchase/v1/returns/{id}/reviews` — `reviews[].resource_reviews[]`
 *    com `seller_status` ("failed" = o vendedor apontou problema),
 *    `product_condition` ("saleable" volta à venda; "unsaleable" não) e
 *    `missing_quantity`.
 *  · `/post-purchase/v1/claims/{id}/actions-history` — `action_name` e
 *    `player_role` de cada ação (o "tudo certo" e o "com problema" ficam aí).
 * Venda não entregue: nos casos de dez/2026 NÃO há reclamação (`claimId`
 * vazio). O que diz que o pacote voltou é o envio do pedido, `/shipments/{id}`:
 * `status_history.date_returned` ou o subestado `returned` de `not_delivered`
 * — no primeiro dia no ar, os dois pacotes assim já tinham voltado (o dono
 * confirmou), e a data vinha vazia.
 * Reclamação que o ML encerrou SEM devolução (ex.: "não recebi", resolvida
 * com reembolso) e o envio do pedido entregue ao comprador: o produto ficou
 * com ele (confirmado pelo dono em 24/12/2026) — não vai voltar.
 *
 * ─── A REGRA ───────────────────────────────────────────────────────────
 *
 * Só volta pro anúncio com os DOIS sinais: chegou em você (envio de volta
 * "delivered" pro seu endereço, ou a data de devolução do envio não entregue)
 * E o ML encerrou sem problema (reclamação fechada, nenhuma conferência
 * pendente, nenhum "com problema" em lugar nenhum). Problema em qualquer
 * fonte vence. Leitura que falhou = espera a próxima rodada: nunca decide no
 * escuro. Valor que o ML mandar e esta regra não conhece também espera — e
 * fica anotado na devolução (`resumoDoEstado`) pra se ver o que veio.
 *
 * Puro e autossuficiente (sem `@/`).
 */

type Json = Record<string, unknown>;
const txt = (v: unknown) => String(v ?? "").trim();
const minusculo = (v: unknown) => txt(v).toLowerCase();
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const normMlb = (s: unknown) => {
  const up = txt(s).toUpperCase();
  return up ? (up.startsWith("MLB") ? up : `MLB${up}`) : "";
};

/** As ações de conferência da devolução que o ML dá ao vendedor. */
export const ACOES_DE_CONFERENCIA: ReadonlySet<string> = new Set([
  "return_review_ok", "return_review_fail", "return_review_unified_ok", "return_review_unified_fail",
]);
const CONFERIU_OK = new Set(["return_review_ok", "return_review_unified_ok"]);
const CONFERIU_PROBLEMA = new Set(["return_review_fail", "return_review_unified_fail"]);
/** Estado do produto que não volta à venda. */
const SEM_CONDICAO = new Set(["unsaleable", "discard", "missing"]);
/** Envio de volta ainda no caminho. */
const NO_CAMINHO = new Set(["pending", "handling", "ready_to_ship", "shipped"]);
/** O pacote não vai chegar inteiro: não sobe, avisa. */
const PERDIDO: Record<string, string> = {
  lost: "extraviado no caminho",
  stolen: "roubado no caminho",
  damaged: "danificado no caminho",
  destroyed: "destruído no caminho",
  confiscated: "retido no caminho",
};
/** Devolução que acabou sem envio: o comprador ficou com o produto. */
const SEM_VOLTA = new Set(["cancelled", "expired"]);

export type EnvioDeVolta = { tipo: string; status: string; substatus: string; destino: string };
export type Revisao = { status: string; condicao: string; vendedor: string; faltando: number };

/** Cada leitura sabe se deu certo (`ok`): o que falhou nunca vira "não tem". */
/** `http` só vem quando a leitura falhou (0 = sem resposta): é o que aparece no resumo. */
export type LeituraDaReclamacao = { ok: boolean; http?: number; status: string; acoesDoVendedor: string[]; prazo: string };
export type LeituraDaDevolucao = { ok: boolean; http?: number; existe: boolean; id: string; status: string; envios: EnvioDeVolta[]; voltam: number | null; temRevisao: boolean };
export type LeituraDasRevisoes = { ok: boolean; http?: number; itens: Revisao[] };
export type LeituraDoHistorico = { ok: boolean; http?: number; acoes: string[] };
export type LeituraDoEnvio = { ok: boolean; http?: number; status: string; substatus: string; devolvidoEm: string };

/** O que se leu no ML de uma devolução. Campo ausente = não foi consultado. */
export type EstadoNoML = {
  reclamacao?: LeituraDaReclamacao;
  devolucao?: LeituraDaDevolucao;
  revisoes?: LeituraDasRevisoes;
  historico?: LeituraDoHistorico;
  envioDoPedido?: LeituraDoEnvio;
};

// ─── Leitura das respostas do ML (`http` 0 = sem resposta) ──────────────

export function lerReclamacao(http: number, json: unknown): LeituraDaReclamacao {
  if (http !== 200) return { ok: false, http, status: "", acoesDoVendedor: [], prazo: "" };
  const c = obj(json);
  const jogadores = lista(c.players).map(obj);
  const vendedor = jogadores.find((p) => minusculo(p.role) === "respondent") ?? jogadores.find((p) => minusculo(p.type) === "seller");
  const acoes = lista(vendedor?.available_actions).map(obj);
  const prazo = acoes.filter((a) => ACOES_DE_CONFERENCIA.has(minusculo(a.action))).map((a) => txt(a.due_date)).filter(Boolean).sort()[0] ?? "";
  return { ok: true, status: minusculo(c.status), acoesDoVendedor: acoes.map((a) => minusculo(a.action)).filter(Boolean), prazo };
}

/**
 * A devolução da reclamação. 404 = a reclamação não tem devolução (ex.: "não
 * recebi"); a resposta pode vir como objeto ou dentro de `data[]`.
 */
export function lerDevolucaoDoML(http: number, json: unknown, mlb: string): LeituraDaDevolucao {
  const vazia = { existe: false, id: "", status: "", envios: [], voltam: null, temRevisao: false };
  if (http === 404) return { ok: true, ...vazia };
  if (http !== 200) return { ok: false, http, ...vazia };
  const raiz = obj(json);
  const d = Array.isArray(json) ? obj(json[0]) : raiz.id == null && Array.isArray(raiz.data) ? obj(raiz.data[0]) : raiz;
  const envios: EnvioDeVolta[] = lista(d.shipments).map(obj).map((s) => ({
    tipo: minusculo(s.type), status: minusculo(s.status), substatus: minusculo(s.substatus), destino: minusculo(obj(s.destination).name),
  }));
  /**
   * Quantas DESTE anúncio voltam. Sem `orders[]`, não se sabe (null: vale o
   * que está a caminho). Com `orders[]` e sem este anúncio nele, nenhuma.
   */
  const pedidos = lista(d.orders).map(obj);
  const alvo = normMlb(mlb);
  const voltam = pedidos.length === 0 ? null : pedidos
    .filter((o) => normMlb(o.item_id) === alvo)
    .reduce((s, o) => s + Math.max(Number(o.return_quantity ?? o.total_quantity ?? 0) || 0, 0), 0);
  return {
    ok: true,
    existe: d.id != null || envios.length > 0 || txt(d.status) !== "",
    id: txt(d.id), status: minusculo(d.status), envios, voltam,
    temRevisao: lista(d.related_entities).map(minusculo).includes("reviews"),
  };
}

/** A conferência. 404 = ainda não há conferência registrada. */
export function lerRevisoes(http: number, json: unknown): LeituraDasRevisoes {
  if (http === 404) return { ok: true, itens: [] };
  if (http !== 200) return { ok: false, http, itens: [] };
  const raiz = Array.isArray(json) ? json : lista(obj(json).reviews);
  const itens = raiz.map(obj).flatMap((r) => lista(r.resource_reviews).map(obj)).map((x) => ({
    status: minusculo(x.status), condicao: minusculo(x.product_condition), vendedor: minusculo(x.seller_status),
    faltando: Math.max(Number(x.missing_quantity) || 0, 0),
  }));
  return { ok: true, itens };
}

/** As ações já feitas na reclamação — só as do vendedor (ou sem papel informado). */
export function lerHistorico(http: number, json: unknown): LeituraDoHistorico {
  if (http === 404) return { ok: true, acoes: [] };
  if (http !== 200) return { ok: false, http, acoes: [] };
  const raiz = Array.isArray(json) ? json : lista(obj(json).data ?? obj(json).results);
  const acoes = raiz.map(obj)
    .filter((a) => { const papel = minusculo(a.player_role); return !papel || papel === "respondent"; })
    .map((a) => minusculo(a.action_name ?? a.action)).filter(Boolean);
  return { ok: true, acoes };
}

export function lerEnvio(http: number, json: unknown): LeituraDoEnvio {
  if (http !== 200) return { ok: false, http, status: "", substatus: "", devolvidoEm: "" };
  const e = obj(json);
  return { ok: true, status: minusculo(e.status), substatus: minusculo(e.substatus), devolvidoEm: txt(obj(e.status_history).date_returned) };
}

// ─── A decisão ──────────────────────────────────────────────────────────

export type Veredito =
  /** Chegou e o ML encerrou sem problema: o "Chegou" automático. `quantidade` null = todas as que estão a caminho. */
  | { tipo: "chegou"; quantidade: number | null; motivo: string }
  /** Chegou com problema: não volta pro anúncio, avaria no DRE. */
  | { tipo: "problema"; motivo: string }
  /** O produto não vai voltar (o comprador ficou com ele). */
  | { tipo: "nao_vai_chegar"; motivo: string }
  /** O ML diz que o pacote se perdeu no caminho: continua na lista, avisa. */
  | { tipo: "extraviado"; motivo: string }
  /**
   * Nada a fazer ainda; `motivo` é o que aparece na tela. `semLeitura`: foi
   * uma leitura que falhou — não troca o que a tela já mostra e tenta de novo antes.
   */
  | { tipo: "esperar"; motivo: string; semLeitura?: true };

/** "27/12" no horário de Brasília. */
export function diaBR(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t - 3 * 3600000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
}

function problemaNaRevisao(itens: readonly Revisao[]): string | null {
  if (itens.some((i) => i.vendedor === "failed")) return "você marcou no ML que chegou com problema";
  if (itens.some((i) => SEM_CONDICAO.has(i.condicao))) return "o ML registrou o produto sem condição de venda";
  if (itens.some((i) => i.faltando > 0)) return "o ML registrou unidade faltando na devolução";
  return null;
}

export function vereditoDaDevolucao(e: EstadoNoML, agora: number): Veredito {
  const r = e.reclamacao;
  const dv = e.devolucao;
  const rv = e.revisoes;
  const h = e.historico;

  // 1) Problema em qualquer fonte vence tudo.
  const revisaoRuim = rv?.ok ? problemaNaRevisao(rv.itens) : null;
  if (revisaoRuim) return { tipo: "problema", motivo: revisaoRuim };
  if (h?.ok && h.acoes.some((a) => CONFERIU_PROBLEMA.has(a))) return { tipo: "problema", motivo: "você marcou no ML que chegou com problema" };

  // 2) Devolução com envio de volta (reclamação).
  if (r && dv?.ok && dv.existe) {
    if (!r.ok) return { tipo: "esperar", motivo: "não consegui ler a reclamação no ML agora — tento de novo", semLeitura: true };
    const praVoce = dv.envios.filter((s) => s.destino !== "warehouse");
    if (praVoce.some((s) => s.status === "delivered")) {
      if (dv.voltam === 0) return { tipo: "esperar", motivo: "chegou uma devolução, mas o ML não lista este produto nela — confira" };
      const conferenciaAberta = r.acoesDoVendedor.some((a) => ACOES_DE_CONFERENCIA.has(a)) || !!rv?.itens.some((i) => i.vendedor === "pending");
      if (conferenciaAberta) return { tipo: "esperar", motivo: `chegou aí — confira no ML${r.prazo && diaBR(r.prazo) ? ` até ${diaBR(r.prazo)}` : ""}` };
      if (r.status !== "closed") return { tipo: "esperar", motivo: "chegou aí — o ML ainda não encerrou a devolução" };
      /**
       * A conferência é onde fica o "chegou com problema" do vendedor: sem
       * lê-la, não sobe. O histórico de ações é a segunda fonte (e diz se foi
       * clique ou prazo); se só ele falhar, a conferência basta.
       */
      if (!rv?.ok) return { tipo: "esperar", motivo: "chegou aí — não consegui ler a conferência no ML agora; tento de novo", semLeitura: true };
      return {
        tipo: "chegou",
        quantidade: dv.voltam,
        motivo: !h?.ok ? "o ML encerrou a devolução como recebida"
          : h.acoes.some((a) => CONFERIU_OK.has(a)) ? "você confirmou no ML que chegou certo"
            : "o prazo de conferir acabou e o ML encerrou como recebida",
      };
    }
    const perdido = praVoce.find((s) => s.status === "not_delivered" || PERDIDO[s.substatus]);
    if (perdido) return { tipo: "extraviado", motivo: `o ML informou que o envio de volta não chegou a você${PERDIDO[perdido.substatus] ? ` (${PERDIDO[perdido.substatus]})` : ""}` };
    if (praVoce.some((s) => NO_CAMINHO.has(s.status))) return { tipo: "esperar", motivo: "o pacote está voltando pra você" };
    if (dv.envios.length > 0 && praVoce.length === 0) return { tipo: "esperar", motivo: "o ML levou pro depósito dele pra conferir" };
    if (r.status === "closed" && SEM_VOLTA.has(dv.status)) return { tipo: "nao_vai_chegar", motivo: "a devolução foi cancelada ou venceu sem o produto voltar" };
    return { tipo: "esperar", motivo: "esperando o comprador mandar de volta" };
  }

  // 3) Venda não entregue (ou reclamação sem devolução): o envio do pedido.
  const en = e.envioDoPedido;
  if (en?.ok) {
    const t = Date.parse(en.devolvidoEm);
    if (Number.isFinite(t) && t <= agora + 5 * 60000) return { tipo: "chegou", quantidade: null, motivo: `o ML marcou o pacote como devolvido a você em ${diaBR(en.devolvidoEm)}` };
    if (en.status === "not_delivered" && en.substatus === "returned") return { tipo: "chegou", quantidade: null, motivo: "o ML marcou o pacote não entregue como devolvido a você" };
    if (PERDIDO[en.substatus]) return { tipo: "extraviado", motivo: `o ML informou que o pacote foi ${PERDIDO[en.substatus]}` };
    if (en.status === "not_delivered") return { tipo: "esperar", motivo: "não entregue — o pacote está voltando pra você" };
    if (en.status === "delivered" && r?.ok && dv?.ok && !dv.existe) {
      if (r.status === "closed") return { tipo: "nao_vai_chegar", motivo: "o ML encerrou a reclamação sem pedir devolução — o produto ficou com o comprador" };
      return { tipo: "esperar", motivo: "o comprador abriu reclamação — esperando o ML resolver" };
    }
    if (dv && !dv.ok) return { tipo: "esperar", motivo: "não consegui ler a devolução no ML agora — tento de novo", semLeitura: true };
    if (r && !r.ok) return { tipo: "esperar", motivo: "não consegui ler a reclamação no ML agora — tento de novo", semLeitura: true };
    return { tipo: "esperar", motivo: "ainda sem notícia do pacote no ML" };
  }
  const falhou = (en && !en.ok) || (r && !r.ok) || (dv && !dv.ok);
  return falhou ? { tipo: "esperar", motivo: "não consegui ler no ML agora — tento de novo", semLeitura: true } : { tipo: "esperar", motivo: "ainda sem notícia do ML" };
}

/**
 * O que veio do ML, em uma linha e só com estados (nada do comprador) — fica
 * na devolução pra se conferir a leitura.
 */
const semLeitura = (nome: string, http?: number) => `${nome}: sem leitura (${http ? `HTTP ${http}` : "sem resposta"})`;

export function resumoDoEstado(e: EstadoNoML): string {
  const partes: string[] = [];
  if (e.reclamacao) partes.push(e.reclamacao.ok ? `reclamação ${e.reclamacao.status || "?"}${e.reclamacao.acoesDoVendedor.length ? ` [${e.reclamacao.acoesDoVendedor.join(",")}]` : ""}` : semLeitura("reclamação", e.reclamacao.http));
  if (e.devolucao) {
    const d = e.devolucao;
    partes.push(!d.ok ? semLeitura("devolução", d.http) : !d.existe ? "sem devolução" : `devolução ${d.status || "?"}${d.envios.length ? ` (${d.envios.map((s) => `${s.tipo || "envio"} ${s.status || "?"}${s.substatus ? `/${s.substatus}` : ""}${s.destino ? `→${s.destino}` : ""}`).join("; ")})` : ""}${d.voltam != null ? ` volta ${d.voltam}` : ""}`);
  }
  if (e.revisoes) partes.push(e.revisoes.ok ? `conferência ${e.revisoes.itens.length ? e.revisoes.itens.map((i) => [i.vendedor, i.condicao, i.status].filter(Boolean).join("/") || "?").join("; ") : "—"}` : semLeitura("conferência", e.revisoes.http));
  if (e.historico) partes.push(e.historico.ok ? `ações ${e.historico.acoes.length ? e.historico.acoes.join(",") : "—"}` : semLeitura("ações", e.historico.http));
  if (e.envioDoPedido) {
    const s = e.envioDoPedido;
    partes.push(s.ok ? `envio ${s.status || "?"}${s.substatus ? `/${s.substatus}` : ""}${s.devolvidoEm ? ` devolvido ${s.devolvidoEm.slice(0, 16)}` : ""}` : semLeitura("envio", s.http));
  }
  return partes.join(" · ").slice(0, 400);
}

// ─── Quando conferir ────────────────────────────────────────────────────

/** Cada devolução a caminho é relida no ML no máximo a cada 30 min. */
export const RECONFERIR_APOS_MS = 30 * 60000;
/**
 * Leitura que falhou tenta de novo em 10 min. No primeiro dia no ar o ML
 * respondeu 429 ("muitas requisições") à devolução de vez em quando.
 */
export const RECONFERIR_APOS_FALHA_MS = 10 * 60000;
/** Depois de 60 dias a caminho, o ML já resolveu o que tinha de resolver: para de perguntar. */
export const CONFERIR_ATE_DIAS = 60;
/**
 * Depois do "Chegou" automático de uma devolução com reclamação, ainda se
 * olha a conferência por 7 dias (a cada 2 h): quando o ML devolve o dinheiro
 * já no envio, a reclamação fecha antes de o pacote chegar, e o "chegou com
 * problema" pode vir depois. Se vier, as unidades saem do anúncio de novo.
 */
export const VIGIAR_DEPOIS_DO_CHEGOU_DIAS = 7;
export const RECONFERIR_DEPOIS_DO_CHEGOU_MS = 2 * 3600000;
/** Teto de devoluções lidas por rodada da trava (a rodada roda segurando a trava). */
export const MAXIMO_POR_RODADA = 6;

export type Conclusao = {
  tipo: "chegou" | "problema" | "nao_vai_chegar";
  texto: string;
  em: number;
  /** Quantas o "Chegou" automático pôs de volta (só em "chegou"). */
  quantidade?: number;
};

export type DevolucaoParaConferir = {
  unidades: number; chegaram: number; encerrada?: boolean; criadaEm: number; conferidaNoMLEm?: number;
  /** A última leitura falhou (veredito `semLeitura`). */
  leituraFalhou?: boolean;
  claimId?: string; conclusao?: Conclusao;
};

/** O "Chegou" automático de devolução com reclamação ainda está em observação? */
export function emObservacao(d: DevolucaoParaConferir, agora: number): boolean {
  return d.conclusao?.tipo === "chegou" && !!d.claimId && agora - d.conclusao.em <= VIGIAR_DEPOIS_DO_CHEGOU_DIAS * 86400000;
}

export function precisaConferir(d: DevolucaoParaConferir, agora: number): boolean {
  if (emObservacao(d, agora)) return !d.conferidaNoMLEm || agora - d.conferidaNoMLEm >= RECONFERIR_DEPOIS_DO_CHEGOU_MS;
  if (d.encerrada || d.unidades - d.chegaram <= 0) return false;
  if (agora - d.criadaEm > CONFERIR_ATE_DIAS * 86400000) return false;
  return !d.conferidaNoMLEm || agora - d.conferidaNoMLEm >= (d.leituraFalhou ? RECONFERIR_APOS_FALHA_MS : RECONFERIR_APOS_MS);
}

/** O que o ML concluiu sozinho fica 7 dias à vista no Estoque — pra se ver o que o app fez. */
export const DIAS_DA_CONCLUSAO_NA_TELA = 7;
export function conclusaoVisivel(d: { conclusao?: Conclusao }, agora: number): boolean {
  return !!d.conclusao && agora - d.conclusao.em <= DIAS_DA_CONCLUSAO_NA_TELA * 86400000;
}

/** A primeira letra em maiúscula — o motivo vira começo de frase no aviso. */
export const comMaiuscula = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
