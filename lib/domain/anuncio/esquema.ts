/**
 * O formato da resposta da IA, em todos os caminhos.
 *
 * No automático ele vai junto do pedido e a API garante. No de copiar no ChatGPT
 * e colar de volta, vai escrito no fim do pedido, com um exemplo.
 *
 * Puro, sem imports.
 */

export type Esquema = Record<string, unknown>;
export const texto = (description: string): Esquema => ({ type: "string", description });
export const inteiro = (description: string): Esquema => ({ type: "integer", description });
export const lista = (description: string, items: Esquema = { type: "string" }): Esquema => ({ type: "array", description, items });
/** Formato estrito da API: todo campo é obrigatório e nenhum a mais é aceito. */
export const objeto = (properties: Record<string, Esquema>, description?: string): Esquema => ({ type: "object", ...(description ? { description } : {}), properties, required: Object.keys(properties), additionalProperties: false });

/** O formato escrito por extenso, a partir do mesmo esquema da API. */
function exemploDoEsquema(e: Esquema): unknown {
  if (e.type === "object") return Object.fromEntries(Object.entries(e.properties as Record<string, Esquema>).map(([k, v]) => [k, exemploDoEsquema(v)]));
  if (e.type === "array") { const item = exemploDoEsquema(e.items as Esquema); return [typeof item === "string" ? String(e.description ?? item) : item]; }
  if (e.type === "integer") return 1;
  if (e.type === "boolean") return true;
  return Array.isArray(e.enum) ? (e.enum as string[]).join(" ou ") : String(e.description ?? "texto");
}

export function pedidoParaColar(pedido: string, esquema: Esquema): string {
  return `${pedido}\n\nFORMATO DA RESPOSTA\nResponda só com um bloco de código JSON, sem nenhum texto antes ou depois, com exatamente estes campos (o que está escrito em cada um explica o que vai nele):\n\n\`\`\`json\n${JSON.stringify(exemploDoEsquema(esquema), null, 2)}\n\`\`\``;
}

/**
 * A resposta colada: aceita com ou sem ```json, com conversa em volta e com as
 * vírgulas sobrando que o ChatGPT às vezes deixa. `null` se não é JSON.
 */
export function lerRespostaColada(colado: unknown): unknown | null {
  const t = String(colado ?? "").replace(/^\uFEFF/, "");
  const cercado = t.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  for (const candidato of [cercado, t]) {
    if (!candidato) continue;
    const a = candidato.indexOf("{"), z = candidato.lastIndexOf("}");
    if (a < 0 || z <= a) continue;
    const corpo = candidato.slice(a, z + 1);
    for (const tentativa of [corpo, corpo.replace(/,\s*([}\]])/g, "$1")]) {
      try { return JSON.parse(tentativa) as unknown; } catch { /* tenta a próxima forma */ }
    }
  }
  return null;
}
