import "server-only";
import { getAdminDb } from "@/lib/firebase/admin";
import { log } from "@/lib/log";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getValidMlAccessToken } from "@/lib/ml/getToken";
import { sellerIdAtual } from "@/lib/ml/vendedor";
import { COLECAO_ENVIOS_ML, DOC_DA_SYNC } from "@/lib/ml/envios-full-sync";
import { buildPayload } from "@/lib/ml/notificar-venda";
import { criarEventoEPublicar, especDoPush } from "@/lib/notification-dispatch";
import { situacaoDoEnvio, type EnvioFullML } from "@/lib/domain/envios-full-ml";
import {
  chaveDoProduto, decidirAviso, enviosAAcompanhar, estadoNovo, juntarLeituras,
  type AvisoDeEntrada, type EstadoDoAviso, type OperacaoDeEntrada,
} from "@/lib/domain/entrada-full";

/**
 * O lado do servidor do aviso "o Full começou a dar entrada"
 * (lib/domain/entrada-full.ts).
 *
 * Quem chama: o webhook do ML (os tópicos de estoque e de envio chegam o dia
 * todo, com o computador desligado), a extensão a cada ~20 min, o worker e o
 * cron. Por isso o intervalo mínimo: a maioria das chamadas sai na primeira
 * leitura.
 */

export const COLECAO_AVISOS_ENTRADA = "full_entrada_avisos";
const DOC_DO_CONTROLE = "_controle";
const ML_API = "https://api.mercadolibre.com";
const PAGINAS_MAX = 20;

const diaBR = (ms: number) => new Date(ms - 3 * 3600 * 1000).toISOString().slice(0, 10);

async function reservarVez(intervaloMs: number, agora: number): Promise<boolean> {
  const db = getAdminDb();
  const ref = db.collection(COLECAO_AVISOS_ENTRADA).doc(DOC_DO_CONTROLE);
  return db.runTransaction(async (t) => {
    const em = Number((await t.get(ref)).data()?.em ?? 0);
    if (agora - em < intervaloMs) return false;
    t.set(ref, { em: agora }, { merge: true });
    return true;
  });
}

/** Entradas registradas na API oficial para estes envios. Falha vira lista parcial: o painel segue valendo. */
async function lerOperacoes(token: string, envios: readonly EnvioFullML[], agora: number): Promise<OperacaoDeEntrada[]> {
  const inventarios = [...new Set(envios.flatMap((e) => e.produtos.map((p) => p.inventoryId)).filter(Boolean))];
  if (!inventarios.length) return [];
  const datas = envios.map((e) => Date.parse(e.coletaEm ?? e.recebidoEm ?? "")).filter(Number.isFinite);
  // O ML recusa janela acima de 60 dias.
  const desde = diaBR(Math.max(Math.min(agora, ...datas), agora - 55 * 86400000));
  const ate = diaBR(agora + 2 * 86400000);
  const seller = await sellerIdAtual();
  const alvos = new Set(envios.map((e) => e.id));
  const vistas = new Set<string>();
  const saida: OperacaoDeEntrada[] = [];
  for (let i = 0; i < inventarios.length; i += 20) {
    let scroll: string | null = null;
    for (let pagina = 0; pagina < PAGINAS_MAX; pagina++) {
      const url = `${ML_API}/stock/fulfillment/operations/search?seller_id=${seller}`
        + `&inventory_id=${inventarios.slice(i, i + 20).join(",")}&type=INBOUND_RECEPTION`
        + `&date_from=${desde}&date_to=${ate}&limit=100${scroll ? `&scroll=${encodeURIComponent(scroll)}` : ""}`;
      const r = await fetchML(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
      if (!r?.ok) { log.error("entrada-full", { mensagem: `operações do Full: HTTP ${r?.status ?? "sem resposta"}` }); return saida; }
      const j = (await r.json()) as { results?: Record<string, unknown>[]; paging?: { scroll?: string | null } };
      const linhas = j.results ?? [];
      let ineditas = 0;
      for (const o of linhas) {
        const tipo = String(o.type ?? "");
        const chave = `${String(o.id ?? "")}|${String(o.inventory_id ?? "")}|${String(o.date_created ?? "")}|${tipo}`;
        if (vistas.has(chave)) continue;
        vistas.add(chave);
        ineditas++;
        // O ML ignora filtro que não reconhece: confere o tipo aqui também.
        if (tipo !== "INBOUND_RECEPTION") continue;
        const refs = (o.external_references ?? []) as { type?: string; value?: string }[];
        const inboundId = String(refs.find((x) => x?.type === "inbound_id")?.value ?? "");
        if (!alvos.has(inboundId)) continue;
        const det = (o.detail ?? {}) as { available_quantity?: number; not_available_detail?: { quantity?: number }[] };
        saida.push({
          inboundId,
          inventoryId: String(o.inventory_id ?? ""),
          disponivel: Math.max(Number(det.available_quantity ?? 0), 0),
          retido: (det.not_available_detail ?? []).reduce((s, d) => s + Math.max(Number(d?.quantity ?? 0), 0), 0),
        });
      }
      scroll = j.paging?.scroll ?? null;
      if (linhas.length < 100 || !scroll || !ineditas) break;
    }
  }
  return saida;
}

/** O que está à venda no Full agora, por produto do envio — vira a foto "antes da entrada". */
async function estoqueNoFull(token: string, envio: EnvioFullML): Promise<Record<string, number>> {
  const saida: Record<string, number> = {};
  for (const p of envio.produtos) {
    if (!p.inventoryId) continue;
    const r = await fetchML(`${ML_API}/inventories/${p.inventoryId}/stock/fulfillment`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" }, { maxTentativas: 2 }).catch(() => null);
    if (!r?.ok) continue;
    const j = (await r.json()) as { available_quantity?: number };
    if (typeof j.available_quantity === "number") saida[chaveDoProduto(p)] = j.available_quantity;
  }
  return saida;
}

async function publicar(inboundId: string, aviso: AvisoDeEntrada): Promise<void> {
  await criarEventoEPublicar({
    type: "full_entrada",
    severity: "success",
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
  }, false, { validadeMs: 24 * 3600 * 1000, origem: "entrada-full" }));
}

export type ResultadoDaEntrada = { acompanhados: string[]; avisos: string[]; pulou?: boolean };

export async function verificarEntradaNoFull(opcoes: { intervaloMin?: number } = {}): Promise<ResultadoDaEntrada> {
  const agora = Date.now();
  if (!(await reservarVez((opcoes.intervaloMin ?? 5) * 60000, agora))) return { acompanhados: [], avisos: [], pulou: true };

  const db = getAdminDb();
  const [enviosSnap, estadosSnap] = await Promise.all([
    db.collection(COLECAO_ENVIOS_ML).get(),
    db.collection(COLECAO_AVISOS_ENTRADA).get(),
  ]);
  const envios = enviosSnap.docs.filter((d) => d.id !== DOC_DA_SYNC).map((d) => d.data() as EnvioFullML);
  const estados = new Map(estadosSnap.docs.filter((d) => d.id !== DOC_DO_CONTROLE).map((d) => [d.id, d.data() as EstadoDoAviso]));
  const alvos = enviosAAcompanhar(envios, estados, situacaoDoEnvio, agora);
  if (!alvos.length) return { acompanhados: [], avisos: [] };

  const token = await getValidMlAccessToken().catch(() => null);
  const operacoes = token ? await lerOperacoes(token, alvos, agora) : [];
  const avisos: string[] = [];
  for (const envio of alvos) {
    const leitura = juntarLeituras(envio, operacoes);
    let estado = estados.get(envio.id) ?? estadoNovo(envio.id);
    // A foto "antes" só vale enquanto nada deu entrada.
    if (token && !leitura.recebido && !leitura.disponivel && !Object.keys(estado.estoqueAntes ?? {}).length && envio.produtos.length) {
      estado = { ...estado, estoqueAntes: await estoqueNoFull(token, envio) };
    }
    const r = decidirAviso(leitura, estado, situacaoDoEnvio(envio, agora) === "finalizado", agora);
    try {
      // Publica ANTES de gravar o estado: se falhar, a próxima volta tenta de novo.
      if (r.aviso) { await publicar(envio.id, r.aviso); avisos.push(r.aviso.chave); }
      await db.collection(COLECAO_AVISOS_ENTRADA).doc(envio.id).set({ ...r.estado, conferidoEm: agora, recebido: leitura.recebido, disponivel: leitura.disponivel });
    } catch (err) {
      log.error("entrada-full", { mensagem: "falhou ao avisar", alvo: envio.id, erro: err });
    }
  }
  return { acompanhados: alvos.map((e) => e.id), avisos };
}
