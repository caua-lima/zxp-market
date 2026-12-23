import { FieldValue, type Firestore } from "firebase-admin/firestore";

/**
 * Um Firestore de mentira, em memória, só com o que a ponte usa: doc, where
 * (== e in), limit, getAll e transação. Serve pra testar a REGRA (o que muda, o
 * que é recusado) em qualquer máquina; as regras de segurança e a concorrência
 * de verdade continuam sendo assunto do emulador.
 */
type Doc = Record<string, unknown>;

export function firestoreDeMemoria(inicial: Record<string, Doc> = {}) {
  const docs = new Map<string, Doc>(Object.entries(structuredClone(inicial)));
  let leituras = 0;
  const foto = (id: string) => {
    leituras++;
    const d = docs.get(id);
    return { id, exists: !!d, data: () => (d ? structuredClone(d) : undefined) };
  };
  const ref = (id: string) => ({ id });
  const consulta = (filtros: ((d: Doc) => boolean)[], teto = Infinity) => ({
    where: (campo: string, op: string, valor: unknown) =>
      consulta([...filtros, (d) => (op === "in" ? (valor as unknown[]).includes(d[campo]) : d[campo] === valor)], teto),
    limit: (n: number) => consulta(filtros, n),
    get: async () => ({
      docs: [...docs].filter(([, d]) => filtros.every((f) => f(d))).slice(0, teto).map(([id]) => foto(id)),
    }),
  });
  const tx = {
    get: async (r: { id: string }) => foto(r.id),
    set: (r: { id: string }, d: Doc) => {
      // O de verdade recusa `undefined`: aqui também, senão o teste passaria e a produção não.
      if (Object.values(d).includes(undefined)) throw new Error("undefined não é valor do Firestore");
      docs.set(r.id, structuredClone(d));
    },
    update: (r: { id: string }, p: Doc) => {
      const d = docs.get(r.id);
      if (!d) throw new Error("documento não existe");
      for (const [k, v] of Object.entries(p)) {
        if (v === undefined) throw new Error("undefined não é valor do Firestore");
        if (v instanceof FieldValue) delete d[k];
        else d[k] = structuredClone(v);
      }
    },
    delete: (r: { id: string }) => void docs.delete(r.id),
  };
  const db = {
    collection: () => ({ doc: ref, ...consulta([]) }),
    getAll: async (...refs: { id: string }[]) => refs.map((r) => foto(r.id)),
    runTransaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as Firestore;
  return { db, docs, leituras: () => leituras };
}
