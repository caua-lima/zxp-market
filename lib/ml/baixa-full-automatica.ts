import "server-only";
import type { DocumentData, Firestore } from "firebase-admin/firestore";
import { recomputarProdutoNoServidor } from "@/lib/firebase/estoque-recompute-admin";
import {
  baixaPeloEnviado, diaDaColeta, idDaBaixa, planejarBaixas,
  type BaixaPendente, type EnvioFullML, type MapaDeProdutos, type MovimentoDaBaixa,
} from "@/lib/domain/envios-full-ml";
import {
  AUTOR_DA_BAIXA, aindaNoAnuncio, avisoDaBaixaAutomatica, avisoDeBaixaParada, planejarLancamentoAutomatico,
  type AvisoDaBaixa, type LinhaDoAviso,
} from "@/lib/domain/baixa-full-automatica";
import { irmaoDeAgencias, lerProduto, type ProdutoDoFull } from "./produtos-full";

/**
 * A BAIXA AUTOMÁTICA DO FULL, o lado que grava (pedido do dono, 24/12/2026).
 *
 * Roda na leitura dos envios (envios-full-sync.ts), depois das reservas e do
 * anúncio: envio que o ML finalizou — ou que já recebeu tudo — ganha a baixa
 * no livro sem ninguém clicar. O que gravar vem de
 * lib/domain/baixa-full-automatica.ts; aqui é ler, gravar, recalcular e avisar.
 *
 * Barato quando não há nada a fazer (o caso de quase toda leitura): uma
 * leitura por produto de envio recente, só o documento da baixa.
 *
 * Seguro contra repetição: o movimento nasce com `create` — se o botão da
 * tela (ou outra leitura) lançou primeiro, o lote é recusado e nada duplica.
 * Baixa que uma pessoa EXCLUIU não volta sozinha (o registro de exclusão da
 * auditoria fica, e é ele que se confere).
 */

/** Por quantos dias depois da coleta a baixa automática ainda confere um envio. */
export const DIAS_DE_CONFERENCIA = 30;

export type ReservaDoEnvio = { productId: string; quantidade: number; inboundId?: string; obs?: string; anuncioJaBaixado?: boolean };

export type Avisador = (aviso: AvisoDaBaixa, severidade: "success" | "warning", inboundId: string) => Promise<void>;

export type ResultadoDaBaixa = { lancadas: string[]; avisos: string[] };

const MOVIMENTOS = "estoque_movimentos";

const ehDuplicado = (err: unknown) => {
  const c = (err as { code?: unknown })?.code;
  return c === 6 || c === "already-exists" || /ALREADY_EXISTS|already exists/i.test(String((err as Error)?.message ?? ""));
};

/** As reservas deste envio pra este produto (a da leitura e a feita à mão com "#id" na observação). */
const reservasDoEnvio = (reservas: readonly ReservaDoEnvio[], b: BaixaPendente) =>
  reservas.filter((r) => r.productId === b.productId && (r.inboundId === b.inboundId || (!r.inboundId && (r.obs ?? "").includes(`#${b.inboundId}`))));

/**
 * O que o livro já baixou dos envios candidatos: o documento da baixa de cada
 * produto (um `getAll`). Só quando a baixa existe e é MENOR que o enviado —
 * uma baixa à mão parcial, de quando o ML ainda recebia — o livro do produto
 * é lido pra somar os complementos.
 */
async function lerBaixasFeitas(db: Firestore, linhas: { inboundId: string; productId: string; alvo: number }[]): Promise<MovimentoDaBaixa[]> {
  if (!linhas.length) return [];
  const col = db.collection(MOVIMENTOS);
  const fotos = await db.getAll(...linhas.map((l) => col.doc(idDaBaixa(l.inboundId, l.productId))));
  const lidos: MovimentoDaBaixa[] = [];
  const livroLido = new Map<string, DocumentData[]>();
  for (const [i, f] of fotos.entries()) {
    if (!f.exists) continue;
    const d = f.data()!;
    lidos.push({ id: f.id, productId: String(d.productId ?? ""), tipo: String(d.tipo ?? ""), quantidade: Number(d.quantidade) || 0 });
    const l = linhas[i];
    if ((Number(d.quantidade) || 0) >= l.alvo) continue;
    if (!livroLido.has(l.productId)) livroLido.set(l.productId, (await col.where("productId", "==", l.productId).get()).docs.map((x) => ({ ...x.data(), id: x.id })));
    const base = idDaBaixa(l.inboundId, l.productId);
    for (const m of livroLido.get(l.productId)!) {
      if (String(m.id).startsWith(`${base}-ate-`)) lidos.push({ id: String(m.id), productId: String(m.productId ?? ""), tipo: String(m.tipo ?? ""), quantidade: Number(m.quantidade) || 0 });
    }
  }
  return lidos;
}

export async function lancarBaixasAutomaticas(e: {
  db: Firestore;
  envios: readonly EnvioFullML[];
  produtos: readonly ProdutoDoFull[];
  porMlb: MapaDeProdutos;
  reservas: readonly ReservaDoEnvio[];
  agora: number;
  avisar: Avisador;
}): Promise<ResultadoDaBaixa> {
  const { db, produtos, porMlb, reservas, agora, avisar } = e;
  const saida: ResultadoDaBaixa = { lancadas: [], avisos: [] };
  const corte = agora - DIAS_DE_CONFERENCIA * 86_400_000;
  const candidatos = e.envios.filter((x) => baixaPeloEnviado(x, agora) && (Date.parse(x.coletaEm ?? "") || 0) >= corte);
  if (!candidatos.length) return saida;

  // O alvo de cada produto (o enviado), pra saber se a baixa lida já cobre tudo.
  const linhas: { inboundId: string; productId: string; alvo: number }[] = [];
  for (const x of candidatos) {
    const porProduto = new Map<string, number>();
    for (const p of x.produtos) {
      const id = porMlb.get(p.itemId);
      if (id) porProduto.set(id, (porProduto.get(id) ?? 0) + p.declarado);
    }
    for (const [productId, alvo] of porProduto) linhas.push({ inboundId: x.id, productId, alvo });
  }
  const feitas = await lerBaixasFeitas(db, linhas);
  const pendentes = planejarBaixas(candidatos, porMlb, feitas, agora).pendentes.filter((p) => p.automatica);
  if (!pendentes.length) return saida;

  const estoque = db.collection("estoque");
  for (const envio of candidatos) {
    const doEnvio = pendentes.filter((p) => p.inboundId === envio.id);
    if (!doEnvio.length) continue;
    const data = diaDaColeta(envio) ?? new Date(agora - 3 * 3600 * 1000).toISOString().slice(0, 10);
    const avisoDoEnvio: LinhaDoAviso[] = [];

    for (const b of doEnvio) {
      try {
        // Uma pessoa excluiu esta baixa: não refaz.
        if ((await db.collection("auditLog").doc(`mov_${b.idLancamento}_excluido`).get()).exists) {
          saida.avisos.push(`#${b.inboundId}: a baixa de ${b.titulo} foi excluída à mão — a automática não refaz; use o botão se precisar`);
          continue;
        }
        const cadastro = produtos.find((p) => p.id === b.productId);
        const fullSnap = await estoque.doc(b.productId).get();
        if (!cadastro || !fullSnap.exists) { saida.avisos.push(`#${b.inboundId}: ${b.titulo} sem cadastro no Estoque`); continue; }
        const full = lerProduto(fullSnap.id, fullSnap.data());
        const doIrmao = irmaoDeAgencias(cadastro, produtos);
        const irmaoSnap = doIrmao ? await estoque.doc(doIrmao.id).get() : null;
        const irmao = irmaoSnap?.exists ? lerProduto(irmaoSnap.id, irmaoSnap.data()) : null;
        const nome = String(full.name ?? b.titulo);

        const plano = planejarLancamentoAutomatico({ baixa: b, data, full, irmao, agora });
        if (!plano.ok) {
          const aviso = avisoDeBaixaParada(b.inboundId, b.productId, String((irmao ?? full).name ?? nome), plano.codigo, plano.motivo);
          saida.avisos.push(`#${b.inboundId}: baixa automática parada — ${plano.motivo}`);
          await avisar(aviso, "warning", b.inboundId).catch(() => {});
          continue;
        }

        const lote = db.batch();
        for (const m of plano.lancamento.movimentos) {
          lote.create(db.collection(MOVIMENTOS).doc(m.id), { ...m, revisao: 1, createdBy: AUTOR_DA_BAIXA, createdAt: agora });
        }
        for (const r of plano.lancamento.auditoria) lote.set(db.collection("auditLog").doc(r.id), r);
        try {
          await lote.commit();
        } catch (err) {
          // O botão da tela (ou outra leitura) lançou primeiro: já está feito.
          if (ehDuplicado(err)) continue;
          throw err;
        }

        // Os dois cadastros mudaram: refaz quantidade e custo do livro (o par divide o custo e é gravado junto).
        try {
          const gravados = await recomputarProdutoNoServidor(db, full.id);
          if (irmao && !gravados.includes(irmao.id)) await recomputarProdutoNoServidor(db, irmao.id);
        } catch {
          for (const id of [full.id, irmao?.id].filter((x): x is string => !!x)) {
            await estoque.doc(id).update({ custoDesatualizado: true }).catch(() => {});
          }
          saida.avisos.push(`#${b.inboundId}: baixa de ${nome} lançada, mas o recálculo do estoque falhou — abra o produto pra refazer`);
        }

        const noAnuncio = irmao ? aindaNoAnuncio(plano.lancamento.trazido, reservasDoEnvio(reservas, b)) : 0;
        avisoDoEnvio.push({
          idLancamento: b.idLancamento, nome, quantidade: b.falta, enviado: b.enviado, recebido: b.recebido,
          complemento: b.baixado > 0, noAnuncio, nomeDoAnuncio: irmao?.name,
        });
        saida.lancadas.push(`#${b.inboundId}: ${b.baixado > 0 ? "+" : ""}${b.falta} ${nome}`);
        if (noAnuncio > 0) saida.avisos.push(`#${b.inboundId}: confira no ML o anúncio de ${irmao?.name ?? nome} — pode ainda ter ${noAnuncio} un dessas`);
      } catch (err) {
        saida.avisos.push(`#${b.inboundId}: baixa automática de ${b.titulo} falhou (${String((err as Error)?.message ?? err).slice(0, 120)})`);
      }
    }
    if (avisoDoEnvio.length) await avisar(avisoDaBaixaAutomatica(envio.id, data, avisoDoEnvio), "success", envio.id).catch(() => {});
  }
  return saida;
}
