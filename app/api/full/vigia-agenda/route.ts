import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { datasPorExtenso, inboundValido, limiteValido } from "@/lib/domain/agenda-full";
import { jaAgendadoAteOLimite } from "@/lib/ml/envios-full-sync";
import { COLECAO_VIGIAS, MAX_VIGIAS, testarAvisoDaAgenda } from "@/lib/ml/vigia-agenda-full";

export const maxDuration = 30;

/**
 * Liga/desliga a vigia da agenda de um envio pro Full (o número que o ML mostra:
 * #80517703). Quem lê a agenda é a extensão do Chrome (extensao-vigia-full/):
 * a API pública do ML não mostra a agenda de verdade. Quem edita estoque vigia (é quem agenda a coleta).
 */
export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "editar_estoque" });
  if (gate instanceof NextResponse) return gate;
  // ?teste=1: manda o mesmo aviso, marcado como teste, pra conferir que o celular recebe.
  if (new URL(req.url).searchParams.get("teste") === "1") {
    const enviados = await testarAvisoDaAgenda().catch(() => -1);
    return NextResponse.json({ ok: enviados >= 0, enviados: Math.max(0, enviados) }, { status: enviados >= 0 ? 200 : 502 });
  }
  // ?silenciar=ID: "Parar o alarme" — o celular para de tocar a cada minuto (o envio segue vigiado).
  const silenciar = new URL(req.url).searchParams.get("silenciar");
  if (silenciar !== null) {
    const alvo = inboundValido(silenciar);
    if (!alvo) return NextResponse.json({ error: "envio_invalido" }, { status: 400 });
    const ok = await getAdminDb().collection(COLECAO_VIGIAS).doc(alvo).update({ "alarme.silenciadoEm": Date.now() }).then(() => true, () => false);
    return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
  }
  const corpo = (await req.json().catch(() => null)) as { inboundId?: unknown; limite?: unknown } | null;
  const id = inboundValido(corpo?.inboundId);
  if (!id) return NextResponse.json({ error: "envio_invalido", mensagem: "Use o número do envio como o ML mostra, ex.: 80517703." }, { status: 400 });

  const limite = limiteValido(corpo?.limite);
  if (limite === null) return NextResponse.json({ error: "limite_invalido", mensagem: "Escolha um dia válido pro limite." }, { status: 400 });
  // Já tem coleta marcada até o limite: a vaga já foi conseguida (a vigia concluiria na próxima leitura dos envios).
  const coleta = await jaAgendadoAteOLimite(id, limite).catch(() => null);
  if (coleta) {
    const dia = datasPorExtenso([coleta]);
    return NextResponse.json({
      error: "ja_agendado",
      mensagem: limite
        ? `O envio #${id} já está agendado: coleta em ${dia}, dentro do limite. Não precisa vigiar.`
        : `O envio #${id} já está agendado: coleta em ${dia}. Pra procurar uma data antes, escolha um dia limite antes de ${dia}.`,
    }, { status: 409 });
  }
  // A extensão confere até MAX_VIGIAS: além disso o envio ficaria na lista sem ninguém olhar.
  const ativas = await getAdminDb().collection(COLECAO_VIGIAS).where("ativa", "==", true).limit(MAX_VIGIAS).get();
  if (ativas.docs.length >= MAX_VIGIAS && !ativas.docs.some((d) => d.id === id)) {
    return NextResponse.json({ error: "limite_de_vigias", mensagem: `Já são ${MAX_VIGIAS} envios vigiados. Pare um pra vigiar outro.` }, { status: 409 });
  }

  await getAdminDb().collection(COLECAO_VIGIAS).doc(id).set({
    inboundId: id, ativa: true, criadoEm: Date.now(), criadoPor: gate.email.toLowerCase(),
    ultimaConsulta: 0, estado: "aguardando", datas: [], detalhe: "", avisadoDatas: "", limite,
  }, { merge: false });
  return NextResponse.json({ ok: true, inboundId: id });
}

/** O dia limite de um envio já vigiado ("só tocar se abrir até…"; vazio = qualquer data). */
export async function PATCH(req: Request) {
  const gate = await requireAccess(req, { capacidade: "editar_estoque" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { inboundId?: unknown; limite?: unknown } | null;
  const id = inboundValido(corpo?.inboundId);
  const limite = limiteValido(corpo?.limite);
  if (!id || limite === null) return NextResponse.json({ error: "invalido" }, { status: 400 });
  const ok = await getAdminDb().collection(COLECAO_VIGIAS).doc(id).update({ limite }).then(() => true, () => false);
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}

export async function DELETE(req: Request) {
  const gate = await requireAccess(req, { capacidade: "editar_estoque" });
  if (gate instanceof NextResponse) return gate;
  const id = inboundValido(new URL(req.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "envio_invalido" }, { status: 400 });
  await getAdminDb().collection(COLECAO_VIGIAS).doc(id).delete();
  return NextResponse.json({ ok: true });
}
