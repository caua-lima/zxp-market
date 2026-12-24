import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import type { CustoFaixa, EstoqueMovimento } from "@/lib/domain/types";
import { custoInicialDoGrupo, membrosDoCusto, reconstruirCustoDoGrupo, type ProdutoDoCusto } from "@/lib/domain/custo-grupo";

/**
 * O recálculo do produto — `qtdLocal`, custo médio e faixas, refeitos do
 * livro — feito pelo SERVIDOR. É a conta de lib/firebase/estoque-recompute.ts
 * (a do app) com o SDK Admin: existe pra a baixa automática do Full
 * (lib/ml/baixa-full-automatica.ts), que lança no livro sem ninguém com a
 * tela aberta.
 *
 * Mesma trava de concorrência (`estoqueVersao`): lê a versão, varre o livro e
 * só grava se ninguém gravou no meio — senão refaz. Um recálculo do app e um
 * daqui no mesmo produto, ao mesmo tempo, não se sobrescrevem.
 *
 * O par Full + "… Agências" do sabor divide o custo (custo-grupo.ts): os dois
 * são lidos e gravados juntos. Devolve os ids que foram gravados.
 */
const MAX_TENTATIVAS = 20;

type ProdutoLido = ProdutoDoCusto & { custoMedioFaixas?: CustoFaixa[]; estoqueVersao?: number };

class ConflitoDeVersao extends Error {
  constructor() { super("estoqueVersao mudou durante o recálculo"); }
}

export async function recomputarProdutoNoServidor(db: Firestore, productId: string): Promise<string[]> {
  const produtos = db.collection("estoque");
  const livro = db.collection("estoque_movimentos");
  for (let tentativa = 1; tentativa <= MAX_TENTATIVAS; tentativa++) {
    const antes = await produtos.doc(productId).get();
    const prod = { id: productId, ...(antes.data() as Omit<ProdutoLido, "id"> | undefined) } as ProdutoLido;

    const grupo = String(prod.grupo ?? "").trim();
    const candidatos: ProdutoLido[] = grupo
      ? (await produtos.where("grupo", "==", grupo).get()).docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProdutoLido, "id">) }))
      : [];
    const membros = membrosDoCusto(prod, candidatos.some((c) => c.id === productId) ? candidatos : [prod, ...candidatos]);
    const versoes = new Map(membros.map((m) => [m.id, Number((m.id === productId ? prod : m).estoqueVersao ?? 0)]));

    const movsPorMembro = new Map<string, EstoqueMovimento[]>();
    for (const m of membros) {
      const snap = await livro.where("productId", "==", m.id).get();
      movsPorMembro.set(m.id, snap.docs.map((d) => d.data() as EstoqueMovimento));
    }
    // O ponto de partida é o `custo` manual do cadastro (no par, o do Full) — nunca o custoMedio derivado.
    const { custoMedio, faixas, qtdLocal } = reconstruirCustoDoGrupo(movsPorMembro, custoInicialDoGrupo(membros));

    try {
      await db.runTransaction(async (tx) => {
        const refs = membros.map((m) => produtos.doc(m.id));
        const atuais = await Promise.all(refs.map((r) => tx.get(r)));
        atuais.forEach((a, i) => {
          if (Number(a.data()?.estoqueVersao ?? 0) !== versoes.get(membros[i].id)) throw new ConflitoDeVersao();
        });
        refs.forEach((r, i) => {
          tx.update(r, {
            qtdLocal: qtdLocal.get(membros[i].id) ?? 0,
            custoMedio,
            custoMedioFaixas: faixas,
            estoqueVersao: (versoes.get(membros[i].id) ?? 0) + 1,
            custoDesatualizado: false,
          });
        });
      });
      return membros.map((m) => m.id);
    } catch (err) {
      if (err instanceof ConflitoDeVersao && tentativa < MAX_TENTATIVAS) continue;
      throw err;
    }
  }
  throw new Error(`recomputarProdutoNoServidor: ${MAX_TENTATIVAS} tentativas concorrentes sem sucesso para ${productId}`);
}
