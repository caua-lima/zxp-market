import { buscarTopicos, TOPICOS, type Topico } from "../ajuda";
import { normalizar, pareceMesmaPalavra, VAZIAS } from "../busca-texto";

/** A ajuda antiga ensina a decidir Ads por outra conta (dependência do Ads, desligar no vermelho). No robô quem responde isso é a regra do dono. */
const DA_REGRA: ReadonlySet<string> = new Set(["ads-consultor"]);

/** Como usar o sistema: os tópicos que o robô pode mostrar. */
export const ajudaParaORobo = (pergunta: string, aba?: string): Topico[] => buscarTopicos(pergunta, aba).filter((t) => !DA_REGRA.has(t.id));

/** Tocou no título de um tópico: é ele, sem procurar. */
export const topicoTocado = (pergunta: string): Topico | null => TOPICOS.find((t) => !DA_REGRA.has(t.id) && normalizar(t.pergunta) === normalizar(pergunta)) ?? null;

/** Palavras de qualquer pergunta: não dizem do que ela fala. */
const DE_TODA_PERGUNTA = new Set(["voce", "robo", "caua", "vejo", "ver", "preciso", "quanto", "quantos", "quantas", "quem", "nao", "produto", "produtos", "loja", "hoje", "agora", "devo", "pode", "vou", "vai", "esta", "tenho", "saber", "sei", "gente", "seu", "sua", "ele", "ela", "dele", "dela", "pro", "pros", "pelo", "pela"]);

/**
 * Quanto da pergunta o tópico cobre, de 0 a 1. A busca se contenta com uma palavra em comum, e
 * aí "quem paga o frete?" abria o custo da coleta do Full. Resposta é só a que cobre tudo.
 * `nome`: as palavras do produto citado, que a ajuda não tem como conhecer.
 */
export function cobre(pergunta: string, t: Topico, nome = ""): number {
  const q = normalizar(pergunta), doNome = nome.split(" ");
  // "O que é full?" quer a definição, e não o custo da coleta do Full.
  if (/^o que (e|sao|significa)\b/.test(q) && !/^o que\b/.test(normalizar(t.pergunta))) return 0.5;
  const dele = [...new Set(normalizar([t.pergunta, ...t.termos, t.resposta].join(" ")).split(" "))], palavras = q.split(" ").filter((p) => p.length >= 3 && !VAZIAS.has(p) && !DE_TODA_PERGUNTA.has(p) && !doNome.includes(p));
  const tem = palavras.filter((p) => dele.some((x) => pareceMesmaPalavra(p, x) || (p.length >= 5 && x.startsWith(p.slice(0, -1))))).length;
  return palavras.length ? tem / palavras.length : 0;
}
