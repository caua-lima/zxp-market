import "server-only";
import { podeCapacidade } from "@/lib/domain/capacidades";
import { papelDe, type PermissionTab } from "@/lib/domain/types";
import { caminhoDoTime } from "@/lib/empresas";
import { getAdminDb } from "@/lib/firebase/admin";

/**
 * Esta pessoa consegue ABRIR uma tarefa? O member não lê a coleção (regras), então
 * avisar seria empurrar algo que ela não abre. A equipe vê as atribuídas a ela.
 */
export async function recebeTarefa(email: string): Promise<"sim" | "sem_acesso" | "sem_acesso_a_tarefas"> {
  const doc = await getAdminDb().collection(caminhoDoTime()).doc(email).get();
  if (!doc.exists) return "sem_acesso";
  const dados = doc.data() ?? {};
  const papel = papelDe(dados.role);
  const permissoes: PermissionTab[] = Array.isArray(dados.permissoesEdicao) ? dados.permissoesEdicao : [];
  return papel === "equipe" || podeCapacidade(papel, permissoes, "ver_operacao") ? "sim" : "sem_acesso_a_tarefas";
}
