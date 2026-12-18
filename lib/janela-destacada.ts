"use client";

/**
 * Há uma janela destacada do Ao vivo aberta NESTA aba? Só em memória: nada
 * gravado, nada de presença no banco. Quem precisa saber:
 *
 *  - AtualizacaoDoApp: com a aba escondida ela recarrega sozinha numa versão
 *    nova — e recarregar a aba fecha a janela destacada que a pessoa está
 *    olhando em outro monitor. Com a janela aberta, a aba conta como "em uso".
 */
let aberta = false;

export function marcarJanelaDestacada(v: boolean): void {
  aberta = v;
}

export function haJanelaDestacada(): boolean {
  return aberta;
}
