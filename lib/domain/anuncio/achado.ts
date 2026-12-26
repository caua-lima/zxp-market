/**
 * O que uma conferência do anúncio novo encontra.
 *
 * `bloqueia` impede marcar como pronto e publicar: o ML recusaria, moderaria,
 * ou o comprador veria um erro. `avisa` é qualidade: a pessoa decide.
 *
 * Puro, sem imports: usado na tela e no servidor.
 */
export type Achado = {
  nivel: "bloqueia" | "avisa";
  /** Identifica o problema no teste e na tela (chave de lista). */
  codigo: string;
  /** Escrito pra quem está montando o anúncio: diz o que é e o que fazer. */
  texto: string;
  /** O pedaço do texto que causou o achado. */
  trecho?: string;
};

export const bloqueia = (codigo: string, texto: string, trecho?: string): Achado => ({ nivel: "bloqueia", codigo, texto, ...(trecho ? { trecho } : {}) });
export const avisa = (codigo: string, texto: string, trecho?: string): Achado => ({ nivel: "avisa", codigo, texto, ...(trecho ? { trecho } : {}) });

export function temBloqueio(achados: readonly Achado[]): boolean {
  return achados.some((a) => a.nivel === "bloqueia");
}
