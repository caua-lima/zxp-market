import "server-only";
import { NextResponse } from "next/server";
import type { Recusa } from "./banco";

/** Toda recusa das rotas do Criar anúncio: um código pra tela e uma frase pra pessoa. */
const MOTIVO: Record<Recusa["recusa"], { status: number; texto: string }> = {
  nao_existe: { status: 404, texto: "Este anúncio não existe mais. Volte pra lista." },
  ja_publicado: { status: 409, texto: "Este anúncio já foi publicado. Pra fazer outro parecido, use Duplicar." },
  muitas_fotos: { status: 400, texto: "São no máximo 6 fotos. Tire uma antes de pôr outra." },
  trabalhando: { status: 409, texto: "Esta imagem já está sendo gerada. Espere terminar." },
  publicando: { status: 409, texto: "Este anúncio está sendo publicado agora. Espere terminar." },
  publicacao_em_duvida: { status: 409, texto: "A última tentativa parou no meio, e o anúncio pode ter sido criado. Confira em Anúncios, no Mercado Livre, antes de publicar de novo." },
  nao_e_refaz: { status: 409, texto: "Este rascunho é de um anúncio novo. Use Publicar." },
  aplicando: { status: 409, texto: "As mudanças deste anúncio estão indo pro Mercado Livre agora. Espere terminar." },
  mudou: { status: 409, texto: "Alguém mexeu neste rascunho agora há pouco. Compare de novo antes de aplicar." },
  e_refaz: { status: 409, texto: "Este rascunho refaz um anúncio que já está no ar. Use Aplicar no anúncio, no passo Comparar." },
};

export const erro = (status: number, codigo: string, texto: string, extra: object = {}) =>
  NextResponse.json({ error: codigo, details: texto, ...extra }, { status, headers: { "Cache-Control": "private, no-store" } });

export const recusar = (r: Recusa) => erro(MOTIVO[r.recusa].status, r.recusa, MOTIVO[r.recusa].texto);

export const ok = (corpo: object) => NextResponse.json(corpo, { headers: { "Cache-Control": "private, no-store" } });

export const foiRecusado = (v: unknown): v is Recusa => Boolean(v) && typeof v === "object" && "recusa" in (v as object);
