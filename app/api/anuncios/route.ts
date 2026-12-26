import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { avisarAnuncioPronto } from "@/lib/anuncio-novo/avisar-pronto";
import { apagarRascunho, buscarRascunho, criarRascunho, gravarMudancas, listarRascunhos, mudarSituacao } from "@/lib/anuncio-novo/banco";
import { erro, foiRecusado, ok, recusar } from "@/lib/anuncio-novo/resposta";
import { conferirAnuncio } from "@/lib/domain/anuncio/conferencia";
import { duplicarRascunho, lerMudancas, semPreco, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import { estadoDaIA } from "@/lib/ia/chave";
import { lerCategoria } from "@/lib/ml/categorias";
import { buscarConferencia } from "@/lib/ml/no-ar";

/**
 * Anúncios em montagem (aba Criar anúncio).
 *
 *   GET            → a lista, se o automático está ligado e, pro dono, a
 *                    última conferência das descrições no ar
 *   GET  ?id=      → um anúncio inteiro
 *   POST           → começa um (com o que a tela mandar) ou `{ duplicar: id }`
 *   PATCH ?id=     → troca só os pedaços que vieram, ou `{ situacao }`:
 *                    "pronto" (a equipe terminou) e "montando" (voltou a mexer)
 *   DELETE ?id=    → apaga o rascunho e as imagens dele
 *
 * O preço só sai e só entra pra quem vê o financeiro.
 */
export const maxDuration = 30;

const idDe = (req: Request) => new URL(req.url).searchParams.get("id") ?? "";

export async function GET(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), id = idDe(req), vePreco = gate.pode("ver_financeiro");
  if (id) {
    const r = await buscarRascunho(db, id);
    return r ? ok({ anuncio: vePreco ? r : semPreco(r) }) : recusar({ recusa: "nao_existe" });
  }
  const dono = gate.pode("publicar_anuncio");
  const [anuncios, ia, noAr] = await Promise.all([listarRascunhos(db), estadoDaIA(db, Date.now()), dono ? buscarConferencia(db) : null]);
  return ok({ anuncios, pode: { preco: vePreco, publicar: dono }, ia: dono ? ia : { ligada: ia.ligada }, ...(dono ? { noAr } : {}) });
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), corpo = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const pode = { preco: gate.pode("ver_financeiro") };
  let inicial: Record<string, unknown>;
  if (typeof corpo?.duplicar === "string") {
    const origem = await buscarRascunho(db, corpo.duplicar);
    if (!origem) return recusar({ recusa: "nao_existe" });
    inicial = duplicarRascunho(origem);
  } else {
    // Só pedaços inteiros: rascunho novo ainda não tem imagem nem roteiro.
    inicial = Object.fromEntries(lerMudancas(corpo, pode).filter((m) => m.caminho.length === 1).map((m) => [m.caminho[0], m.valor]));
  }
  const r = await criarRascunho(db, inicial, gate.email, Date.now());
  return ok({ anuncio: pode.preco ? r : semPreco(r) });
}

export async function PATCH(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { mudancas?: unknown; situacao?: unknown } | null;
  const pode = { preco: gate.pode("ver_financeiro") };
  const situacao = corpo?.situacao === "pronto" || corpo?.situacao === "montando" ? corpo.situacao : null;
  if (situacao) {
    const db = getAdminDb(), atual = await buscarRascunho(db, idDe(req));
    if (!atual) return recusar({ recusa: "nao_existe" });
    if (atual.situacao === "publicado") return recusar({ recusa: "ja_publicado" });
    if (situacao === "pronto") {
      const ficha = atual.categoria ? await lerCategoria(atual.categoria.id).then((c) => c.ficha).catch(() => null) : null;
      if (!conferirAnuncio(atual, ficha).podeMarcarPronto) return erro(422, "falta_algo", "Ainda falta algo antes de marcar como pronto. Veja os passos que têm algo a fazer.");
    }
    await mudarSituacao(db, atual.id, situacao, gate.email, Date.now());
    const r: Rascunho = { ...atual, situacao };
    if (situacao === "pronto" && atual.situacao !== "pronto") await avisarAnuncioPronto(r, gate.email);
    return ok({ anuncio: pode.preco ? r : semPreco(r) });
  }
  const mudancas = lerMudancas(corpo?.mudancas, pode);
  if (!mudancas.length) return erro(400, "nada_pra_mudar", "Não veio nada pra salvar.");
  const r = await gravarMudancas(getAdminDb(), idDe(req), mudancas, gate.email, Date.now());
  if (foiRecusado(r)) return recusar(r);
  const salvo: Rascunho = pode.preco ? r : semPreco(r);
  return ok({ anuncio: salvo });
}

export async function DELETE(req: Request) {
  const gate = await requireAccess(req, { capacidade: "criar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const db = getAdminDb(), r = await buscarRascunho(db, idDe(req));
  if (!r) return recusar({ recusa: "nao_existe" });
  // O publicado é o registro do que foi pro ML; e trabalho dos outros só o dono apaga.
  if (r.situacao === "publicado" && !gate.pode("publicar_anuncio")) return erro(403, "forbidden", "Só o dono apaga um anúncio já publicado da lista.");
  if (r.criadoPor !== gate.email && !gate.pode("publicar_anuncio")) return erro(403, "forbidden", "Só quem começou este anúncio, ou o dono, pode apagar.");
  await apagarRascunho(db, r.id);
  return ok({ ok: true });
}
