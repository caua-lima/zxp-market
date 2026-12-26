import { MODELO_TEXTO } from "./custo-ia";
import { lerBuscas, lerRespostaDaAPI } from "./resposta-ia";
import { falhar, type FalhaDaTarefa, type Pergunta } from "./tarefas";

/**
 * A conversa com o programa que roda no computador da pessoa e usa o plano do
 * ChatGPT dela (pasta `programa-chatgpt`). Puro.
 *
 * Quem fala com ele é o navegador, e só o da pessoa: o servidor do Dash nunca vê
 * o login, e o pedido de um não gasta o plano do outro.
 */

export const PROGRAMA = { id: "programa-do-dash", endereco: "http://127.0.0.1:47823", versao: 1 } as const;
export const USO_DO_PLANO = "https://chatgpt.com/settings/usage";

export type SituacaoDoPrograma =
  /** Ninguém ligou neste navegador. */
  | "desligado" | "procurando"
  /** Não respondeu: está fechado, ou não foi instalado. */
  | "fechado"
  /** O navegador não deixa o Dash falar com programas deste computador. */
  | "bloqueado"
  | "sem_login" | "sem_plano" | "velho" | "ligado";

/** Já foi ligado aqui e agora não responde: o que dizer. Quem nunca ligou não vê aviso. */
export const AVISO_DO_PROGRAMA: Partial<Record<SituacaoDoPrograma, string>> = {
  fechado: "O programa do ChatGPT está fechado neste computador.",
  bloqueado: "O navegador está bloqueando o programa do ChatGPT.",
  sem_login: "O programa do ChatGPT está sem a sua conta.",
  sem_plano: "O programa do ChatGPT está sem permissão pra usar o seu plano.",
  velho: "O programa do ChatGPT está desatualizado.",
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** O que respondeu na porta do programa. Outro programa qualquer conta como fechado. */
export function lerSituacao(bruto: unknown): SituacaoDoPrograma {
  const b = obj(bruto);
  if (b.programa !== PROGRAMA.id) return "fechado";
  if (!(Number(b.versao) >= PROGRAMA.versao)) return "velho";
  return b.login === "ligado" || b.login === "sem_plano" ? b.login : "sem_login";
}

export type PedidoAoPlano = Pick<Pergunta, "nome" | "pedido" | "esquema" | "esforco"> & { fotos: readonly string[]; pesquisar?: boolean };
export const corpoDoPedido = (p: PedidoAoPlano) => ({ modelo: MODELO_TEXTO, nome: p.nome, pedido: p.pedido, esquema: p.esquema, esforco: p.esforco, fotos: p.fotos, ...(p.pesquisar ? { pesquisar: true } : {}) });

export type RespostaDoPlano = { json: unknown; buscas: number; paginas: string[] };
export function lerRespostaDoPlano(bruto: unknown): RespostaDoPlano | FalhaDaTarefa {
  const b = obj(bruto), e = obj(b.erro);
  if (b.ok !== true) return falhar(String(e.codigo ?? "indisponivel"), typeof e.texto === "string" && e.texto ? e.texto : "O programa do ChatGPT respondeu errado. Feche, abra de novo e repita.");
  const corpo = obj(b.resposta), r = lerRespostaDaAPI(corpo);
  return r.ok ? { json: r.json, ...lerBuscas(corpo) } : falhar(r.erro.codigo, r.erro.texto);
}
