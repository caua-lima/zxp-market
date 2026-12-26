// @ts-check
import { spawn } from "node:child_process";
import { homedir, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { criarAbrirSozinho, nodeQueFica } from "./abrir-sozinho.mjs";
import { abrirCofre } from "./cofre.mjs";
import { ID, NOME, PORTA } from "./config.mjs";
import { criarLogin } from "./login.mjs";
import { criarPlano } from "./plano.mjs";
import { criarServidor } from "./servidor.mjs";

/**
 * O começo de tudo: abre a porta, mostra a página e fica esperando o Dash.
 *
 * `--escondido` é o Mac abrindo sozinho: sem janela e sem navegador.
 */

const escondido = process.argv.includes("--escondido"), casa = `http://127.0.0.1:${PORTA}`;
const pasta = path.join(homedir(), ".config", ID);
const hora = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dizer = (/** @type {string} */ texto) => { if (!escondido) console.log(texto); };
const mostrar = () => { if (!escondido) spawn("/usr/bin/open", [casa], { stdio: "ignore", detached: true }).unref(); };
const esperar = (/** @type {number} */ ms) => new Promise((ok) => setTimeout(ok, ms));
const quemEsta = () => fetch(`${casa}/estado`, { signal: AbortSignal.timeout(2_000) }).then((r) => r.json(), () => null);

const sozinho = criarAbrirSozinho({
  origem: path.dirname(fileURLToPath(import.meta.url)), pasta, agentes: path.join(homedir(), "Library", "LaunchAgents"), node: nodeQueFica(process.execPath), usuario: userInfo().uid,
});

/** Já está ligado no fundo: atualiza, mostra a página e sai. `false` = ele não acordou, então esta janela assume. */
async function usarODeFundo() {
  if (escondido || !sozinho.ligado()) return false;
  await sozinho.atualizar().catch(() => {});
  for (let i = 0; i < 20; i++) { if ((await quemEsta())?.programa === ID) return true; await esperar(300); }
  return false;
}

async function comecar() {
  if (Number(process.versions.node.split(".")[0]) < 20) { console.log("Este programa precisa do Node 20 ou mais novo. Baixe em https://nodejs.org e abra de novo."); process.exit(1); }
  if (await usarODeFundo()) { dizer("O programa já abre sozinho com o Mac. Mostrei a página dele. Pode fechar esta janela."); mostrar(); return; }

  const login = criarLogin({ cofre: abrirCofre(pasta), endereco: casa });
  const servidor = criarServidor({
    login, plano: criarPlano({ login }), porta: PORTA, sozinho, registrar: (t) => dizer(`${hora()}  ${t}`),
    aoPassar: () => { dizer("\nPronto: agora ele abre sozinho com o Mac. Pode fechar esta janela."); fechar(); },
    aoParar: () => { void sozinho.parar().then(fechar); },
  });
  function fechar() { servidor.close(() => process.exit(0)); setTimeout(() => servidor.closeAllConnections(), 500).unref(); }
  for (const sinal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sinal, fechar);

  servidor.on("error", async (/** @type {NodeJS.ErrnoException} */ e) => {
    if (e.code !== "EADDRINUSE") { console.error(e.message); process.exit(1); }
    // Acabou de passar da janela pro fundo: a de antes ainda está fechando.
    if (escondido) { setTimeout(() => servidor.listen(PORTA, "127.0.0.1"), 1_000); return; }
    if ((await quemEsta())?.programa === ID) { dizer("O programa já está aberto em outra janela. Mostrei a página dele. Pode fechar esta."); mostrar(); process.exit(0); }
    dizer(`Outro programa deste Mac está usando a porta ${PORTA}. Feche ele, ou reinicie o Mac, e abra este de novo.`);
    process.exit(1);
  });
  servidor.listen(PORTA, "127.0.0.1", () => {
    dizer(`\n  ${NOME}: ligado.\n\n  Deixe esta janela aberta enquanto usa a aba Criar anúncio.\n  A página pra entrar com o ChatGPT é ${casa}\n`);
    mostrar();
  });
}

await comecar();
