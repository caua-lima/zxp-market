/**
 * Conferir o acesso de quem entrou, sem confundir FALHA com RECUSA.
 *
 * Até 25/12/2026 qualquer erro na leitura do cadastro (internet, banco sem
 * responder, aba presa) mostrava "Acesso não autorizado" — ao próprio dono. E
 * ficava guardado por 10 minutos. Agora falha avisa e tenta de novo sozinha.
 *
 * E o "não" só vale confirmado pelo SERVIDOR. Ao recarregar, o banco no
 * navegador confia no que a página anterior deixou anotado e responde pela cópia
 * local, sem perguntar a ninguém: em 26/12/2026 ela disse "não existe" pro
 * próprio dono, enquanto o servidor respondia normalmente à mesma conta.
 *
 * Isto decide só a TELA. Quem protege o dado são as regras do Firestore e o
 * servidor, que continuam exigindo o cadastro.
 *
 * Puro e autossuficiente (sem `@/`).
 */

/** O banco disse não. Qualquer outro erro é falha de conexão ou do serviço. */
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
 * Roda `conferir` até ter certeza. `conferir` responde se achou o cadastro
 * (`true` = liberado, e aí ela mesma abre a tela); quando não achou, ou o banco
 * recusou, quem decide é `confirmarRecusa`. Tudo que LANÇA é falha, e repete.
 */
export function verificarAteResponder(e: {
  conferir: () => Promise<boolean>;
  /** O servidor também diz que esta conta não tem acesso? Lança se ele não respondeu. */
  confirmarRecusa: () => Promise<boolean>;
  aoRecusar: () => void;
  aoFalhar: (falhas: number) => void;
  aoTentar?: () => void;
}): Verificacao {
  let parado = false;
  let rodando = false;
  let pronto = false;
  let falhas = 0;
  let espera: ReturnType<typeof setTimeout> | undefined;

  async function achouCadastro(): Promise<boolean> {
    try {
      return await e.conferir();
    } catch (erro) {
      if (ehRecusa(erro)) return false;
      throw erro;
    }
  }

  async function tentar() {
    if (parado || rodando || pronto) return;
    clearTimeout(espera);
    rodando = true;
    if (falhas > 0) e.aoTentar?.();
    try {
      if (await achouCadastro()) { pronto = true; return; }
      // Quem saiu da conta no meio não gasta mais uma pergunta ao servidor.
      if (parado) return;
      if (!(await e.confirmarRecusa())) throw new Error("o servidor confirma o acesso; a leitura daqui é que veio errada");
      pronto = true;
      if (!parado) e.aoRecusar();
    } catch {
      if (parado) return;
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
