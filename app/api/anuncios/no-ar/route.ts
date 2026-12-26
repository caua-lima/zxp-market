import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { conferirDescricao } from "@/lib/domain/anuncio/descricao";
import { dadosGuardados } from "@/lib/ml/dados-que-faltam";
import { conferirNoAr, descricaoDeAgora, FalhaNoAr, trocarDescricao, voltarDescricao } from "@/lib/ml/no-ar";

/**
 * As descrições dos anúncios que já estão no ar. Só do dono.
 *
 *   POST                          → lê todos os anúncios e guarda o resultado. Só leitura no ML.
 *   GET ?id=MLB…&catalogo=MLB…    → o texto que está no ar agora, com o que já se achou pros dados que faltam.
 *                                   Sem nenhum, o que o catálogo usa no produto
 *   PUT { ids, antes, texto }     → troca a descrição, se ainda for a que a pessoa viu
 *   DELETE ?id=MLB…               → volta ao texto de antes da troca
 *
 * O resultado da última conferência vem junto da lista, em /api/anuncios.
 */
export const maxDuration = 120;

const MLB = /^MLB\d{1,15}$/;
const idDe = (req: Request) => { const id = new URL(req.url).searchParams.get("id") ?? ""; return MLB.test(id) ? id : null; };
const semAnuncio = () => erro(400, "anuncio_invalido", "Não entendi qual é o anúncio.");

/** Falha do ML já vem com a frase pronta; o resto é erro nosso. */
async function responder(o: string, fazer: () => Promise<object>) {
  try { return ok(await fazer()); } catch (e) {
    if (e instanceof FalhaNoAr) return erro(502, "ml_falhou", e.message);
    console.error("anuncios_no_ar", o, e);
    return erro(500, "falhou", "Algo deu errado no Dash. Tente de novo.");
  }
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  return responder("conferir", async () => ({ conferencia: await conferirNoAr(getAdminDb(), gate.email, Date.now()) }));
}

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const id = idDe(req), catalogo = new URL(req.url).searchParams.get("catalogo") ?? "";
  return id ? responder("ler", async () => {
    const d = await descricaoDeAgora(id, MLB.test(catalogo) ? catalogo : null);
    return { ...d, dados: await dadosGuardados(getAdminDb(), d.texto || d.doCatalogo) };
  }) : semAnuncio();
}

export async function PUT(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { ids?: unknown; antes?: unknown; texto?: unknown } | null;
  const mlbs = [...new Set((Array.isArray(corpo?.ids) ? corpo.ids : []).map(String))].slice(0, 20), texto = String(corpo?.texto ?? ""), antes = corpo?.antes;
  if (!mlbs.length || !mlbs.every((m) => MLB.test(m)) || typeof antes !== "string") return semAnuncio();
  const barra = conferirDescricao(texto).find((a) => a.nivel === "bloqueia");
  if (barra) return erro(422, "falta_algo", barra.texto);
  return responder("trocar", () => trocarDescricao(getAdminDb(), { mlbs, antes, texto, por: gate.email, agora: Date.now() }));
}

export async function DELETE(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const mlb = idDe(req);
  return mlb ? responder("voltar", () => voltarDescricao(getAdminDb(), { mlb, por: gate.email, agora: Date.now() })) : semAnuncio();
}
