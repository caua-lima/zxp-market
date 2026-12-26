// @ts-check
import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ID } from "./config.mjs";

/**
 * Abrir junto com o Mac, sem janela. Só liga quando a pessoa aperta o botão.
 *
 * O Mac abre uma CÓPIA do programa, guardada junto do login: o que está em
 * Downloads ele não deixa abrir sozinho, e apagar ou mover a pasta quebraria tudo.
 * Abrir pela pasta de novo atualiza a cópia.
 */

const ARQUIVOS = ["abrir-sozinho.mjs", "cofre.mjs", "config.mjs", "login.mjs", "pagina.mjs", "plano.mjs", "programa.mjs", "servidor.mjs"];
export const ETIQUETA = `br.vazxpress.${ID}`;

/** @param {string} comando @param {string[]} args @returns {Promise<void>} */
const rodarNoMac = (comando, args) => new Promise((ok, erro) => { execFile(comando, args, (e, _, saida) => (e ? erro(new Error(String(saida || e.message).trim())) : ok())); });
/** @param {string} t */
const xml = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * O endereço do Node que continua valendo depois de uma atualização. O do Homebrew,
 * por dentro, tem o número da versão no nome da pasta e some na próxima.
 * @param {string} atual @param {string} [caminhos]
 */
export function nodeQueFica(atual, caminhos = process.env.PATH ?? "") {
  for (const pasta of [...caminhos.split(":"), "/opt/homebrew/bin", "/usr/local/bin"]) {
    const n = path.join(pasta, "node");
    try { if (pasta.startsWith("/") && realpathSync(n) === realpathSync(atual)) return n; } catch { /* não tem Node aqui */ }
  }
  return atual;
}

/** @param {{ etiqueta: string, node: string, programa: string, registro: string }} e */
export const montarPlist = ({ etiqueta, node, programa, registro }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${xml(etiqueta)}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(node)}</string><string>${xml(programa)}</string><string>--escondido</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardErrorPath</key><string>${xml(registro)}</string>
</dict>
</plist>
`;

/**
 * @param {{ origem: string, pasta: string, agentes: string, node: string, usuario: number, etiqueta?: string, rodar?: (comando: string, args: string[]) => Promise<void> }} e
 * `origem`: de onde o programa está rodando. `pasta`: onde ficam o login e a cópia. `agentes`: ~/Library/LaunchAgents.
 */
export function criarAbrirSozinho({ origem, pasta, agentes, node, usuario, etiqueta = ETIQUETA, rodar = rodarNoMac }) {
  const copia = path.join(pasta, "programa"), plist = path.join(agentes, `${etiqueta}.plist`), dono = `gui/${usuario}`;
  const ligado = () => existsSync(plist);
  const igual = (/** @type {string} */ a) => { try { return readFileSync(path.join(origem, a)).equals(readFileSync(path.join(copia, a))); } catch { return false; } };
  function copiar() {
    mkdirSync(copia, { recursive: true, mode: 0o700 });
    for (const a of ARQUIVOS) cpSync(path.join(origem, a), path.join(copia, a));
  }

  return {
    ligado,
    async ligar() {
      copiar();
      mkdirSync(agentes, { recursive: true });
      writeFileSync(plist, montarPlist({ etiqueta, node, programa: path.join(copia, "programa.mjs"), registro: path.join(pasta, "erros.txt") }));
      // Sobrou um de antes? Sai primeiro, senão o Mac recusa o novo.
      await rodar("/bin/launchctl", ["bootout", `${dono}/${etiqueta}`]).catch(() => {});
      try { await rodar("/bin/launchctl", ["bootstrap", dono, plist]); } catch (e) { rmSync(plist, { force: true }); throw e; }
    },
    /** Esquece pro próximo início. Quem está rodando agora fecha à parte, depois de responder a página. */
    desligar() { rmSync(plist, { force: true }); rmSync(copia, { recursive: true, force: true }); },
    parar: () => rodar("/bin/launchctl", ["bootout", `${dono}/${etiqueta}`]).catch(() => {}),
    /** Abriu pela pasta com o de fundo já ligado: leva pra ele o que mudou e acorda. @returns {Promise<void>} */
    async atualizar() {
      const mudou = path.resolve(origem) !== path.resolve(copia) && !ARQUIVOS.every(igual);
      if (mudou) copiar();
      // `-k` derruba o que está rodando e abre de novo: só com programa novo.
      await rodar("/bin/launchctl", ["kickstart", ...(mudou ? ["-k"] : []), `${dono}/${etiqueta}`]);
    },
  };
}
