import "server-only";
import { caminhoDoTime } from "@/lib/empresas";
import { getAdminDb } from "@/lib/firebase/admin";
import { podeCapacidade, type Capacidade } from "@/lib/domain/capacidades";
import { papelDe, type PermissionTab } from "@/lib/domain/types";

/** Os e-mails do time que podem fazer isto agora. É a audiência de um aviso direcionado. */
export async function quemPode(capacidade: Capacidade): Promise<string[]> {
  const snap = await getAdminDb().collection(caminhoDoTime()).get();
  const emails = new Set<string>();
  for (const d of snap.docs) {
    const x = d.data() ?? {};
    const permissoes: PermissionTab[] = Array.isArray(x.permissoesEdicao) ? (x.permissoesEdicao as PermissionTab[]) : [];
    const email = String(x.email ?? d.id).trim().toLowerCase();
    if (email && podeCapacidade(papelDe(x.role), permissoes, capacidade)) emails.add(email);
  }
  return [...emails].sort();
}
