import { NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-auth";
import { getAdminDb } from "@/lib/firebase/admin";
import { buscarRascunho } from "@/lib/anuncio-novo/banco";
import { erro, ok, recusar } from "@/lib/anuncio-novo/resposta";
import { acharPrecoMinimo, MARGEM_MINIMA } from "@/lib/domain/anuncio/preco";
import { CANAIS, lerPreco } from "@/lib/domain/anuncio/rascunho";
import { abrirCustos, FalhaDoPreco } from "@/lib/ml/custos-anuncio";

/**
 * Quanto sobra: POST { id, preco: { venda, tipo, custo? }, minimo?, margem? }.
 *
 * Só leitura; é POST porque o custo não deve ir parar no endereço (e nos
 * registros do servidor). Sem canal marcado, responde os dois, pra comparar.
 * `minimo: true` acha também o menor preço que deixa a margem mínima, ou a `margem` pedida.
 */
export const maxDuration = 60;

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "ver_financeiro" });
  if (gate instanceof NextResponse) return gate;
  const corpo = (await req.json().catch(() => null)) as { id?: unknown; preco?: unknown; minimo?: unknown; margem?: unknown } | null;
  const db = getAdminDb(), r = await buscarRascunho(db, String(corpo?.id ?? ""));
  if (!r) return recusar({ recusa: "nao_existe" });
  const preco = lerPreco(corpo?.preco), quer = corpo?.minimo === true;
  if (!preco && !quer) return erro(400, "preco_invalido", "Escreva o preço de venda.");
  const pedida = Number(corpo?.margem), margem = pedida >= MARGEM_MINIMA && pedida <= 70 ? pedida : MARGEM_MINIMA;
  const canais = r.canais.length ? r.canais : CANAIS;
  const custo = preco?.custo ?? (Number((corpo?.preco as { custo?: unknown } | null)?.custo) || undefined);
  const tipo = (corpo?.preco as { tipo?: unknown } | null)?.tipo === "gold_pro" ? "gold_pro" : "gold_special";
  try {
    const custosEm = await abrirCustos(db, r, { canais, tipo, ...(custo ? { custo } : {}) }, Date.now());
    const custos = preco ? await Promise.all(canais.map((c) => custosEm(c, preco.venda))) : [];
    const minimos = quer ? Object.fromEntries(await Promise.all(canais.map(async (c) => [c, await acharPrecoMinimo(margem, (p) => custosEm(c, p))] as const))) : null;
    return ok({ custos, minimos });
  } catch (e) {
    return erro(502, "preco_falhou", e instanceof FalhaDoPreco ? e.message : "Não consegui calcular agora. Tente de novo.");
  }
}
