import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { corrigir, ehCodigoDaProva, provaNaTela, respostasParciais, type Prova } from "@/lib/domain/prova";
import { getAdminDb } from "@/lib/firebase/admin";

/**
 * A prova do lado de quem faz: SEM login, o código do link é a chave.
 *
 *   GET                  → as questões sem gabarito, ou o resultado se já entregou
 *   PUT  { respostas }   → guarda o que já marcou, para quem aplica acompanhar ao vivo
 *   POST { respostas }   → corrige e guarda. Uma vez só: repetir devolve o primeiro resultado.
 */
export const maxDuration = 30;
const COLECAO = "provas_treinamento";
type Ctx = { params: Promise<{ id: string }> };
const naoAchei = () => erro(404, "nao_existe", "Não achei esta prova. Confira se o link veio inteiro.");

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!ehCodigoDaProva(id)) return naoAchei();
  const snap = await getAdminDb().collection(COLECAO).doc(id).get();
  return snap.exists ? ok({ prova: provaNaTela(snap.data() as Prova) }) : naoAchei();
}

export async function PUT(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!ehCodigoDaProva(id)) return naoAchei();
  const corpo = (await req.json().catch(() => null)) as { respostas?: unknown } | null;
  const db = getAdminDb(), ref = db.collection(COLECAO).doc(id);
  // Na transação: um aviso atrasado não pode reaparecer depois da entrega.
  const achou = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const prova = snap.data() as Prova;
    if (!prova.entrega) tx.update(ref, { andamento: { respostas: respostasParciais(prova.questoes, corpo?.respostas), em: Date.now() } });
    return true;
  });
  return achou ? ok({}) : naoAchei();
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!ehCodigoDaProva(id)) return naoAchei();
  const corpo = (await req.json().catch(() => null)) as { respostas?: unknown } | null;
  const db = getAdminDb(), ref = db.collection(COLECAO).doc(id);
  const r = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return "nao_existe" as const;
    const prova = snap.data() as Prova;
    if (prova.entrega) return prova;
    const entrega = corrigir(prova.questoes, corpo?.respostas, Date.now());
    if (!entrega) return "incompleta" as const;
    tx.update(ref, { entrega, andamento: null });
    return { ...prova, entrega };
  });
  if (r === "nao_existe") return naoAchei();
  if (r === "incompleta") return erro(400, "incompleta", "Falta responder alguma questão.");
  return ok({ prova: provaNaTela(r) });
}
