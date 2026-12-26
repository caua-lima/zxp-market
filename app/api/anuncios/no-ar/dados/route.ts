import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { colarDados, pesquisarDados } from "@/lib/anuncio-novo/pesquisar-dados";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { falhou } from "@/lib/anuncio-novo/tarefas-ia";
import { procurarDados } from "@/lib/ml/dados-que-faltam";
import { FalhaNoAr } from "@/lib/ml/no-ar";

/**
 * Os dados que faltam na descrição de um anúncio que já está no ar. Só do dono.
 *
 *   POST { onde: "ml", ids, irmaos, texto }     → procura no Mercado Livre. Só leitura lá.
 *   POST { onde: "internet", titulo, texto }    → a IA pesquisa o que ainda falta. Gasta crédito.
 *   PUT  { texto, resposta, paginas? }          → o que o ChatGPT da pessoa respondeu. `paginas` vem do programa: as que ele abriu
 *
 * Tudo que se acha fica guardado, e o GET de /api/anuncios/no-ar já devolve junto.
 *
 * `irmaos` são os outros anúncios do mesmo produto, que a tela conhece pelo
 * Estoque: assim o servidor não lê o Estoque inteiro pra descobrir.
 */
export const maxDuration = 300;

const MAX_TEXTO = 50_000;
const codigos = (v: unknown, n: number) => [...new Set((Array.isArray(v) ? v : []).map(String))].filter((m) => /^MLB\d{1,15}$/.test(m)).slice(0, n);

async function ler(req: Request) {
  const corpo = ((await req.json().catch(() => null)) ?? {}) as { onde?: unknown; ids?: unknown; irmaos?: unknown; titulo?: unknown; texto?: unknown; resposta?: unknown; paginas?: unknown };
  return { ...corpo, texto: String(corpo.texto ?? "").slice(0, MAX_TEXTO), titulo: String(corpo.titulo ?? "").replace(/\s+/g, " ").trim().slice(0, 200) };
}
const semAnuncio = () => erro(400, "anuncio_invalido", "Não entendi qual é o anúncio.");
function falha(e: unknown) {
  if (e instanceof FalhaNoAr) return erro(502, "ml_falhou", e.message);
  console.error("dados_que_faltam", e);
  return erro(500, "falhou", "Não consegui procurar os dados. Preencha o que souber ou tente de novo.");
}

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const e = await ler(req), mlbs = codigos(e.ids, 10), db = getAdminDb();
  if (!e.texto.trim() || (e.onde === "internet" ? !e.titulo : !mlbs.length)) return semAnuncio();
  try {
    if (e.onde !== "internet") return ok({ dados: await procurarDados(db, { mlbs, irmaos: codigos(e.irmaos, 10), texto: e.texto, por: gate.email, agora: Date.now() }) });
    const r = await pesquisarDados(db, { titulo: e.titulo, texto: e.texto, por: gate.email });
    return falhou(r) ? erro(422, r.codigo, r.falha) : ok({ dados: r });
  } catch (x) { return falha(x); }
}

export async function PUT(req: Request) {
  const gate = await requireAccess(req, { capacidade: "publicar_anuncio" });
  if (gate instanceof NextResponse) return gate;
  const e = await ler(req), paginas = Array.isArray(e.paginas) ? e.paginas.filter((p): p is string => typeof p === "string").slice(0, 500) : undefined;
  if (!e.texto.trim()) return semAnuncio();
  try {
    const dados = await colarDados(getAdminDb(), { texto: e.texto, resposta: e.resposta, por: gate.email, paginas });
    return dados ? ok({ dados }) : erro(422, "nada_achado", "O ChatGPT não trouxe nenhum destes dados com a página onde achou. Peça pra ele pesquisar de novo, ou deixe em branco.");
  } catch (x) { return falha(x); }
}
