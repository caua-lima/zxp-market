import type { Firestore } from "firebase-admin/firestore";

/**
 * Um Firestore de mentira, em memória, com VÁRIAS coleções — o que a baixa
 * automática do Full e a vigia concluída usam: doc (get/update/delete),
 * where "==", getAll, lote (create recusa documento existente, como o de
 * verdade; set) e transação. Conta as leituras, pra o teste provar que a
 * leitura dos envios não ficou cara.
 *
 * Serve pra testar a REGRA em qualquer máquina; regras de segurança e
 * concorrência de verdade são assunto do emulador.
 */
export type Doc = Record<string, unknown>;

export function bancoDeMemoria(inicial: Record<string, Record<string, Doc>>) {
  const colecoes = new Map<string, Map<string, Doc>>();
  for (const [c, docs] of Object.entries(structuredClone(inicial))) colecoes.set(c, new Map(Object.entries(docs)));
  const col = (c: string) => { if (!colecoes.has(c)) colecoes.set(c, new Map()); return colecoes.get(c)!; };
  let leituras = 0;
  const semIndefinido = (d: Doc) => { if (Object.values(d).includes(undefined)) throw new Error("undefined não é valor do Firestore"); };
  const ref = (c: string, id: string) => ({
    id, c,
    get: async () => foto(c, id),
    update: async (p: Doc) => aplicarUpdate(c, id, p),
    delete: async () => void col(c).delete(id),
  });
  const foto = (c: string, id: string) => {
    leituras++;
    const d = col(c).get(id);
    return { id, exists: !!d, data: () => (d ? structuredClone(d) : undefined), ref: ref(c, id) };
  };
  const aplicarUpdate = (c: string, id: string, p: Doc) => {
    const d = col(c).get(id);
    if (!d) throw new Error("documento não existe");
    semIndefinido(p);
    for (const [k, v] of Object.entries(p)) {
      if (k.includes(".")) {
        const [a, b] = k.split(".");
        d[a] = { ...((d[a] as Doc) ?? {}), [b]: structuredClone(v) };
      } else d[k] = structuredClone(v);
    }
  };
  const consulta = (c: string, filtros: [string, unknown][]) => ({
    where: (campo: string, _op: "==", valor: unknown) => consulta(c, [...filtros, [campo, valor]]),
    get: async () => ({
      docs: [...col(c)].filter(([, d]) => filtros.every(([k, v]) => d[k] === v)).map(([id]) => foto(c, id)),
    }),
  });
  const db = {
    collection: (c: string) => ({ doc: (id: string) => ref(c, id), ...consulta(c, []) }),
    getAll: async (...refs: { c: string; id: string }[]) => refs.map((r) => foto(r.c, r.id)),
    batch: () => {
      const ops: (() => void)[] = [];
      const checagens: (() => void)[] = [];
      return {
        create: (r: { c: string; id: string }, d: Doc) => {
          semIndefinido(d);
          checagens.push(() => { if (col(r.c).has(r.id)) throw Object.assign(new Error("ALREADY_EXISTS"), { code: 6 }); });
          ops.push(() => col(r.c).set(r.id, structuredClone(d)));
        },
        set: (r: { c: string; id: string }, d: Doc) => { semIndefinido(d); ops.push(() => col(r.c).set(r.id, structuredClone(d))); },
        commit: async () => { checagens.forEach((f) => f()); ops.forEach((f) => f()); },
      };
    },
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const escritas: (() => void)[] = [];
      const tx = {
        get: async (r: { c: string; id: string }) => foto(r.c, r.id),
        update: (r: { c: string; id: string }, p: Doc) => { escritas.push(() => aplicarUpdate(r.c, r.id, p)); },
      };
      const out = await fn(tx);
      escritas.forEach((f) => f());
      return out;
    },
  } as unknown as Firestore;
  return { db, col, leituras: () => leituras };
}

