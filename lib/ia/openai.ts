import "server-only";
import { MODELO_IMAGEM, MODELO_TEXTO, traduzirErroDaIA } from "@/lib/domain/anuncio/custo-ia";
import type { Esquema } from "@/lib/domain/anuncio/esquema";
import { TAMANHO_DA_IMAGEM } from "@/lib/domain/anuncio/imagens";
import { falhaDaIA as falha, lerBuscas, lerRespostaDaAPI, type FalhaDaIA as Falha } from "@/lib/domain/anuncio/resposta-ia";

/**
 * As chamadas à OpenAI: responder num formato fixo olhando fotos ou pesquisando
 * na internet, criar imagem a partir de foto e testar a chave.
 *
 * O que vai pra fora no Criar anúncio: foto do produto, texto do anúncio e dado
 * confirmado. Nunca custo, margem nem venda.
 * No robô (lib/robo/conversar.ts) vão também os números de Ads e margem de que a
 * pergunta precisa, como o dono decidiu em 27/12/2026.
 * Quem está usando não vai em nenhum. `store: false` pede pra OpenAI não guardar.
 */

const API = "https://api.openai.com/v1";
export type FotoParaIA = { mime: string; bytes: Buffer };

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
