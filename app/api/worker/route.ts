import { log } from "@/lib/log";
import { NextResponse } from "next/server";
import { motivoRecusaDoCron } from "@/lib/api-auth";
import { registrarExecucaoDoCron } from "@/lib/cron-heartbeat";
import { varrerInbox } from "@/lib/ml/webhook-inbox";
import { varrerEntregasPendentes } from "@/lib/notification-dispatch";
import { verificarEntradaNoFull } from "@/lib/ml/entrada-full";
import { porEmpresa } from "@/lib/empresas";
import { avisarContasSeDevido } from "@/lib/financeiro/lembretes-run";
import { origemDoApp } from "@/lib/origem-do-app";
import { avaliarMarcosSeDevido } from "@/lib/marcos-gatilho";
import { reconciliarResumosDeRajada } from "@/lib/notification-rajada";
import { dependenciasReais } from "@/lib/notification-outbox";
import { montarPayloadDoResumo } from "@/lib/ml/notificar-venda";
import { estadoDoWorker, PRAZO_DO_WORKER_MS, type EtapaDoWorker } from "@/lib/domain/estado-worker";

export const maxDuration = 60;

/**
 * O worker frequente — S09 da auditoria SaaS.
 *
 * ─── O QUE FALTAVA ──────────────────────────────────────────────────────
 *
 * O outbox de push e o inbox do webhook já sabiam retentar sozinhos: cada item
 * pendente tem um instante de elegibilidade, e qualquer varredura o acha. O que
 * não existia era QUEM varresse com regularidade. O cron da Vercel, no plano
 * Hobby, roda uma vez por dia (mais que isso e o deploy inteiro falha — ver
 * app/api/ml/cron). No resto do tempo a varredura pegava carona no webhook de
 * uma venda NOVA. Sem venda nova:
 *
 *  - o resumo de fechamento de uma rajada, agendado pro fim da janela com 10
 *    min de validade, expirava sem sair;
 *  - um push em retry esperava até o cron do dia seguinte — e a validade
 *    padrão de uma entrega é 6 h;
 *  - uma notificação do ML cujo processamento falhou ficava no inbox até o cron.
 *
 * ─── QUEM CHAMA ─────────────────────────────────────────────────────────
 *
 * `.github/workflows/worker.yml`, a cada 5 min (o mínimo do GitHub Actions;
 * de graça em repositório público). O GitHub pode atrasar agendamentos sob
 * carga — o intervalo real fica entre 5 e ~15 min. Sem mexer no plano da
 * Vercel, é o que há; o carimbo abaixo aparece em /api/ml/diagnostico-push.
 *
 * Chamar a mais é inofensivo: inbox e outbox usam concessão em transação, e
 * cada item é processado por um worker só.
 */
async function tratar(req: Request) {
  const recusa = motivoRecusaDoCron(req);
  if (recusa) return NextResponse.json({ error: "unauthorized", motivo: recusa }, { status: 401 });

  const inicio = Date.now();
  // Prazo global (N06): a Vercel corta em 60 s; deixamos folga pro carimbo e a resposta.
  const prazo = inicio + PRAZO_DO_WORKER_MS;
  const resta = () => prazo - Date.now();
  const etapas: Record<string, EtapaDoWorker> = {};

  // Boleto a vencer: uma leitura por chamada, e a passada do dia sai uma vez só.
  const contas = await avisarContasSeDevido();
  etapas.contas = contas.motivo === "falhou" ? "falha" : "ok";

  // Antes do outbox: o aviso criado aqui já sai na varredura desta chamada.
  const full = await verificarEntradaNoFull().catch((err) => {
    log.error("worker", { mensagem: "entrada no Full falhou", erro: err });
    return null;
  });
  etapas.full = full ? "ok" : "falha";

  // Inbox primeiro: o push que sair do processamento de uma notificação vai
  // pro outbox e é entregue na varredura seguinte, na mesma chamada.
  const inbox = await varrerInbox({ limite: 50, orcamentoMs: Math.min(15_000, Math.max(5_000, resta() - 30_000)) }).catch((err) => {
    log.error("worker", { mensagem: "varredura do inbox falhou", erro: err });
    return null;
  });
  etapas.inbox = inbox === null ? "falha" : inbox.falhas > 0 || inbox.parouPorTempo ? "parcial" : "ok";

  // Marcos (N02): o webhook anotou que o faturamento mudou, ou a reconciliação
  // venceu. Só entra se houver tempo pra consulta de métricas (timeout de 20 s);
  // sem tempo, a anotação fica e a próxima chamada pega.
  let marcos: Awaited<ReturnType<typeof avaliarMarcosSeDevido>> | null = null;
  if (resta() >= 30_000) {
    marcos = await avaliarMarcosSeDevido(origemDoApp(req), req.headers.get("authorization")).catch((err) => {
      log.error("worker", { mensagem: "avaliacao de marcos falhou", erro: err });
      return null;
    });
    etapas.marcos = marcos === null ? "falha"
      : marcos.avaliou && (marcos.resultado == null || marcos.resultado.pendentes.length > 0) ? "parcial" : "ok";
  } else {
    etapas.marcos = "adiada";
  }

  // N11: resumo de rajada que não chegou a ser publicado (processo morto entre
  // o avulso e o resumo) é recriado a partir da janela, antes da varredura.
  const resumos = await reconciliarResumosDeRajada(dependenciasReais(), montarPayloadDoResumo).catch((err) => {
    log.error("worker", { mensagem: "reconciliacao de resumos falhou", erro: err });
    return null;
  });
  etapas.resumos = resumos ? "ok" : "falha";

  const entregas = await varrerEntregasPendentes({ limite: 200, orcamentoMs: Math.max(3_000, resta() - 2_000) }).catch((err) => {
    log.error("worker", { mensagem: "varredura do outbox falhou", erro: err });
    return null;
  });
  etapas.entregas = entregas === null ? "falha" : "ok";

  const estado = estadoDoWorker(etapas);
  const resumo = {
    estado,
    etapas,
    inbox,
    entregas,
    resumos,
    // Só o motivo: o resultado dos marcos tem valores de faturamento.
    marcos: marcos ? { avaliou: marcos.avaliou, motivo: marcos.motivo } : null,
    duracaoMs: Date.now() - inicio,
  };
  await registrarExecucaoDoCron(resumo, "worker", { sucesso: estado === "ok", estado });
  // 200 também em "parcial" e "falha": o corpo diz o que houve, e o cabeçalho
  // x-worker-estado é o que o workflow confere (sem imprimir o corpo, que tem
  // contagens). Só a autorização (acima) responde erro HTTP.
  return NextResponse.json({ ok: estado === "ok", ...resumo }, { headers: { "x-worker-estado": estado } });
}

// Uma vez por empresa quando é o agendador no modo empresa (segundo cliente).
export const GET = porEmpresa(tratar);
export const POST = porEmpresa(tratar);
