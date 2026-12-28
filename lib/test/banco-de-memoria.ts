import type { Firestore } from "firebase-admin/firestore";

/**
 * Um Firestore de mentira, em memória, com VÁRIAS coleções: doc
 * (get/set/create/update/delete), where "==", ">=" e "<=", orderBy, limit, select, getAll,
 * lote (create recusa documento existente, como o de verdade; set; delete) e
 * transação. `update` entende caminho com ponto em qualquer fundura e as
 * operações de campo (somar, juntar em lista, tirar da lista, apagar). Conta
 * as leituras, pra o teste provar que a leitura não ficou cara.
 *
 * Serve pra testar a REGRA em qualquer máquina; regras de segurança e
 * concorrência de verdade são assunto do emulador.
 */
export type Doc = Record<string, unknown>;

/** Operações de campo do SDK (FieldValue.increment e companhia), pelo nome que elas mesmas dão. */
function aplicarOperacao(antes: unknown, v: unknown): { apagar: true } | { valor: unknown } {
  const op = (v as { methodName?: string } | null)?.methodName;
  const lista = Array.isArray(antes) ? antes : [];
  const mesmo = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (op === "FieldValue.delete") return { apagar: true };
  if (op === "FieldValue.increment") return { valor: Number(antes ?? 0) + (v as { operand: number }).operand };
  if (op === "FieldValue.arrayUnion") return { valor: [...lista, ...(v as { elements: unknown[] }).elements.filter((e) => !lista.some((x) => mesmo(x, e)))] };
  if (op === "FieldValue.arrayRemove") return { valor: lista.filter((x) => !(v as { elements: unknown[] }).elements.some((e) => mesmo(x, e))) };
  // Bytes do Node não sobrevivem ao structuredClone como Buffer: copia à parte.
  return { valor: Buffer.isBuffer(v) ? Buffer.from(v) : structuredClone(v) };
}

const clonar = (d: Doc): Doc => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Buffer.isBuffer(v) ? Buffer.from(v) : structuredClone(v)]));

type Comparacao = "==" | ">=" | "<=";
/** Faixa só casa valores do mesmo tipo, como no Firestore. */
const passa = (a: unknown, op: Comparacao, b: unknown): boolean =>
  op === "==" ? a === b : typeof a === typeof b && (op === ">=" ? (a as string) >= (b as string) : (a as string) <= (b as string));

export function bancoDeMemoria(inicial: Record<string, Record<string, Doc>>) {
  const colecoes = new Map<string, Map<string, Doc>>();
  for (const [c, docs] of Object.entries(structuredClone(inicial))) colecoes.set(c, new Map(Object.entries(docs)));
  const col = (c: string) => { if (!colecoes.has(c)) colecoes.set(c, new Map()); return colecoes.get(c)!; };
  let leituras = 0;
  const temIndefinido = (v: unknown): boolean => v === undefined || (Boolean(v) && typeof v === "object" && !Buffer.isBuffer(v) && !(v as { methodName?: string }).methodName && Object.values(v as Doc).some(temIndefinido));
  const semIndefinido = (d: Doc) => { if (temIndefinido(d)) throw new Error("undefined não é valor do Firestore"); };
  const gravar = (c: string, id: string, d: Doc, merge?: boolean) => {
    semIndefinido(d);
    const antes = merge ? col(c).get(id) ?? {} : {};
    const novo: Doc = { ...antes };
    for (const [k, v] of Object.entries(d)) { const r = aplicarOperacao(antes[k], v); if ("apagar" in r) delete novo[k]; else novo[k] = r.valor; }
    col(c).set(id, novo);
  };
  const criar = (c: string, id: string, d: Doc) => { if (col(c).has(id)) throw Object.assign(new Error("ALREADY_EXISTS"), { code: 6 }); gravar(c, id, d); };
  const ref = (c: string, id: string) => ({
    id, c,
    get: async () => foto(c, id),
    set: async (d: Doc, o?: { merge?: boolean }) => gravar(c, id, d, o?.merge),
    create: async (d: Doc) => criar(c, id, d),
    update: async (p: Doc) => aplicarUpdate(c, id, p),
    delete: async () => void col(c).delete(id),
  });
  const foto = (c: string, id: string) => {
    leituras++;
    const d = col(c).get(id);
    return { id, exists: !!d, data: () => (d ? clonar(d) : undefined), get: (campo: string) => (d ? clonar(d)[campo] : undefined), ref: ref(c, id) };
  };
  const aplicarUpdate = (c: string, id: string, p: Doc) => {
    const d = col(c).get(id);
    if (!d) throw new Error("documento não existe");
    semIndefinido(p);
    for (const [k, v] of Object.entries(p)) {
      const partes = k.split("."), folha = partes.pop()!;
      let alvo = d;
      for (const parte of partes) { alvo[parte] = { ...((alvo[parte] as Doc) ?? {}) }; alvo = alvo[parte] as Doc; }
      const r = aplicarOperacao(alvo[folha], v);
      if ("apagar" in r) delete alvo[folha]; else alvo[folha] = r.valor;
    }
  };
  type Pedido = { filtros: [string, Comparacao, unknown][]; ordem?: [string, "asc" | "desc"]; teto?: number };
  const consulta = (c: string, q: Pedido): unknown => ({
    where: (campo: string, op: Comparacao, valor: unknown) => consulta(c, { ...q, filtros: [...q.filtros, [campo, op, valor]] }),
    orderBy: (campo: string, sentido: "asc" | "desc" = "asc") => consulta(c, { ...q, ordem: [campo, sentido] }),
    limit: (teto: number) => consulta(c, { ...q, teto }),
    select: () => consulta(c, q),
    get: async () => {
      let achados = [...col(c)].filter(([, d]) => q.filtros.every(([k, op, v]) => passa(d[k], op, v)));
      if (q.ordem) { const [campo, sentido] = q.ordem; achados = achados.sort(([, a], [, b]) => (Number(a[campo]) - Number(b[campo])) * (sentido === "desc" ? -1 : 1)); }
      const docs = achados.slice(0, q.teto).map(([id]) => foto(c, id));
      return { docs, size: docs.length, empty: !docs.length };
    },
  });
  const db = {
    collection: (c: string) => ({ doc: (id: string) => ref(c, id), ...(consulta(c, { filtros: [] }) as object) }),
    getAll: async (...refs: { c: string; id: string }[]) => refs.map((r) => foto(r.c, r.id)),
    batch: () => {
      const ops: (() => void)[] = [];
      const checagens: (() => void)[] = [];
      return {
        create: (r: { c: string; id: string }, d: Doc) => {
          semIndefinido(d);
          checagens.push(() => { if (col(r.c).has(r.id)) throw Object.assign(new Error("ALREADY_EXISTS"), { code: 6 }); });
          ops.push(() => gravar(r.c, r.id, d));
        },
        set: (r: { c: string; id: string }, d: Doc) => { semIndefinido(d); ops.push(() => gravar(r.c, r.id, d)); },
        delete: (r: { c: string; id: string }) => { ops.push(() => void col(r.c).delete(r.id)); },
        commit: async () => { checagens.forEach((f) => f()); ops.forEach((f) => f()); },
      };
    },
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const escritas: (() => void)[] = [];
      const tx = {
        get: async (r: { c: string; id: string }) => foto(r.c, r.id),
        update: (r: { c: string; id: string }, p: Doc) => { escritas.push(() => aplicarUpdate(r.c, r.id, p)); },
        set: (r: { c: string; id: string }, d: Doc) => { semIndefinido(d); escritas.push(() => gravar(r.c, r.id, d)); },
        delete: (r: { c: string; id: string }) => { escritas.push(() => void col(r.c).delete(r.id)); },
      };
      const out = await fn(tx);
      escritas.forEach((f) => f());
      return out;
    },
  } as unknown as Firestore;
  return { db, col, leituras: () => leituras };
}

