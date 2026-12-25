/**
 * Conferir o acesso de quem entrou, sem confundir FALHA com RECUSA.
 *
 * Até 25/12/2026 qualquer erro na leitura do cadastro (internet, banco sem
 * responder, aba presa) mostrava "Acesso não autorizado" — ao próprio dono. E
 * ficava guardado por 10 minutos. Agora só é recusa o que o banco recusou, ou
 * cadastro que não existe; o resto é falha: avisa e tenta de novo sozinho.
 *
 * Isto decide só a TELA. Quem protege o dado são as regras do Firestore e o
 * servidor, que continuam exigindo o cadastro.
 *
 * Puro e autossuficiente (sem `@/`).
 */

/** O banco respondeu e disse não. Qualquer outro erro é falha de conexão ou do serviço. */
export function ehRecusa(erro: unknown): boolean {
  const codigo = String((erro as { code?: unknown } | null)?.code ?? "");
  return codigo === "permission-denied" || codigo === "firestore/permission-denied";
}

const ESPERAS_MS = [2_000, 4_000, 8_000, 15_000, 30_000];

/** Quanto esperar depois da falha de número `n` (a primeira é 1). */
export function esperaDepoisDaFalha(n: number): number {
  return ESPERAS_MS[Math.min(Math.max(Math.trunc(n) || 1, 1), ESPERAS_MS.length) - 1];
}

export type Verificacao = {
  /** Confere já, sem esperar o intervalo. Não abre uma segunda conferência se uma está em curso. */
  agora: () => void;
  parar: () => void;
};

/**
 * Roda `conferir` até ele responder. `conferir` trata sozinho o "tem" e o "não
 * tem"; aqui só chega o que ele LANÇOU.
 */
export function verificarAteResponder(e: {
  conferir: () => Promise<void>;
  aoRecusar: () => void;
  aoFalhar: (falhas: number) => void;
  aoTentar?: () => void;
}): Verificacao {
  let parado = false;
  let rodando = false;
  let pronto = false;
  let falhas = 0;
  let espera: ReturnType<typeof setTimeout> | undefined;

  async function tentar() {
    if (parado || rodando || pronto) return;
    clearTimeout(espera);
    rodando = true;
    if (falhas > 0) e.aoTentar?.();
    try {
      await e.conferir();
      pronto = true;
    } catch (erro) {
      if (parado) return;
      if (ehRecusa(erro)) { pronto = true; e.aoRecusar(); return; }
      falhas += 1;
      e.aoFalhar(falhas);
      espera = setTimeout(() => void tentar(), esperaDepoisDaFalha(falhas));
    } finally {
      rodando = false;
    }
  }

  void tentar();
  return { agora: () => void tentar(), parar: () => { parado = true; clearTimeout(espera); } };
}
