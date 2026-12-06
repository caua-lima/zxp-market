#!/usr/bin/env node
/**
 * Auditoria de notificações — inventário e DRY-RUN da ativação (só leitura).
 *
 *   node --env-file=.env.producao scripts/notificacoes-inventario.mjs
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8199 FIREBASE_PROJECT_ID=zxp-ensaio node scripts/notificacoes-inventario.mjs
 *
 * NÃO grava nada. Responde, por empresa (ou na raiz):
 *  - quantas filas de push existem e quantas já venceram (a limpeza vai
 *    transformá-las em lápide, N01);
 *  - quantas entregas estão pendentes/reagendadas e quantas esperam
 *    preferência (N09);
 *  - se o estado dos marcos por período já existe (sem ele, a 1ª avaliação
 *    SEMEIA sem push — nada de comemoração retroativa, N03);
 *  - se a reputação salva é confirmada (sem `confirmado`, a próxima leitura
 *    só grava, sem aviso, N04);
 *  - o último estado do worker (N06/N07).
 *
 * Só contagens e carimbos: nenhum valor de venda, nenhum e-mail.
 */
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const emulador = process.env.FIRESTORE_EMULATOR_HOST;
const projeto = process.env.FIREBASE_PROJECT_ID;
if (emulador) initializeApp({ projectId: projeto ?? "zxp-ensaio" });
else {
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");
  if (!clientEmail || !privateKey || !projeto) {
    console.error("Faltam FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY.");
    process.exit(1);
  }
  initializeApp({ credential: cert({ projectId: projeto, clientEmail, privateKey }) });
}
const db = getFirestore();
const agora = Date.now();
const conta = (q) => q.count().get().then((s) => s.data().count).catch(() => "?");
const quando = (ms) => (typeof ms === "number" && ms > 0 ? `${new Date(ms).toISOString()} (há ${Math.round((agora - ms) / 60000)} min)` : "—");

async function inventario(base, nome) {
  const c = (col) => db.collection(base ? `${base}/${col}` : col);
  const d = (caminho) => db.doc(base ? `${base}/${caminho}` : caminho);
  const [filas, vencidas, lapides, pend, reag, esperaPref, periodos, gatilho, reputacao, worker] = await Promise.all([
    conta(c("notification_outbox")),
    conta(c("notification_outbox").where("expiraEm", "<", agora)),
    conta(c("notification_push_lapides")),
    conta(c("notification_entregas").where("status", "in", ["pending", "leased"])),
    conta(c("notification_entregas").where("status", "==", "retry_scheduled")),
    conta(c("notification_entregas").where("motivoAdiado", "==", "preferencia_indisponivel").where("status", "==", "retry_scheduled")),
    d("marcos_estado/periodos").get().catch(() => null),
    d("marcos_estado/gatilho").get().catch(() => null),
    d("marcos_estado/reputacao").get().catch(() => null),
    d("cron_estado/worker").get().catch(() => null),
  ]);
  const p = periodos?.data();
  const g = gatilho?.data();
  const r = reputacao?.data();
  const w = worker?.data();
  console.log(`\n── ${nome} ──`);
  console.log(`  filas de push: ${filas} (vencidas: ${vencidas}) · lápides: ${lapides}`);
  console.log(`  entregas: pendentes ${pend} · reagendadas ${reag} (esperando preferência: ${esperaPref}; "?" = consulta pede índice composto)`);
  console.log(`  marcos por período: ${p ? `${Object.keys(p.periodos ?? {}).length} períodos, última avaliação ${quando(p.ultimaAvaliacao)}` : "AUSENTE — a 1ª avaliação semeia sem push"}`);
  console.log(`  gatilho de marcos: ${g ? `pendente=${Boolean(g.pendente)} · avaliado ${quando(g.avaliadoEm)}` : "ainda não criado"}`);
  console.log(`  reputação salva: ${r ? (r.confirmado === true ? "confirmada" : "NÃO confirmada — a próxima leitura só grava") : "ausente"}`);
  console.log(`  worker: ${w ? `estado ${w.estado ?? "(carimbo antigo)"} · tentativa ${quando(w.em)} · sucesso ${quando(w.sucessoEm)}` : "nunca rodou"}`);
}

const empresas = await db.collection("tenants").listDocuments();
if (empresas.length === 0) await inventario("", "raiz");
for (const e of empresas) await inventario(`tenants/${e.id}`, `empresa ${e.id}`);
console.log("\nNada foi gravado. Ver docs/notificacoes-operacao.md (Ativação).");
