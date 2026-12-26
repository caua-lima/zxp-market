// @ts-check
import { createServer } from "node:http";
import { DASH, ID, OPENAI, VERSAO } from "./config.mjs";
import { montarPagina } from "./pagina.mjs";

/**
 * A porta do programa, que só existe dentro deste computador (127.0.0.1).
 *
 *   GET  /               a página de entrar e sair
 *   GET  /estado         o Dash pergunta se está aberto e com login
 *   POST /responder      o Dash manda um pedido e espera a resposta
 *   GET  /auth/callback  a volta da OpenAI
 *
 * Qualquer site aberto no navegador consegue bater nesta porta. Por isso só o
 * endereço do Dash usa o plano, só a própria página entra e sai da conta, e o
 * nome do endereço também é conferido, senão um site de fora se passaria por ele.
 */

const MAX_CORPO = 40 * 1024 * 1024;
const AO_MESMO_TEMPO = 4;
const ESFORCOS = ["low", "medium", "high"];
const FOTO = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/** O que o Dash pediu, conferido. `null` quando não é um pedido dele. @param {any} c @returns {import("./plano.mjs").Pedido | null} */
export function lerPedido(c) {
  const fotos = c?.fotos ?? [];
  const serve = c && typeof c.pedido === "string" && c.pedido.trim() && c.pedido.length <= 200_000 && c.esquema && typeof c.esquema === "object" && !Array.isArray(c.esquema)
    && /^[a-z_]{1,40}$/.test(c.nome) && typeof c.modelo === "string" && /^[\w.-]{1,60}$/.test(c.modelo) && Array.isArray(fotos) && fotos.length <= 4 && fotos.every((/** @type {unknown} */ f) => typeof f === "string" && FOTO.test(f));
  return serve ? { pedido: c.pedido, esquema: c.esquema, nome: c.nome, modelo: c.modelo, fotos, pesquisar: c.pesquisar === true, ...(ESFORCOS.includes(c.esforco) ? { esforco: c.esforco } : {}) } : null;
}

/** @param {import("node:http").IncomingMessage} req @param {number} maximo */
async function lerCorpo(req, maximo) {
  const partes = [];
  let tamanho = 0;
  for await (const p of req) { tamanho += p.length; if (tamanho > maximo) return null; partes.push(p); }
  return Buffer.concat(partes).toString("utf8");
}

/**
 * @param {{
 *   login: import("./login.mjs").Login, plano: import("./plano.mjs").Plano, porta: number,
 *   sozinho: { ligado: () => boolean, ligar: () => Promise<void>, desligar: () => void },
 *   aoPassar?: () => void, aoParar?: () => void, registrar?: (texto: string) => void,
 *   origens?: string[], emissor?: string, sinalDeVida?: number,
 * }} e `aoPassar`: o Mac já abriu a cópia que fica, esta pode fechar. `aoParar`: não abre mais sozinho, e esta fecha também.
 */
export function criarServidor({ login, plano, porta, sozinho, aoPassar = () => {}, aoParar = () => {}, registrar = () => {}, origens = [DASH], emissor = OPENAI.emissor, sinalDeVida = 5_000 }) {
  const casa = `http://127.0.0.1:${porta}`;
  /** @type {import("./pagina.mjs").Aviso | null} */
  let aviso = null;
  let bemVindo = false, rodando = 0;

  /** @param {import("node:http").ServerResponse} res @param {number} status @param {unknown} corpo @param {Record<string, string>} [mais] */
  const json = (res, status, corpo, mais = {}) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...mais }); res.end(JSON.stringify(corpo)); };
  /** @param {import("node:http").ServerResponse} res @param {string} pra */
  const ir = (res, pra) => { res.writeHead(303, { Location: pra, "Cache-Control": "no-store" }); res.end(); };
  /** @param {import("node:http").ServerResponse} res @param {import("./pagina.mjs").Tela["recado"]} [recado] */
  function pagina(res, recado) {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${emissor}; base-uri 'none'; frame-ancestors 'none'`,
    });
    res.end(montarPagina({ situacao: login.situacao(), aviso, bemVindo, sozinho: sozinho.ligado(), recado }));
    aviso = null; bemVindo = false;
  }

  /** @param {import("node:http").IncomingMessage} req @param {import("node:http").ServerResponse} res @param {Record<string, string>} cors */
  async function responder(req, res, cors) {
    if (rodando >= AO_MESMO_TEMPO) return json(res, 429, { ok: false, erro: { codigo: "ocupada", texto: "O programa já está com quatro pedidos ao mesmo tempo. Espere um terminar.", repetir: true } }, cors);
    rodando++;
    const inicio = Date.now(), parar = new AbortController();
    // Fechou a aba do Dash: ninguém vai ler a resposta, então para de gastar o plano.
    res.on("close", () => { if (!res.writableFinished) parar.abort(); });
    let vivo;
    try {
      const corpo = await lerCorpo(req, MAX_CORPO).catch(() => null);
      let p = null;
      try { p = lerPedido(JSON.parse(corpo ?? "")); } catch { /* não é JSON */ }
      if (!p) return json(res, 400, { ok: false, erro: { codigo: "pedido", texto: "O programa não entendeu este pedido. Recarregue o Dash e tente de novo.", repetir: false } }, cors);
      // Uma pesquisa leva minutos. O espaço em branco, que o JSON ignora, mostra pro navegador que a conversa segue viva.
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors });
      res.write(" ");
      vivo = setInterval(() => res.write(" "), sinalDeVida);
      const saida = await plano.responder(p, parar.signal);
      if (parar.signal.aborted) { registrar("O Dash foi fechado no meio, então parei."); return; }
      res.end(JSON.stringify(saida));
      registrar(saida.ok ? `${p.pesquisar ? "Pesquisei" : "Escrevi"} o que o Dash pediu, em ${Math.round((Date.now() - inicio) / 1000)} s.` : `Não deu: ${saida.erro.texto}`);
    } catch (e) {
      registrar(`Não deu: ${e instanceof Error ? e.message : "erro"}`);
      if (!res.headersSent) json(res, 500, { ok: false, erro: { codigo: "indisponivel", texto: "O programa tropeçou. Tente de novo.", repetir: true } }, cors);
      else res.end(JSON.stringify({ ok: false, erro: { codigo: "indisponivel", texto: "O programa tropeçou. Tente de novo.", repetir: true } }));
    } finally { clearInterval(vivo); rodando--; }
  }

  /** Os botões da página. @param {string} rota @param {URLSearchParams} campos @param {import("node:http").ServerResponse} res */
  async function apertou(rota, campos, res) {
    if (rota === "/entrar") return ir(res, login.comecar(campos.get("cliente") || undefined));
    if (rodando) { aviso = { tom: "erro", texto: "O Dash está usando o programa agora. Espere terminar e tente de novo." }; return ir(res, "/"); }
    if (rota === "/sair") {
      const { confirmado } = await login.sair();
      aviso = { tom: "ok", texto: confirmado ? "Você saiu. O login foi apagado deste computador." : "Você saiu daqui, mas a OpenAI não confirmou. Pra garantir, tire o Programa do Dash nas configurações do ChatGPT." };
      return ir(res, "/");
    }
    if (campos.get("acao") === "desligar") {
      sozinho.desligar();
      res.on("finish", () => aoParar());
      return pagina(res, { titulo: "Não abre mais sozinho", texto: "O programa fechou. Pra usar de novo, abra pela pasta dele, com dois cliques.", volta: false });
    }
    try { await sozinho.ligar(); } catch (e) {
      registrar(`Não consegui ligar o abrir sozinho: ${e instanceof Error ? e.message : e}`);
      aviso = { tom: "erro", texto: "O Mac não deixou o programa abrir sozinho. Ele continua funcionando com a janela aberta." };
      return ir(res, "/");
    }
    res.on("finish", () => aoPassar());
    return pagina(res, { titulo: "Pronto, ele abre sozinho", texto: "Já pode fechar a janela do Terminal. Esta página volta em instantes.", volta: true });
  }

  return createServer(async (req, res) => {
    try {
      const u = new URL(req.url ?? "/", casa), rota = u.pathname, { origin, host } = req.headers;
      if (host !== `127.0.0.1:${porta}`) return host === `localhost:${porta}` && req.method === "GET" && rota === "/" ? ir(res, `${casa}/`) : json(res, 403, { erro: "endereco" });

      if (rota === "/estado" || rota === "/responder") {
        if (origin && origin !== casa && !origens.includes(origin)) return json(res, 403, { erro: "origem" });
        /** @type {Record<string, string>} */
        const cors = origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
        if (req.method === "OPTIONS") { res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" }); res.end(); return; }
        if (rota === "/estado" && req.method === "GET") return json(res, 200, { programa: ID, versao: VERSAO, login: login.situacao().login }, cors);
        // Página nenhuma manda POST sem dizer de onde é.
        if (rota === "/responder" && req.method === "POST" && origin) return await responder(req, res, cors);
        return json(res, 405, { erro: "metodo" }, cors);
      }

      if (req.method === "GET" && rota === "/") return pagina(res);
      if (req.method === "GET" && rota === "/auth/callback") {
        const r = await login.terminar(u.searchParams);
        if (r.ok) { bemVindo = r.primeira && login.situacao().login === "ligado"; registrar("Login feito."); } else aviso = { tom: "erro", texto: r.texto };
        // Sai do endereço que tem o código do login.
        return ir(res, "/");
      }
      if (req.method === "POST" && ["/entrar", "/sair", "/sozinho"].includes(rota)) {
        if (origin !== casa) return json(res, 403, { erro: "origem" });
        return await apertou(rota, new URLSearchParams((await lerCorpo(req, 10_000)) ?? ""), res);
      }
      return json(res, 404, { erro: "nao_existe" });
    } catch (e) {
      registrar(`Erro: ${e instanceof Error ? e.message : e}`);
      if (!res.headersSent) json(res, 500, { erro: "falhou" }); else res.end();
    }
  });
}
