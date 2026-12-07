"use client";

/**
 * Há edição não salva em algum lugar da tela? Usado pra NUNCA recarregar o app
 * (atualização de versão) por cima de algo digitado.
 *
 * Três sinais, qualquer um basta:
 *  1. formulários que usam `useFormularioSujo` se registram aqui enquanto sujos;
 *  2. um modal aberto (`.modal-overlay`) — a mesma regra que o clique em
 *     notificação já usa pra não navegar por cima de um modal;
 *  3. foco num campo editável — alguém digitando agora.
 */
const sujos = new Set<string>();

export function marcarEdicao(id: string, suja: boolean): void {
  if (suja) sujos.add(id); else sujos.delete(id);
}

export function haEdicaoEmAndamento(): boolean {
  if (sujos.size > 0) return true;
  if (typeof document === "undefined") return false;
  if (document.querySelector(".modal-overlay")) return true;
  const ativo = document.activeElement as HTMLElement | null;
  if (!ativo) return false;
  const tag = ativo.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || ativo.isContentEditable;
}
