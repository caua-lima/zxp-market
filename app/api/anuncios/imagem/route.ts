import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { buscarImagem, buscarRascunho, guardarFoto, guardarVersao, removerImagem } from "@/lib/anuncio-novo/banco";
import { erro, foiRecusado, ok, recusar } from "@/lib/anuncio-novo/resposta";
import { lerImagem, MAX_BYTES } from "@/lib/domain/anuncio/arquivo-imagem";
import { tipoDaImagem } from "@/lib/domain/anuncio/imagens";

/**
 * As imagens do anúncio em montagem.
 *
 *   GET    ?id=                      → os bytes
 *   POST   ?anuncio=&uso=foto|1..7   → corpo = o arquivo (JPEG ou PNG)
 *   DELETE ?anuncio=&id=
 *
 * Cada imagem nova tem um id novo, então o navegador guarda pra sempre e não
 * volta a ler o banco.
 */
export const maxDuration = 30;

const params = (req: Request) => new URL(req.url).searchParams;

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const img = await buscarImagem(getAdminDb(), params(req).get("id") ?? "");
  if (!img) return erro(404, "nao_existe", "Esta imagem não existe mais.");
  return new Response(new Uint8Array(img.bytes), {
    headers: { "Content-Type": img.mime, "Content-Length": String(img.bytes.length), "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", Vary: "Authorization" },
  });
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const uso = params(req).get("uso") ?? "";
  const tipo = tipoDaImagem(Number(uso));
  if (uso !== "foto" && !tipo) return erro(400, "uso_invalido", "Não entendi onde pôr esta imagem.");
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_BYTES) return erro(413, "imagem_grande", "Esta imagem passou de 4 MB. Mande uma menor.");
  const imagem = lerImagem(bytes);
  if (!imagem) return erro(415, "nao_e_imagem", "Só aceito foto JPG ou PNG.");
  if (Math.max(imagem.largura, imagem.altura) > 6000) return erro(413, "imagem_grande", "Esta imagem tem mais de 6000 px de lado. Mande uma menor.");

  const db = getAdminDb(), r = await buscarRascunho(db, params(req).get("anuncio") ?? "");
  if (!r) return recusar({ recusa: "nao_existe" });
  const dados = { bytes, imagem, por: gate.email, agora: Date.now() };
  const salva = tipo ? await guardarVersao(db, r, tipo.n, { ...dados, origem: "colada" }) : await guardarFoto(db, r, dados);
  return foiRecusado(salva) ? recusar(salva) : ok({ imagem: salva });
}

export async function DELETE(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), r = await buscarRascunho(db, params(req).get("anuncio") ?? "");
  if (!r) return recusar({ recusa: "nao_existe" });
  if (r.situacao === "publicado") return recusar({ recusa: "ja_publicado" });
  await removerImagem(db, r, params(req).get("id") ?? "", gate.email, Date.now());
  return ok({ ok: true });
}
