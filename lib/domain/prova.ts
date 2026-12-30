/**
 * PROVA DO TREINAMENTO: a pessoa estuda o material, abre o link e responde uma vez só.
 *
 * A correção é no servidor: o gabarito e as explicações só saem depois que ela
 * entrega. As questões ficam no banco, nunca neste repositório (que é público).
 *
 * Puro e autossuficiente (sem `@/`).
 */
export type Questao = {
  id: string;
  tema: string;
  pergunta: string;
  opcoes: string[];
  /** Posição da certa em `opcoes`. */
  certa: number;
  /** Por que é essa: aparece no resultado. */
  porque: string;
  /** Página do material onde está a resposta. */
  pagina: number;
  /** Por que cada opção errada é errada, na mesma ordem de `opcoes` (vazio na certa). */
  erros?: string[];
  /** A regra em uma linha, para levar para o dia a dia. */
  guarde?: string;
};
export type ProvaNova = { titulo: string; aluno: string; questoes: Questao[] };
export type Entrega = { respostas: Record<string, number>; acertos: number; em: number };
/** O que já foi marcado, antes de entregar: é o que quem aplica acompanha ao vivo. */
export type Andamento = { respostas: Record<string, number>; em: number };
export type Prova = ProvaNova & { criadaEm: number; entrega: Entrega | null; andamento?: Andamento | null };

export type QuestaoAberta = Pick<Questao, "id" | "tema" | "pergunta" | "opcoes">;
export type QuestaoCorrigida = Questao & { marcada: number };
export type ProvaNaTela = { titulo: string; aluno: string } & (
  | { feita: false; questoes: QuestaoAberta[] }
  | { feita: true; acertos: number; em: number; questoes: QuestaoCorrigida[] }
);

const texto = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null);
const inteiro = (v: unknown, de: number, ate: number): v is number => Number.isInteger(v) && (v as number) >= de && (v as number) <= ate;

/** Confere uma prova nova. Devolve a prova limpa ou a frase do que está errado. */
export function lerProva(v: unknown): ProvaNova | string {
  const p = v as Partial<ProvaNova> | null;
  const titulo = texto(p?.titulo, 120), aluno = texto(p?.aluno, 60);
  if (!titulo || !aluno) return "Faltou o título ou o nome de quem vai fazer.";
  if (!Array.isArray(p?.questoes) || !p.questoes.length || p.questoes.length > 60) return "A prova precisa ter de 1 a 60 questões.";
  const questoes: Questao[] = [];
  for (const [i, q] of p.questoes.entries()) {
    const n = `Questão ${i + 1}`;
    const pergunta = texto(q?.pergunta, 900), porque = texto(q?.porque, 2000), tema = texto(q?.tema, 60);
    if (!pergunta || !porque || !tema) return `${n}: faltou a pergunta, o tema ou a explicação.`;
    const opcoes = Array.isArray(q.opcoes) ? q.opcoes.map((o) => texto(o, 400)) : [];
    if (opcoes.length < 2 || opcoes.length > 6 || opcoes.some((o) => !o)) return `${n}: precisa de 2 a 6 opções preenchidas.`;
    if (new Set(opcoes).size !== opcoes.length) return `${n}: tem opção repetida.`;
    if (!inteiro(q.certa, 0, opcoes.length - 1)) return `${n}: a resposta certa não aponta para uma opção.`;
    if (!inteiro(q.pagina, 1, 500)) return `${n}: faltou a página do material.`;
    const erros = q.erros == null ? null : Array.isArray(q.erros) && q.erros.length === opcoes.length ? q.erros.map((e, o) => (o === q.certa ? "" : texto(e, 700))) : [null];
    if (erros?.some((e) => e == null)) return `${n}: faltou explicar por que uma opção é errada.`;
    const guarde = q.guarde == null ? null : texto(q.guarde, 300);
    if (q.guarde != null && !guarde) return `${n}: a frase para guardar está vazia ou grande demais.`;
    questoes.push({ id: `q${i + 1}`, tema, pergunta, opcoes: opcoes as string[], certa: q.certa, porque, pagina: q.pagina, ...(erros && { erros: erros as string[] }), ...(guarde && { guarde }) });
  }
  return { titulo, aluno, questoes };
}

/** O que a página pode mostrar: sem gabarito enquanto a prova não foi entregue. */
export function provaNaTela(p: Prova): ProvaNaTela {
  const { titulo, aluno, entrega } = p;
  if (!entrega) return { titulo, aluno, feita: false, questoes: p.questoes.map(({ id, tema, pergunta, opcoes }) => ({ id, tema, pergunta, opcoes })) };
  return { titulo, aluno, feita: true, acertos: entrega.acertos, em: entrega.em, questoes: p.questoes.map((q) => ({ ...q, marcada: entrega.respostas[q.id] })) };
}

/** As respostas que servem, de uma prova ainda no meio. O que não existe na prova fica de fora. */
export function respostasParciais(questoes: readonly Questao[], respostas: unknown): Record<string, number> {
  const r = (respostas && typeof respostas === "object" ? respostas : {}) as Record<string, unknown>;
  return Object.fromEntries(questoes.flatMap((q) => { const m = Object.hasOwn(r, q.id) ? r[q.id] : null; return inteiro(m, 0, q.opcoes.length - 1) ? [[q.id, m]] : []; }));
}

/** Corrige. `null` = faltou responder alguma, ou veio resposta que não existe. */
export function corrigir(questoes: readonly Questao[], respostas: unknown, em: number): Entrega | null {
  const r = (respostas && typeof respostas === "object" ? respostas : {}) as Record<string, unknown>;
  const limpas: Record<string, number> = {};
  for (const q of questoes) {
    const m = Object.hasOwn(r, q.id) ? r[q.id] : null;
    if (!inteiro(m, 0, q.opcoes.length - 1)) return null;
    limpas[q.id] = m;
  }
  return { respostas: limpas, acertos: questoes.filter((q) => limpas[q.id] === q.certa).length, em };
}

/** 17 de 20 → "8,5". */
export const notaDe = (acertos: number, total: number) => (total ? (acertos / total) * 10 : 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** O código do link: 128 bits em hexadecimal, impossível de adivinhar. */
export const ehCodigoDaProva = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
