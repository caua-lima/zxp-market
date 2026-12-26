// @ts-check
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { abrirCofre } from "./cofre.mjs";
import { DASH, PORTA } from "./config.mjs";
import { criarLogin } from "./login.mjs";
import { abrirOpenAIDeMentira, emEventos } from "./openai-de-mentira.mjs";
import { criarPlano } from "./plano.mjs";
import { criarServidor } from "./servidor.mjs";

/**
 * O programa com uma OpenAI de mentira, pra ver a tela e o Dash funcionando sem
 * conta e sem gastar nada:
 *
 *   node programa-chatgpt/ensaio.mjs [segundos que a resposta demora] [limite]
 *
 * Aceita também o Dash rodando neste computador (localhost:3000). As respostas são
 * inventadas: não use num anúncio de verdade.
 */

const [segundos = "3", modo = ""] = process.argv.slice(2);

/** Uma resposta qualquer no formato pedido. @param {any} e @param {string} campo @returns {unknown} */
function inventar(e, campo = "") {
  if (e.type === "object") return Object.fromEntries(Object.entries(e.properties).map(([k, v]) => [k, inventar(v, k)]));
  if (e.type === "array") return [inventar(e.items, campo)];
  if (e.type === "integer" || e.type === "number") return 1;
  if (e.type === "boolean") return true;
  if (Array.isArray(e.enum)) return e.enum[0];
  return campo === "link" ? "https://loja-de-mentira.com.br/produto" : `Ensaio: ${campo.replace(/_/g, " ")}`;
}

const falsa = await abrirOpenAIDeMentira({
  responder: async (corpo) => {
    await new Promise((ok) => setTimeout(ok, Number(segundos) * 1000));
    if (modo === "limite") return { status: 429, corpo: { error: { code: "subscription_sharing_usage_limit_exceeded" } } };
    return { eventos: emEventos(inventar(corpo.text.format.schema), { paginas: corpo.tools ? ["https://loja-de-mentira.com.br/produto"] : [] }) };
  },
});
const pasta = mkdtempSync(path.join(tmpdir(), "ensaio-"));
const login = criarLogin({ cofre: abrirCofre(pasta), endereco: `http://127.0.0.1:${PORTA}`, openai: falsa.openai });
let sozinho = false;
criarServidor({
  login, plano: criarPlano({ login, api: falsa.openai.api }), porta: PORTA, emissor: falsa.openai.emissor, origens: [DASH, "http://localhost:3000"], registrar: console.log,
  sozinho: { ligado: () => sozinho, ligar: async () => { sozinho = true; }, desligar: () => { sozinho = false; } },
}).listen(PORTA, "127.0.0.1", () => console.log(`Ensaio em http://127.0.0.1:${PORTA} (nada é de verdade)`));
for (const sinal of ["SIGINT", "SIGTERM"]) process.on(sinal, () => { rmSync(pasta, { recursive: true, force: true }); process.exit(0); });
