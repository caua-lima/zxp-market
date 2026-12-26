// @ts-check
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Onde o login fica guardado: um arquivo que só o dono deste Mac lê.
 *
 * É o que a OpenAI pede (arquivo local, permissão 0600, troca de uma vez só).
 * O arquivo nunca sai do computador: nem o Dash vê o que tem dentro.
 *
 * @typedef {{ acesso: string, renovar: string, venceEm: number }} Tokens
 * @typedef {{ cliente: string, pessoa: string, email: string, escopos: string[], id: string, tokens: Tokens | null }} Conta
 * @typedef {{ mac: string, ativa: string | null, contas: Conta[] }} Guardado
 */

/** @param {string} pasta */
export function abrirCofre(pasta) {
  const arquivo = path.join(pasta, "contas.json");
  /** @type {Guardado | null} */
  let guardado = null;

  /** @param {Guardado} g */
  function gravar(g) {
    mkdirSync(pasta, { recursive: true, mode: 0o700 });
    const novo = `${arquivo}.${process.pid}.novo`;
    writeFileSync(novo, JSON.stringify(g, null, 2), { mode: 0o600 });
    // Trocar de nome é uma coisa só: faltou luz no meio, fica o arquivo de antes inteiro.
    renameSync(novo, arquivo);
    guardado = g;
  }

  /** @returns {Guardado} */
  function ler() {
    if (guardado) return guardado;
    try {
      const g = JSON.parse(readFileSync(arquivo, "utf8"));
      if (typeof g?.mac === "string" && Array.isArray(g.contas)) return (guardado = g);
    } catch { /* primeira vez, ou arquivo estragado: começa de novo e pede o login */ }
    // O número deste Mac nasce antes do primeiro login e não muda mais. Não diz nada de quem usa.
    gravar({ mac: `urn:uuid:${randomUUID()}`, ativa: null, contas: [] });
    return /** @type {Guardado} */ (/** @type {unknown} */ (guardado));
  }

  return {
    ler,
    /** @param {(g: Guardado) => Guardado} como */
    mudar: (como) => gravar(como(ler())),
  };
}

/** @typedef {ReturnType<typeof abrirCofre>} Cofre */
