import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { buildPayload } from "@/lib/ml/notificar-venda";
import { conclusaoDaVigia } from "@/lib/domain/agenda-full";
import type { AvisoDaBaixa } from "@/lib/domain/baixa-full-automatica";
import {
  custoAGravar, diaDaColeta, enviosParaDetalhar, lerDetalheDoEnvio, lerEnvioDaLista, mesclarEnvio,
  planejarReservas, planejarTravamento, situacaoDoEnvio,
  type EnvioFullML, type ReservaExistente,
} from "@/lib/domain/envios-full-ml";
import { lancarBaixasAutomaticas } from "@/lib/ml/baixa-full-automatica";
import { carregarProdutos, irmaoDeAgencias, mapaPorMlb, type ProdutoDoFull } from "@/lib/ml/produtos-full";
import { concluirVigiasAgendadas } from "@/lib/ml/vigias-concluidas";

/**
 * O lado do servidor da sincronização dos envios pro Full.
 *
 * A extensão do Chrome lê o painel do ML (com o login do vendedor) e manda os
 * objetos crus; aqui eles viram documentos em `full_envios_ml`, e daí:
 *
 *  1. custo da coleta em `full_remessas` (o mesmo lugar do custo digitado,
 *     que a DRE já lê) — estimado até o ML cobrar, depois o cobrado;
 *  2. reservas em `full_envios_agendados` (o "−220 pro Full · qua 25/11"),
 *     uma por produto, seguindo o que o ML diz;
 *  3. passou o prazo de editar → o anúncio de agência desce a quantidade
 *     reservada, e a reserva fica marcada "já fora do anúncio";
 *  4. o ML finalizou o envio (ou recebeu tudo) → a BAIXA do livro sai
 *     sozinha, pelo enviado (baixa-full-automatica.ts, desde 24/12/2026 —
 *     antes era um clique na tela, que continua lá pro que a automática não
 *     cobre);
 *  5. a vigia de data de um envio que foi agendado (até o dia limite) é
 *     concluída — conseguiu a vaga, não há mais o que vigiar.
 */

export const COLECAO_ENVIOS_ML = "full_envios_ml";
export const DOC_DA_SYNC = "_sync";
const COLECAO_RESERVAS = "full_envios_agendados";
const COLECAO_REMESSAS = "full_remessas";
const ML_API = "https://api.mercadolibre.com";

const hojeBR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

/** O mapa MLB → produto que a sincronização usa — exposto pra tela usar o mesmo. */
export async function mapaDeProdutosDoEstoque(): Promise<Map<string, string>> {
  return mapaPorMlb(await carregarProdutos(getAdminDb()));
}

/**
 * Desce `quantidade` do anúncio de agência do sabor no ML. Só com UM anúncio
 * de agência (não chuta de qual tirar); relê e confere; deixa trilha no
 * auditLog. Devolve o texto do que aconteceu.
 */
async function baixarAnuncioDeAgencias(
  irmao: ProdutoDoFull, quantidade: number, motivo: string,
): Promise<{ ok: boolean; texto: string }> {
  const token = await getValidMlAccessToken().catch(() => null);
  if (!token) return { ok: false, texto: "sem token do ML" };
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  const lidos: { mlb: string; available: number }[] = [];
  for (const mlb of irmao.mlbs) {
    const r = await fetchML(`${ML_API}/items/${mlb}?attributes=id,available_quantity,shipping,variations,status`, { headers, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
    if (!r || !r.ok) continue;
    const j = (await r.json()) as { available_quantity?: number; shipping?: { logistic_type?: string }; variations?: unknown[] };
    if (j.shipping?.logistic_type === "fulfillment") continue;
    if (Array.isArray(j.variations) && j.variations.length) return { ok: false, texto: `${irmao.name}: anúncio com variações — tire ${quantidade} un à mão` };
    lidos.push({ mlb, available: Number(j.available_quantity ?? 0) });
  }
  if (lidos.length !== 1) return { ok: false, texto: `${irmao.name}: ${lidos.length} anúncios de agência — tire ${quantidade} un à mão` };
  const [{ mlb, available }] = lidos;
  const novo = Math.max(available - quantidade, 0);
  const put = await fetchML(`${ML_API}/items/${mlb}`, {
    method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ available_quantity: novo }), cache: "no-store",
  }, { maxTentativas: 1 }).catch(() => null);
  if (!put || !put.ok) return { ok: false, texto: `${irmao.name}: o ML recusou baixar ${available} → ${novo}` };
  await getAdminDb().collection("auditLog").doc(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).set({
    acao: "editar", entidade: "anuncio", entidadeId: mlb, entidadeLabel: String(irmao.name ?? "").slice(0, 80),
    detalhe: `estoque no ML: ${available} → ${novo} (${motivo})`, por: "ml-sync", em: Date.now(),
  }).catch(() => {});
  return { ok: true, texto: `${irmao.name}: ${available} → ${novo}` };
}

export type ResultadoDaSync = {
  envios: number;
  detalhar: string[];
  reservas: { criadas: number; atualizadas: number; encerradas: number };
  semCadastro: { inboundId: string; itemId: string; sku: string }[];
  custos: number;
  anuncios: string[];
  /** Baixas que a leitura lançou sozinha ("#84644748: 180 Menta Stronger"). */
  baixas: string[];
  /** Vigias de data concluídas: o envio foi agendado. */
  vigiasConcluidas: string[];
  avisos: string[];
};

/** Recebe a leitura da extensão (lista e/ou detalhes) e aplica tudo. */
export async function sincronizarEnvios(entrada: { lista?: unknown[]; detalhes?: unknown[]; versao?: string }): Promise<ResultadoDaSync> {
  const db = getAdminDb();
  const agora = Date.now();
  const col = db.collection(COLECAO_ENVIOS_ML);
  const avisos: string[] = [];

  // ── 1. Guarda o que veio, mesclando com o que já estava ──
  const atuais = new Map<string, EnvioFullML>();
  const snap = await col.get();
  for (const d of snap.docs) if (d.id !== DOC_DA_SYNC) atuais.set(d.id, d.data() as EnvioFullML);

  const daLista = (entrada.lista ?? []).slice(0, 300).map(lerEnvioDaLista).filter((e): e is EnvioFullML => !!e);
  const doDetalhe = (entrada.detalhes ?? []).slice(0, 40).map(lerDetalheDoEnvio).filter((e): e is EnvioFullML => !!e);
  const tocados = new Set<string>();
  for (const l of daLista) {
    const antes = atuais.get(l.id);
    // A lista não traz produtos: guarda os do detalhe já lido.
    const novo = antes?.detalheLido ? mesclarEnvio(l, antes)! : { ...l, custo: l.custo ?? antes?.custo ?? null };
    atuais.set(l.id, novo);
    tocados.add(l.id);
  }
  for (const d of doDetalhe) {
    const antes = atuais.get(d.id) ?? null;
    atuais.set(d.id, mesclarEnvio(antes, d)!);
    tocados.add(d.id);
  }
  const lote = db.batch();
  for (const id of tocados) lote.set(col.doc(id), { ...atuais.get(id), lidoEm: agora }, { merge: false });
  lote.set(col.doc(DOC_DA_SYNC), {
    em: agora, versao: String(entrada.versao ?? ""),
    ...(daLista.length ? { listaEm: agora, listaQtd: daLista.length } : {}),
    ...(doDetalhe.length ? { detalheEm: agora } : {}),
  }, { merge: true });
  await lote.commit();

  const envios = [...atuais.values()];

  // ── 2. Custo da coleta ──
  let custos = 0;
  for (const id of tocados) {
    const e = atuais.get(id)!;
    const ref = db.collection(COLECAO_REMESSAS).doc(id);
    const atual = (await ref.get()).data() as { custoManual?: number | null; custoInformadoPor?: string | null } | undefined;
    const g = custoAGravar(e, atual ?? null);
    if (!g) continue;
    const dia = diaDaColeta(e);
    await ref.set({
      remessa: id, custoManual: g.valor, custoInformadoPor: g.origem, custoInformadoEm: agora,
      ...(dia ? { data: dia } : {}),
      ...(e.recebido > 0 ? { recebido: e.recebido } : {}),
    }, { merge: true });
    custos++;
  }

  // ── 3. Reservas ──
  const produtos = await carregarProdutos(db);
  const porMlb = mapaPorMlb(produtos);
  const resSnap = await db.collection(COLECAO_RESERVAS).get();
  const reservas: ReservaExistente[] = resSnap.docs.map((d) => ({ ...(d.data() as ReservaExistente), id: d.id }));
  const { acoes, semCadastro } = planejarReservas(envios, porMlb, reservas, agora);
  const contagem = { criadas: 0, atualizadas: 0, encerradas: 0 };
  for (const a of acoes) {
    if (a.tipo === "criar") {
      const ref = db.collection(COLECAO_RESERVAS).doc(`ml-${a.inboundId}-${a.productId}`);
      const doc = {
        id: ref.id, productId: a.productId, quantidade: a.quantidade, data: a.data,
        criadoEm: hojeBR(), status: "agendado", inboundId: a.inboundId,
        obs: `Coleta Full #${a.inboundId} (lida do Mercado Livre)`,
        createdBy: "ml-sync", createdAt: agora,
      };
      await ref.set(doc);
      reservas.push(doc as ReservaExistente);
      contagem.criadas++;
    } else if (a.tipo === "atualizar") {
      await db.collection(COLECAO_RESERVAS).doc(a.id).update({ quantidade: a.quantidade, data: a.data, inboundId: a.inboundId, updatedBy: "ml-sync", updatedAt: agora });
      const r = reservas.find((x) => x.id === a.id);
      if (r) Object.assign(r, { quantidade: a.quantidade, data: a.data, inboundId: a.inboundId });
      contagem.atualizadas++;
    } else {
      await db.collection(COLECAO_RESERVAS).doc(a.id).update({ status: a.status, updatedBy: "ml-sync", updatedAt: agora });
      contagem.encerradas++;
    }
  }

  // ── 4. Passou o prazo de editar: o anúncio de agência desce ──
  const anuncios: string[] = [];
  for (const t of planejarTravamento(envios, reservas, agora)) {
    const produto = produtos.find((p) => p.id === t.productId);
    const irmao = produto ? irmaoDeAgencias(produto, produtos) : null;
    if (!irmao) { avisos.push(`#${t.inboundId}: ${produto?.name ?? t.productId} sem cadastro de Agências — tire ${t.quantidade} un do anúncio à mão`); continue; }
    const r = await baixarAnuncioDeAgencias(irmao, t.quantidade, `coleta Full #${t.inboundId} travou: ${t.quantidade} un vão pro Full`);
    if (r.ok) {
      await db.collection(COLECAO_RESERVAS).doc(t.reservaId).update({ anuncioJaBaixado: true, anuncioBaixadoEm: agora, anuncioBaixadoPor: "ml-sync" });
      const reserva = reservas.find((x) => x.id === t.reservaId);
      if (reserva) reserva.anuncioJaBaixado = true;
      anuncios.push(r.texto);
    } else {
      avisos.push(`#${t.inboundId}: ${r.texto}`);
    }
  }

  // ── 5. O ML finalizou (ou recebeu tudo): a baixa do livro sai sozinha ──
  const baixa = await lancarBaixasAutomaticas({ db, envios, produtos, porMlb, reservas, agora, avisar: avisarDaBaixa })
    .catch((err) => ({ lancadas: [] as string[], avisos: [`baixa automática falhou (${String((err as Error)?.message ?? err).slice(0, 120)})`] }));
  avisos.push(...baixa.avisos);

  // ── 6. Vigia de data de envio já agendado: concluída ──
  const vigiasConcluidas = await concluirVigiasAgendadas(db, envios, agora).catch(() => [] as string[]);

  const resultado: ResultadoDaSync = {
    envios: tocados.size, detalhar: enviosParaDetalhar(envios, agora),
    reservas: contagem, semCadastro, custos, anuncios, baixas: baixa.lancadas, vigiasConcluidas, avisos,
  };
  await col.doc(DOC_DA_SYNC).set({ ultimoResultado: { ...resultado, em: agora } }, { merge: true });
  return resultado;
}

/** Os ids que a extensão deve abrir no detalhe (sem ela mandar nada antes). */
export async function idsParaDetalhar(): Promise<string[]> {
  const snap = await getAdminDb().collection(COLECAO_ENVIOS_ML).get();
  const envios = snap.docs.filter((d) => d.id !== DOC_DA_SYNC).map((d) => d.data() as EnvioFullML);
  return enviosParaDetalhar(envios, Date.now());
}

export { situacaoDoEnvio };

/**
 * A notificação da baixa automática: o mesmo tipo e caminho do "Full começou
 * a processar o envio" (lib/ml/entrada-full.ts) — é a mesma história, a
 * entrada do estoque no Full, e a mesma preferência de aviso vale pras duas.
 * A chave é por lançamento: repetir a leitura não avisa de novo.
 */
async function avisarDaBaixa(aviso: AvisoDaBaixa, severidade: "success" | "warning", inboundId: string): Promise<void> {
  await criarEventoEPublicar({
    type: "full_entrada",
    severity: severidade,
    entityType: "system",
    entityId: inboundId,
    dedupeKey: aviso.chave,
    title: aviso.titulo,
    body: aviso.corpo,
    financialState: "confirmed",
    deepLink: "/?tab=full",
  }, especDoPush(aviso.chave, "full_entrada", {
    ...buildPayload(aviso.chave, "full_entrada", aviso.titulo, aviso.corpo, { orderId: "", tag: aviso.chave }),
    deepLink: "/?tab=full",
  }, false, { validadeMs: 24 * 3600 * 1000, origem: "baixa-full" }));
}

/**
 * O envio já tem coleta marcada até o limite? Devolve o dia — a vigia não
 * precisa ligar —, ou null. Lido do que a extensão trouxe da Gestão de envios.
 */
export async function jaAgendadoAteOLimite(inboundId: string, limite: string): Promise<string | null> {
  const s = await getAdminDb().collection(COLECAO_ENVIOS_ML).doc(inboundId).get();
  if (!s.exists) return null;
  const e = s.data() as EnvioFullML;
  return conclusaoDaVigia(limite, situacaoDoEnvio(e, Date.now()), diaDaColeta(e));
}
