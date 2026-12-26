import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { criarAbrirSozinho, ETIQUETA, montarPlist, nodeQueFica } from "./abrir-sozinho.mjs";

const AQUI = import.meta.dirname;
let raiz: string, chamadas: string[], falhar: string;
const criar = (origem = AQUI) => criarAbrirSozinho({
  origem, pasta: path.join(raiz, "config"), agentes: path.join(raiz, "agentes"), node: "/usr/local/bin/node", usuario: 501,
  rodar: async (c, args) => { chamadas.push([path.basename(c), ...args].join(" ")); if (falhar && args[0] === falhar) throw new Error("recusado"); },
});
const plist = () => path.join(raiz, "agentes", `${ETIQUETA}.plist`), copia = () => path.join(raiz, "config", "programa");

beforeEach(() => { raiz = realpathSync(mkdtempSync(path.join(tmpdir(), "sozinho-"))); chamadas = []; falhar = ""; });
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

describe("abrir sozinho com o Mac", () => {
  it("copia o programa inteiro pra fora da pasta e entrega pro Mac", async () => {
    const s = criar();
    expect(s.ligado()).toBe(false);
    await s.ligar();
    expect(s.ligado()).toBe(true);
    expect(chamadas).toEqual([`launchctl bootout gui/501/${ETIQUETA}`, `launchctl bootstrap gui/501 ${plist()}`]);
    // Faltou um arquivo na cópia? O programa não abriria no próximo início.
    const usados = readdirSync(copia()).flatMap((a) => [...readFileSync(path.join(copia(), a), "utf8").matchAll(/from "\.\/([\w-]+\.mjs)"/g)].map((m) => m[1]));
    expect(usados.length).toBeGreaterThan(5);
    for (const a of usados) expect(existsSync(path.join(copia(), a)), a).toBe(true);
    expect(readFileSync(plist(), "utf8")).toContain(`<string>${path.join(copia(), "programa.mjs")}</string><string>--escondido</string>`);
  });

  it("o Mac recusou: não fica dizendo que está ligado", async () => {
    falhar = "bootstrap";
    const s = criar();
    await expect(s.ligar()).rejects.toThrow("recusado");
    expect(s.ligado()).toBe(false);
  });

  it("desligar tira o aviso pro Mac e a cópia, e não mexe no login", async () => {
    const s = criar();
    await s.ligar();
    writeFileSync(path.join(raiz, "config", "contas.json"), "{}");
    s.desligar();
    expect([existsSync(plist()), existsSync(copia()), existsSync(path.join(raiz, "config", "contas.json"))]).toEqual([false, false, true]);
  });

  it("abrir pela pasta com programa novo atualiza a cópia e reinicia; igual, só acorda", async () => {
    const nova = path.join(raiz, "nova");
    mkdirSync(nova);
    for (const a of readdirSync(AQUI).filter((x) => x.endsWith(".mjs"))) cpSync(path.join(AQUI, a), path.join(nova, a));
    const s = criar(nova);
    await s.ligar();
    chamadas = [];
    await s.atualizar();
    writeFileSync(path.join(nova, "config.mjs"), "// mudou");
    await s.atualizar();
    expect(chamadas).toEqual([`launchctl kickstart gui/501/${ETIQUETA}`, `launchctl kickstart -k gui/501/${ETIQUETA}`]);
    expect(readFileSync(path.join(copia(), "config.mjs"), "utf8")).toBe("// mudou");
  });
});

it("o aviso pro Mac é um plist válido, mesmo com & no nome da pasta", () => {
  const texto = montarPlist({ etiqueta: ETIQUETA, node: "/usr/local/bin/node", programa: "/Users/eu & você/<x>/programa.mjs", registro: "/tmp/e.txt" });
  expect(texto).toContain("/Users/eu &amp; você/&lt;x&gt;/programa.mjs");
  if (process.platform !== "darwin") return;
  const arquivo = path.join(raiz, "a.plist");
  writeFileSync(arquivo, texto);
  expect(execFileSync("/usr/bin/plutil", ["-lint", arquivo], { encoding: "utf8" })).toContain("OK");
});

it("usa o endereço do Node que não muda quando ele é atualizado", () => {
  const real = path.join(raiz, "Cellar", "node", "26.1.0", "bin"), fixo = path.join(raiz, "bin");
  mkdirSync(real, { recursive: true }); mkdirSync(fixo);
  writeFileSync(path.join(real, "node"), ""); symlinkSync(path.join(real, "node"), path.join(fixo, "node"));
  expect(nodeQueFica(path.join(real, "node"), `relativo:${fixo}`)).toBe(path.join(fixo, "node"));
  expect(nodeQueFica(path.join(real, "node"), "/nao/existe")).toBe(path.join(real, "node"));
});
