/**
 * A fila de imagens: no máximo quatro ao mesmo tempo.
 *
 * As sete de uma vez batem no limite por minuto da OpenAI, e a pessoa veria
 * falha à toa. Vive fora da tela, então trocar de passo não derruba o que está
 * na fila. O que já começou continua no servidor mesmo com a página fechada.
 */
export type EstadoDaFila<T> = { rodando: readonly T[]; esperando: readonly T[] };

export function criarFila<T extends string | number>(simultaneas = 4) {
  let rodando: T[] = [], esperando: { chave: T; fazer: () => Promise<void> }[] = [];
  let foto: EstadoDaFila<T> = { rodando: [], esperando: [] };
  const avisos = new Set<() => void>();
  const publicar = () => { foto = { rodando: [...rodando], esperando: esperando.map((e) => e.chave) }; for (const a of [...avisos]) a(); };

  const andar = () => {
    while (rodando.length < simultaneas && esperando.length) {
      const e = esperando.shift()!;
      rodando.push(e.chave);
      void e.fazer().catch(() => {}).finally(() => { rodando = rodando.filter((c) => c !== e.chave); andar(); publicar(); });
    }
  };
  return {
    ler: () => foto,
    assinar: (aviso: () => void) => { avisos.add(aviso); return () => void avisos.delete(aviso); },
    /** Pedir de novo o que já está na fila não faz nada. */
    pedir: (chave: T, fazer: () => Promise<void>) => {
      if (rodando.includes(chave) || esperando.some((e) => e.chave === chave)) return;
      esperando.push({ chave, fazer });
      andar(); publicar();
    },
    /** Tira o que ainda não começou: sem crédito, as próximas falhariam igual. */
    limpar: () => { esperando = []; publicar(); },
  };
}
export type Fila<T extends string | number> = ReturnType<typeof criarFila<T>>;
