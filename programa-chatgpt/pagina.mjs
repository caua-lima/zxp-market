// @ts-check
import { DASH, USO_DO_PLANO } from "./config.mjs";

/**
 * A página do programa: entrar, ver se está ligado e sair. Uma página só, sem
 * script nenhum: os botões são formulários.
 *
 * @typedef {{ tom: "ok" | "erro", texto: string }} Aviso
 * @typedef {{ situacao: ReturnType<import("./login.mjs").Login["situacao"]>, aviso: Aviso | null, bemVindo: boolean, sozinho: boolean, recado?: { titulo: string, texto: string, volta: boolean } }} Tela
 */

/** @param {unknown} t */
export const escapar = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ESTILO = `
:root{color-scheme:dark}*{box-sizing:border-box;margin:0}
body{background:#020412;color:#f7fbff;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;min-height:100vh;display:grid;place-items:center;padding:24px}
main{width:min(560px,100%);display:grid;gap:18px;background:#0b1930;border:1px solid #263d5c;border-radius:16px;padding:28px}
h1{font-size:1.35rem;line-height:1.25}h2{font-size:1rem}p{color:#bdcee5}b{color:#f7fbff}
section{display:grid;gap:10px;border-top:1px solid #263d5c;padding-top:18px}
.linha{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
button,a.botao{font:inherit;font-weight:700;font-size:.95rem;min-height:44px;padding:9px 18px;border-radius:10px;border:1px solid #56779d;background:#112440;color:#f7fbff;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
button:hover,a.botao:hover{background:#15304f}
button.forte,a.forte{background:#fff;color:#0b0b0b;border-color:#fff}button.forte:hover,a.forte:hover{background:#e9eef4}
button.quieto{background:transparent;border-color:transparent;color:#bdcee5}
:focus-visible{outline:3px solid #00d7ff;outline-offset:2px}
.aviso{border-radius:10px;padding:12px 14px;border:1px solid}.ok{background:#06231d;border-color:#1f7a62;color:#c9f5e6}.erro{background:#2a0f14;border-color:#8a3040;color:#ffd3d9}
.sinal{display:flex;gap:10px;font-weight:700;color:#f7fbff}.sinal span{color:#41dfb2}`;

/** @param {string} acao @param {string} rotulo @param {{ classe?: string, campos?: Record<string, string>, extra?: string }} [e] */
const botao = (acao, rotulo, { classe = "", campos = {}, extra = "" } = {}) =>
  `<form method="post" action="${acao}">${Object.entries(campos).map(([k, v]) => `<input type="hidden" name="${k}" value="${escapar(v)}">`).join("")}<button class="${classe}" ${extra}>${rotulo}</button></form>`;
/** @param {string} href @param {string} rotulo */
const link = (href, rotulo, classe = "") => `<a class="botao ${classe}" href="${href}" target="_blank" rel="noreferrer">${rotulo} ↗</a>`;
const DO_DASH = `${DASH}/?tab=criar-anuncio#ligar-chatgpt`;
/** O nome do botão é o que a OpenAI pede, e o atributo ajuda ela a achar problema no login. */
const CONTINUAR = { classe: "forte", extra: "data-oai-siwc-button" };

/** @param {Tela} t */
function conteudo({ situacao: { login, email, ativa, contas }, bemVindo, sozinho }) {
  if (login === "sem_login") {
    const [de, ...outras] = [...contas].sort((a, b) => Number(b.cliente === ativa) - Number(a.cliente === ativa));
    return `<h1>Deixe o Dash usar o seu ChatGPT</h1>
<p>Com este programa aberto, a aba Criar anúncio escreve os textos e pesquisa os dados com o <b>plano do ChatGPT que você já paga</b>. Imagem não entra: a OpenAI ainda não deixa.</p>
<div class="linha">${de ? botao("/entrar", `Continuar com o ChatGPT${de.email ? ` como ${escapar(de.email)}` : ""}`, { ...CONTINUAR, campos: { cliente: de.cliente } }) : botao("/entrar", "Continuar com o ChatGPT", CONTINUAR)}</div>
${de ? `<div class="linha">${outras.map((c) => botao("/entrar", `Entrar como ${escapar(c.email || "outra conta")}`, { campos: { cliente: c.cliente } })).join("")}${botao("/entrar", "Usar outra conta", { classe: "quieto" })}</div>` : ""}
<section><h2>O que ele pode fazer</h2><p>Escrever e pesquisar gastando do limite do seu plano. Ele não vê a sua senha nem as suas conversas. O login fica guardado só neste computador, e você corta quando quiser nas configurações do ChatGPT.</p></section>`;
  }
  if (login === "sem_plano") {
    return `<h1>Falta deixar usar o seu plano</h1>
<p>Você entrou como <b>${escapar(email)}</b>, mas não marcou a permissão de usar o plano. Sem ela, o programa não escreve nada.</p>
<div class="linha">${botao("/entrar", "Continuar com o ChatGPT", { ...CONTINUAR, campos: { cliente: ativa ?? "" } })}${botao("/sair", "Sair desta conta", { classe: "quieto" })}</div>`;
  }
  const dash = `<div class="linha">${link(DO_DASH, bemVindo ? "Entendi, abrir o Dash" : "Abrir o Dash", "forte")}${link(USO_DO_PLANO, "Ver o uso no ChatGPT")}</div>`;
  return `${bemVindo
    ? `<h1>Você está usando o seu plano do ChatGPT</h1><p>Os textos e as pesquisas da aba Criar anúncio agora gastam do limite do seu plano, o mesmo das suas conversas. Quanto já foi e quanto este programa pode gastar, você vê e muda nas configurações do ChatGPT.</p>${dash}`
    : `<h1>Programa do Dash</h1><p class="sinal"><span aria-hidden="true">●</span> Ligado. Usando o plano do ChatGPT de ${escapar(email || "quem entrou")}.</p>${dash}`}
<section><h2>Abrir junto com o Mac</h2>
<p>${sozinho ? "Ligado. O programa abre sozinho e não precisa de janela nenhuma." : "Desligado. Hoje ele só funciona com a janela do Terminal aberta. Ligando, ele abre sozinho com o Mac e você pode fechar a janela."}</p>
<div class="linha">${botao("/sozinho", sozinho ? "Parar de abrir sozinho" : "Abrir sozinho com o Mac", { campos: { acao: sozinho ? "desligar" : "ligar" } })}</div></section>
<section><h2>Conta</h2><div class="linha">${botao("/entrar", "Usar outra conta")}${botao("/sair", "Sair desta conta", { classe: "quieto" })}</div></section>`;
}

/** @param {Tela} t */
export function montarPagina(t) {
  const corpo = t.recado ? `<h1>${escapar(t.recado.titulo)}</h1><p role="status">${escapar(t.recado.texto)}</p>` : conteudo(t);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Programa do Dash</title>${t.recado?.volta ? '<meta http-equiv="refresh" content="3;url=/">' : ""}<style>${ESTILO}</style></head>
<body><main>${t.aviso ? `<p class="aviso ${t.aviso.tom}" role="${t.aviso.tom === "erro" ? "alert" : "status"}">${escapar(t.aviso.texto)}</p>` : ""}${corpo}</main></body></html>`;
}
