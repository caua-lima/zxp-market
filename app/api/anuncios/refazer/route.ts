import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { erro, foiRecusado, ok, recusar } from "@/lib/anuncio-novo/resposta";
import { PARTES_DO_REFAZ } from "@/lib/domain/anuncio/refazer";
import { FalhaDaCategoria } from "@/lib/ml/categorias";
import { FalhaNoAr } from "@/lib/ml/no-ar";
import { aplicarNoML, lerDeNovo, listarPraRefazer, mlbValido, trazerDoML, voltarNoML } from "@/lib/ml/refazer";

/**
 * Refazer um anúncio que já está no ar.
 *
 *   GET                            → os anúncios da loja que dá pra refazer. Só leitura.
 *   POST   { mlb }                 → lê o anúncio e abre um rascunho dele. Só leitura.
 *   PATCH  { id }                  → lê o anúncio de novo, se alguém mexeu por fora. Só leitura.
 *   PUT    { id, partes, conferi, rev } → põe no anúncio as partes escolhidas. Só o dono.
 *   DELETE ?id=                    → volta o anúncio ao que era. Só o dono.
 *
 * A equipe prepara; quem muda o que está no ar é o dono, clicando.
 */
export const maxDuration = 120;

async function responder(o: string, fazer: () => Promise<object>) {
  try { const r = await fazer(); return foiRecusado(r) ? recusar(r) : ok(r); } catch (e) {
    if (e instanceof FalhaNoAr || e instanceof FalhaDaCategoria) return erro(502, "ml_falhou", e.message);
    console.error("anuncios_refazer", o, e);
    return erro(500, "falhou", "Algo deu errado no Dash. Tente de novo.");
  }
}
const corpoDe = async (req: Request) => ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
const comAnuncio = (r: object) => (foiRecusado(r) ? r : { anuncio: r });

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  return responder("listar", async () => ({ anuncios: await listarPraRefazer() }));
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const mlb = mlbValido((await corpoDe(req)).mlb);
  return mlb ? responder("trazer", async () => comAnuncio(await trazerDoML(getAdminDb(), mlb, gate.email, Date.now()))) : erro(400, "anuncio_invalido", "Não entendi qual é o anúncio.");
}

export async function PATCH(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const id = String((await corpoDe(req)).id ?? "");
  return responder("ler_de_novo", async () => comAnuncio(await lerDeNovo(getAdminDb(), id, gate.email, Date.now())));
}

export async function PUT(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const corpo = await corpoDe(req), partes = PARTES_DO_REFAZ.filter((p) => Array.isArray(corpo.partes) && corpo.partes.includes(p));
  if (!partes.length) return erro(400, "nada_pra_mudar", "Escolha o que vai pro anúncio.");
  if (corpo.conferi !== true) return erro(422, "falta_conferir", "Confirme que comparou o antes e o depois.");
  return responder("aplicar", () => aplicarNoML(getAdminDb(), String(corpo.id ?? ""), partes, gate.email, Date.now(), Number.isInteger(corpo.rev) ? Number(corpo.rev) : undefined));
}

export async function DELETE(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  return responder("voltar", () => voltarNoML(getAdminDb(), new URL(req.url).searchParams.get("id") ?? "", gate.email, Date.now()));
}
