import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { emOrdem, type Duvida, type Saber } from "@/lib/domain/robo/saber";
import { caminhoDoTime } from "@/lib/empresas";
import { ehQuemAprende, lerTudoQueSabe, primeiroNome, type Pessoa } from "./saber";

/** O que a tela do robô recebe. E-mail de ninguém sai daqui: só o primeiro nome e se a dúvida é de quem está vendo. */
export type DuvidaNaTela = Omit<Duvida, "de"> & { de: string; minha: boolean };
export type EstadoDoRobo = { saber: Saber[]; duvidas: DuvidaNaTela[]; /** Quem está vendo é quem ensina. */ ensino: boolean; /** O treinamento está aberto. */ treino: boolean; /** E é de quem está vendo. */ emTreino: boolean };

export const ehQuemEnsina = (email: string, professor: string | null) => !professor || professor === email.toLowerCase();

export async function estadoPara(db: Firestore, email: string): Promise<EstadoDoRobo> {
  const t = await lerTudoQueSabe(db), eu = email.toLowerCase(), ensino = ehQuemEnsina(eu, t.professor);
  // O nome só importa enquanto o treinamento está aberto: depois, é uma leitura a menos.
  const emTreino = t.treino && !(ensino && t.professor) && ehQuemAprende((await quemE(db, eu)).nome);
  return { saber: t.saber, duvidas: emOrdem(t.duvidas).map((d) => ({ ...d, de: primeiroNome(d.de.nome) || "Equipe", minha: d.de.email === eu })), ensino, treino: t.treino, emTreino };
}

/** Quem está falando, com o nome que aparece na aba Acesso. */
export async function quemE(db: Firestore, email: string): Promise<Pessoa> {
  const d = (await db.collection(caminhoDoTime()).doc(email).get()).data();
  return { email: email.toLowerCase(), nome: String(d?.displayName ?? "") };
}
