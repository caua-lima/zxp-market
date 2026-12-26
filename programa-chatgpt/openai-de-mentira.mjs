// @ts-check
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer } from "node:http";

/**
 * Uma OpenAI de mentira, pra testar o programa inteiro sem conta, sem internet e
 * sem gastar o plano de ninguém. Segue o que a documentação diz que a de verdade
 * faz, inclusive recusar o que ela recusa.
 *
 * Não faz parte do programa: só os testes e o `ensaio.mjs` usam.
 *
 * @typedef {{ status?: number, corpo?: unknown, eventos?: unknown[] }} Resposta
 */

const PLANO = "chatgpt.tokens.use.direct";
/** Os campos que a OpenAI recusa neste caminho. */
const RECUSADOS = ["background", "conversation", "max_output_tokens", "max_tool_calls", "metadata", "moderation", "prompt", "safety_identifier", "temperature", "top_logprobs", "top_p", "truncation", "user", "previous_response_id"];

/** @param {any} req */
const lerCorpo = async (req) => { const partes = []; for await (const p of req) partes.push(p); return Buffer.concat(partes).toString("utf8"); };
/** @param {unknown} v */
const parte = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");

/** @param {{ responder?: (corpo: any, vez: number) => Resposta | Promise<Resposta>, porta?: number }} [e] */
export async function abrirOpenAIDeMentira({ responder, porta = 0 } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const estranha = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "chave-1", use: "sig", alg: "RS256" };
  let base = "", numero = 0;
  /** @type {Map<string, any>} */
  const codigos = new Map();
  /** O que o teste pode mudar, e o que ele confere depois. */
  const ajuste = {
    escopos: `openid profile email offline_access resource.invoke ${PLANO}`, negar: false, pessoa: "pessoa-1", email: "dona@exemplo.com.br", dura: 3600,
    /** @type {(d: any) => any} */ mexerNoLogin: (d) => d,
    assinarErrado: false,
    /** @type {string} */ renovarFalha: "",
    modelos: [{ slug: "gpt-6.2-sol", display_name: "GPT-6.2", visibility: "list" }],
  };
  /** @type {{ autorizacoes: URLSearchParams[], tokens: URLSearchParams[], saidas: URLSearchParams[], respostas: any[], chaves: string[] }} */
  const visto = { autorizacoes: [], tokens: [], saidas: [], respostas: [], chaves: [] };
  const acessos = new Set(), renovacoes = new Set();

  /** @param {string} cliente @param {string} nonce */
  function idToken(cliente, nonce) {
    const s = Math.floor(Date.now() / 1000), t = `${parte({ alg: "RS256", kid: "chave-1", typ: "JWT" })}.${parte(ajuste.mexerNoLogin({ iss: base, sub: ajuste.pessoa, aud: [cliente], nonce, email: ajuste.email, email_verified: true, iat: s, exp: s + 3600 }))}`;
    return `${t}.${sign("RSA-SHA256", Buffer.from(t), ajuste.assinarErrado ? estranha : privateKey).toString("base64url")}`;
  }
  /** @param {string} cliente @param {string} [nonce] */
  function darTokens(cliente, nonce) {
    const acesso = `acesso-${++numero}`, renovar = `renovar-${numero}`;
    acessos.add(acesso); renovacoes.add(renovar);
    return { access_token: acesso, refresh_token: renovar, token_type: "Bearer", expires_in: ajuste.dura, scope: ajuste.escopos, ...(nonce ? { id_token: idToken(cliente, nonce) } : {}) };
  }

  const servidor = createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", base), q = u.searchParams;
    const json = (/** @type {number} */ status, /** @type {unknown} */ corpo) => { res.writeHead(status, { "Content-Type": "application/json", "x-request-id": "req_mentira" }); res.end(JSON.stringify(corpo)); };
    if (u.pathname === "/.well-known/openid-configuration") return json(200, { issuer: base, jwks_uri: `${base}/jwks`, revocation_endpoint: `${base}/sair` });
    if (u.pathname === "/jwks") return json(200, { keys: [jwk] });

    if (u.pathname === "/autorizar") {
      visto.autorizacoes.push(q);
      const volta = new URL(q.get("redirect_uri") ?? base), novo = q.get("client_id") === "dynamic_agent_client";
      volta.searchParams.set("state", q.get("state") ?? "");
      if (ajuste.negar) volta.searchParams.set("error", "access_denied");
      else {
        const codigo = randomBytes(8).toString("hex"), cliente = novo ? `oaiapp_${randomBytes(6).toString("hex")}` : q.get("client_id") ?? "";
        codigos.set(codigo, { cliente, nonce: q.get("nonce"), desafio: q.get("code_challenge"), volta: q.get("redirect_uri") });
        volta.searchParams.set("code", codigo); volta.searchParams.set("scope", ajuste.escopos);
        if (novo) volta.searchParams.set("client_id", cliente);
      }
      res.writeHead(302, { Location: volta.toString() }).end();
      return;
    }

    if (u.pathname === "/tokens") {
      const p = new URLSearchParams(await lerCorpo(req));
      visto.tokens.push(p);
      if (p.get("grant_type") === "refresh_token") {
        if (ajuste.renovarFalha) return json(ajuste.renovarFalha === "fora_do_ar" ? 503 : 400, { error: ajuste.renovarFalha });
        // Cada chave de renovar vale uma vez só, como na de verdade.
        if (!renovacoes.delete(p.get("refresh_token") ?? "")) return json(400, { error: "refresh_token_reused" });
        return json(200, darTokens(p.get("client_id") ?? ""));
      }
      const c = codigos.get(p.get("code") ?? "");
      codigos.delete(p.get("code") ?? "");
      const bate = c && c.cliente === p.get("client_id") && c.volta === p.get("redirect_uri") && c.desafio === createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
      return bate ? json(200, darTokens(c.cliente, c.nonce)) : json(400, { error: "invalid_grant" });
    }
    if (u.pathname === "/sair") { const p = new URLSearchParams(await lerCorpo(req)); visto.saidas.push(p); renovacoes.delete(p.get("token") ?? ""); res.writeHead(200).end(); return; }

    const chave = String(req.headers.authorization ?? "").replace("Bearer ", "");
    if (!acessos.has(chave)) return json(401, { error: { code: "subscription_sharing_invalid_user", message: "invalid" } });
    if (u.pathname === "/v1/models") return json(200, { models: ajuste.modelos });
    if (u.pathname !== "/v1/responses") return json(403, { error: { code: "subscription_sharing_route_not_supported" } });

    const corpo = JSON.parse(await lerCorpo(req));
    visto.respostas.push(corpo); visto.chaves.push(chave);
    const recusado = RECUSADOS.find((k) => k in corpo) ?? (corpo.store !== false ? "store" : corpo.stream !== true ? "stream" : !Array.isArray(corpo.input) ? "input" : "");
    if (recusado) return json(400, { error: { code: "subscription_sharing_unsupported_capability", param: recusado, message: `Unsupported: ${recusado}` } });
    /** @type {Resposta} */
    const r = responder ? await responder(corpo, visto.respostas.length) : { eventos: emEventos({ ok: true }) };
    if (!r.eventos) return json(r.status ?? 500, r.corpo ?? {});
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const ev of r.eventos) res.write(`event: ${/** @type {any} */ (ev).type}\ndata: ${JSON.stringify(ev)}\n\n`);
    res.end();
  });
  await new Promise((ok) => servidor.listen(porta, "127.0.0.1", () => ok(undefined)));
  base = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (servidor.address()).port}`;
  return {
    openai: { emissor: base, autorizar: `${base}/autorizar`, tokens: `${base}/tokens`, api: `${base}/v1` }, ajuste, visto,
    /** A autorização de agora deixa de valer antes da hora. */
    cortarAcessos: () => acessos.clear(),
    fechar: () => new Promise((ok) => { servidor.closeAllConnections(); servidor.close(() => ok(undefined)); }),
  };
}

/** Uma resposta inteira, em eventos, do jeito que chega de verdade. @param {unknown} json @param {{ paginas?: string[], vazio?: boolean }} [e] */
export function emEventos(json, { paginas = [], vazio = false } = {}) {
  const texto = JSON.stringify(json);
  const itens = [
    ...(paginas.length ? [{ type: "web_search_call", id: "ws_1", status: "completed", action: { type: "search", query: "produto", sources: paginas.map((url) => ({ type: "url", url })) } }] : []),
    { type: "message", role: "assistant", content: [{ type: "output_text", text: texto, annotations: [] }] },
  ];
  return [
    { type: "response.created", response: { status: "in_progress", output: [] } },
    { type: "response.output_text.delta", delta: texto },
    ...itens.map((item, i) => ({ type: "response.output_item.done", output_index: i, item })),
    { type: "response.completed", response: { status: "completed", output: vazio ? [] : itens, usage: { input_tokens: 10, output_tokens: 5 } } },
  ];
}
