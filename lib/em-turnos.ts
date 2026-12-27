/** Faz `f` em todos, no máximo `n` por vez, e devolve na ordem de entrada. */
export async function emTurnos<T, R>(itens: readonly T[], n: number, f: (i: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let proximo = 0;
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, async () => { while (proximo < itens.length) { const i = proximo++; saida[i] = await f(itens[i]); } }));
  return saida;
}
