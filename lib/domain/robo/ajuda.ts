import { buscarTopicos, type Topico } from "../ajuda";

/** A ajuda antiga ensina a decidir Ads por outra conta (dependência do Ads, desligar no vermelho). No robô quem responde isso é a regra do dono. */
const DA_REGRA: ReadonlySet<string> = new Set(["ads-consultor"]);

/** Como usar o sistema: os tópicos que o robô pode mostrar. */
export const ajudaParaORobo = (pergunta: string, aba?: string): Topico[] => buscarTopicos(pergunta, aba).filter((t) => !DA_REGRA.has(t.id));
