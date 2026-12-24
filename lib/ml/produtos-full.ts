import "server-only";
import type { DocumentData, Firestore } from "firebase-admin/firestore";
import { chaveDoGrupo } from "@/lib/domain/grupo-produto";

/**
 * Os produtos do Estoque como o lado do servidor do Full os usa: pra achar o
 * produto de cada linha de envio (pelo MLB do anúncio do Full) e o cadastro
 * "… Agências" do mesmo sabor. Dividido pela leitura dos envios
 * (envios-full-sync.ts) e pela baixa automática (baixa-full-automatica.ts).
 */

export const normMlb = (s: unknown) => {
  const up = String(s ?? "").trim().toUpperCase();
  return up ? (up.startsWith("MLB") ? up : `MLB${up}`) : "";
};

export type ProdutoDoFull = {
  id: string;
  name?: string;
  mlbs: string[];
  grupo?: string;
  canal?: string;
  ativo?: boolean;
  qtdLocal?: number;
  custoMedio?: number;
  custo?: unknown;
};

export function lerProduto(id: string, x: DocumentData | undefined): ProdutoDoFull {
  const d = x ?? {};
  const lista: unknown[] = Array.isArray(d.mlbs) && d.mlbs.length ? d.mlbs : d.mlb ? [d.mlb] : [];
  return {
    id: String(d.id ?? id), name: d.name, mlbs: lista.map(normMlb).filter(Boolean), grupo: d.grupo, canal: d.canal, ativo: d.ativo,
    qtdLocal: d.qtdLocal, custoMedio: d.custoMedio, custo: d.custo,
  };
}

/** Produtos do Estoque com os MLBs normalizados. */
export async function carregarProdutos(db: Firestore): Promise<ProdutoDoFull[]> {
  const snap = await db.collection("estoque").get();
  return snap.docs.map((d) => lerProduto(d.id, d.data()));
}

/**
 * MLB do anúncio do Full → produto do Estoque. O envio traz o MLB do anúncio
 * do Full; um mesmo MLB em dois cadastros ativos é ambíguo e fica de fora
 * (vira "sem cadastro" na tela, em vez de reservar no produto errado).
 */
export function mapaPorMlb(produtos: readonly ProdutoDoFull[]): Map<string, string> {
  const contagem = new Map<string, string[]>();
  for (const p of produtos) {
    if (p.ativo === false) continue;
    for (const m of p.mlbs) contagem.set(m, [...(contagem.get(m) ?? []), p.id]);
  }
  const mapa = new Map<string, string>();
  for (const [m, ids] of contagem) if (ids.length === 1) mapa.set(m, ids[0]);
  return mapa;
}

/** O cadastro "… Agências" do mesmo sabor — a mesma regra de irmaoDeAgencias (components/tabs/estoque/envio-full-agencias.ts). */
export function irmaoDeAgencias(produto: ProdutoDoFull, produtos: readonly ProdutoDoFull[]): ProdutoDoFull | null {
  if (produto.canal === "agencias") return null;
  const chave = chaveDoGrupo(produto as { id: string; grupo?: string });
  if (chave.startsWith("produto:")) return null;
  const irmaos = produtos.filter((p) => p.id !== produto.id && p.ativo !== false && p.canal === "agencias" && chaveDoGrupo(p as { id: string; grupo?: string }) === chave);
  return irmaos.length === 1 ? irmaos[0] : null;
}
