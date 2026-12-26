import "server-only";
import { MODELO_IMAGEM, MODELO_TEXTO, traduzirErroDaIA, type ErroDaIA } from "@/lib/domain/anuncio/custo-ia";
import { lerRespostaColada, type Esquema } from "@/lib/domain/anuncio/esquema";
import { TAMANHO_DA_IMAGEM } from "@/lib/domain/anuncio/imagens";

/**
 * As chamadas à OpenAI. Só o que o Criar anúncio usa: responder num formato fixo
 * olhando fotos ou pesquisando na internet, criar imagem a partir de foto e
 * testar a chave.
 *
 * O que vai pra fora: foto do produto, texto do anúncio e dado confirmado.
 * Nunca custo, margem, venda nem quem está usando. `store: false` pede pra
 * OpenAI não guardar o pedido.
 */

const API = "https://api.openai.com/v1";
export type FotoParaIA = { mime: string; bytes: Buffer };
type Falha = { ok: false; erro: ErroDaIA };

const emUrl = (f: FotoParaIA) => `data:${f.mime};base64,${f.bytes.toString("base64")}`;
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function chamar(caminho: string, chave: string, corpo: unknown, prazoMs: number): Promise<{ ok: true; json: Record<string, unknown> } | Falha> {
  const inicio = Date.now();
  for (let tentativa = 1; ; tentativa++) {
    let status = 0, json: unknown = null, pedida = 0;
    try {
      const r = await fetch(`${API}${caminho}`, {
        method: corpo === undefined ? "GET" : "POST", cache: "no-store",
        headers: { Authorization: `Bearer ${chave}`, ...(corpo === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
        signal: AbortSignal.timeout(Math.max(1_000, prazoMs - (Date.now() - inicio))),
      });
      status = r.status;
      pedida = Number(r.headers.get("retry-after") ?? 0) * 1000;
      json = await r.json().catch(() => null);
      if (r.ok && json && typeof json === "object") return { ok: true, json: json as Record<string, unknown> };
    } catch { /* sem resposta ou prazo estourado: status 0 */ }
    const erro = traduzirErroDaIA(status, json);
    const espera = Math.min(Math.max(pedida, 3_000), 20_000);
    // Uma repetição, e só se a falha veio cedo: repetir uma imagem que demorou
    // dois minutos passaria do limite da função e pagaria de novo.
    if (!erro.repetir || tentativa >= 2 || pedida > 20_000 || Date.now() - inicio + espera > 45_000) return { ok: false, erro };
    await esperar(espera);
  }
}

const falha = (codigo: ErroDaIA["codigo"], texto: string, repetir: boolean): Falha => ({ ok: false, erro: { codigo, texto, repetir } });

/** A Responses API devolve uma lista de itens (raciocínio, mensagem). O texto está na mensagem. */
export function lerRespostaDaAPI(corpo: Record<string, unknown>): { ok: true; json: unknown } | Falha {
  const itens = Array.isArray(corpo.output) ? (corpo.output as { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[]) : [];
  const partes = itens.filter((i) => i?.type === "message").flatMap((i) => i.content ?? []);
  if (partes.some((p) => p.type === "refusal")) return falha("bloqueada", "A IA não quis responder a este pedido. Mude o texto ou a foto e tente de novo.", false);
  if (corpo.status === "incomplete") return falha("indisponivel", "A resposta da IA veio cortada. Tente de novo.", true);
  const json = lerRespostaColada(partes.filter((p) => p.type === "output_text").map((p) => p.text ?? "").join(""));
  return json === null ? falha("indisponivel", "A IA respondeu fora do formato. Tente de novo.", true) : { ok: true, json };
}

const lista = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/**
 * O que a IA fez na internet: quantas buscas (cada uma é cobrada) e que páginas
 * abriu. É com elas que se confere se o link da resposta existe.
 */
export function lerBuscas(corpo: Record<string, unknown>): { buscas: number; paginas: string[] } {
  const itens = lista(corpo.output), acoes = itens.filter((i) => i?.type === "web_search_call").map((i) => (i.action ?? {}) as Record<string, unknown>);
  const citadas = itens.filter((i) => i?.type === "message").flatMap((i) => lista(i.content)).flatMap((c) => lista(c?.annotations));
  const paginas = [...acoes.flatMap((a) => [a, ...lista(a.sources)]), ...citadas].map((x) => x?.url).filter((u): u is string => typeof u === "string");
  return { buscas: acoes.filter((a) => a.type === "search").length, paginas: [...new Set(paginas)] };
}

/** Lojas do Brasil primeiro. O teto de buscas segura o gasto de uma pesquisa que não acha nada. */
const PESQUISA = { tools: [{ type: "web_search", search_context_size: "medium", user_location: { type: "approximate", country: "BR" } }], include: ["web_search_call.action.sources"], max_tool_calls: 12 };

export async function responderNoFormato(e: {
  chave: string; pedido: string; fotos?: readonly FotoParaIA[]; esquema: Esquema; nome: string; esforco?: "low" | "medium" | "high"; maxTokens?: number; prazoMs?: number;
  /** Deixa a IA pesquisar na internet antes de responder. */
  pesquisar?: boolean;
}): Promise<{ ok: true; json: unknown; usage: unknown; buscas: number; paginas: string[] } | (Falha & { usage?: unknown; buscas?: number })> {
  const r = await chamar("/responses", e.chave, {
    model: MODELO_TEXTO, store: false, reasoning: { effort: e.esforco ?? "medium" }, max_output_tokens: e.maxTokens ?? 16_000,
    input: [{ role: "user", content: [{ type: "input_text", text: e.pedido }, ...(e.fotos ?? []).map((f) => ({ type: "input_image", image_url: emUrl(f), detail: "high" }))] }],
    text: { format: { type: "json_schema", name: e.nome, strict: true, schema: e.esquema } }, ...(e.pesquisar ? PESQUISA : {}),
  }, e.prazoMs ?? 200_000);
  if (!r.ok) return r;
  // Resposta cortada ou recusada também foi cobrada: o uso volta pra ser somado.
  return { ...lerRespostaDaAPI(r.json), usage: r.json.usage, ...lerBuscas(r.json) };
}

export async function criarImagem(e: { chave: string; prompt: string; fotos: readonly FotoParaIA[] }): Promise<{ ok: true; bytes: Buffer; usage: unknown } | Falha> {
  const r = await chamar("/images/edits", e.chave, {
    model: MODELO_IMAGEM, prompt: e.prompt, images: e.fotos.map((f) => ({ image_url: emUrl(f) })), n: 1, store: false,
    size: `${TAMANHO_DA_IMAGEM.largura}x${TAMANHO_DA_IMAGEM.altura}`, quality: "high", output_format: "jpeg", output_compression: 92,
  }, 270_000);
  if (!r.ok) return r;
  const b64 = (r.json.data as { b64_json?: string }[] | undefined)?.[0]?.b64_json;
  return b64 ? { ok: true, bytes: Buffer.from(b64, "base64"), usage: r.json.usage } : falha("indisponivel", "A OpenAI respondeu sem a imagem. Tente de novo.", true);
}

/** Lista os modelos: não gasta crédito e prova que a chave vale. */
export async function testarChave(chave: string): Promise<{ ok: true } | Falha> {
  const r = await chamar("/models", chave.trim(), undefined, 20_000);
  if (!r.ok) return r;
  const modelos = new Set((Array.isArray(r.json.data) ? (r.json.data as { id?: string }[]) : []).map((m) => m.id));
  const falta = [MODELO_TEXTO, MODELO_IMAGEM].filter((m) => modelos.size && !modelos.has(m));
  return falta.length ? falha("pedido", `A chave funciona, mas não tem acesso a: ${falta.join(" e ")}. Confira as permissões do projeto em platform.openai.com.`, false) : { ok: true };
}
