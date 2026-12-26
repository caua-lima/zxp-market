// @ts-check
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { NOME, OPENAI } from "./config.mjs";

/**
 * O login oficial da OpenAI pra programas que rodam no computador da pessoa
 * (https://developers.openai.com/siwc/token-sharing-open-source).
 *
 * A pessoa entra na página da OpenAI, no navegador dela: a senha nunca passa por
 * aqui. O que volta é uma autorização pra usar o plano, que ela pode cortar
 * quando quiser em ChatGPT › Configurações. Não dá acesso às conversas.
 *
 * @typedef {import("./cofre.mjs").Conta} Conta
 * @typedef {{ codigo: string, texto: string, repetir: boolean }} Erro
 */

export const PLANO = "chatgpt.tokens.use.direct";
const ESCOPOS = `openid profile email offline_access resource.invoke ${PLANO}`;
/** O que vai no lugar do número do programa na primeira vez. O verdadeiro volta com a resposta. */
const PRIMEIRA_VEZ = "dynamic_agent_client";
const PRAZO_DO_LOGIN = 15 * 60_000;
/** Renova um pouco antes de vencer: um pedido longo não pode começar com a autorização no fim. */
const FOLGA = 5 * 60_000;
/** A OpenAI não aceita mais esta autorização: só entrando de novo. Qualquer outra falha é passageira. */
const ACABOU = new Set(["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"]);

const sorteio = () => randomBytes(32).toString("base64url");
/** @param {string} t */
const abrirParte = (t) => JSON.parse(Buffer.from(t, "base64url").toString("utf8"));
/** @param {string} codigo @param {string} texto @returns {{ ok: false, erro: Erro }} */
const falha = (codigo, texto, repetir = false) => ({ ok: false, erro: { codigo, texto, repetir } });
const ENTRE = "O programa está sem login. Abra a página dele e entre com o ChatGPT.";

/**
 * @param {{ cofre: import("./cofre.mjs").Cofre, endereco: string, openai?: typeof OPENAI, buscar?: typeof fetch, agora?: () => number }} e
 */
export function criarLogin({ cofre, endereco, openai = OPENAI, buscar = fetch, agora = Date.now }) {
  const volta = `${endereco}/auth/callback`;
  /** @type {Map<string, { nonce: string, segredo: string, cliente: string | null, ate: number }>} */
  const pendentes = new Map();
  /** @type {Promise<{ jwks_uri: string, revocation_endpoint: string }> | null} */
  let descoberta = null;
  /** @type {Promise<{ ok: true, token: string } | { ok: false, erro: Erro }> | null} */
  let renovando = null;

  const ativa = () => { const g = cofre.ler(); return g.contas.find((c) => c.cliente === g.ativa) ?? null; };
  /** @param {string} cliente @param {Partial<Conta>} campos */
  const mudarConta = (cliente, campos) => cofre.mudar((g) => ({ ...g, contas: g.contas.map((c) => (c.cliente === cliente ? { ...c, ...campos } : c)) }));

  /** Os outros endereços da OpenAI, que ela publica. Só vale o que for do domínio dela. */
  function enderecos() {
    descoberta ??= buscar(`${openai.emissor}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(20_000) }).then(async (r) => {
      const d = await r.json();
      for (const u of [d.jwks_uri, d.revocation_endpoint]) if (new URL(u).origin !== openai.emissor) throw new Error("endereço de fora da OpenAI");
      return d;
    });
    descoberta.catch(() => { descoberta = null; });
    return descoberta;
  }

  /** @param {Record<string, string>} campos */
  async function pedirTokens(campos) {
    try {
      const r = await buscar(openai.tokens, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ ...campos, resource: openai.api }), signal: AbortSignal.timeout(30_000) });
      const j = await r.json().catch(() => null);
      return r.ok && typeof j?.access_token === "string" ? { ok: /** @type {const} */ (true), j } : { ok: /** @type {const} */ (false), codigo: String(j?.error?.code ?? j?.error ?? ""), status: r.status };
    } catch { return { ok: /** @type {const} */ (false), codigo: "sem_rede", status: 0 }; }
  }
  /** @param {any} j @param {string} antes @returns {import("./cofre.mjs").Tokens} */
  const emTokens = (j, antes = "") => ({ acesso: j.access_token, renovar: String(j.refresh_token ?? antes), venceEm: agora() + (Number(j.expires_in) || 3600) * 1000 });

  /** Quem entrou, provado pela assinatura da OpenAI. Qualquer coisa fora do lugar derruba o login. @param {string} token @param {{ cliente: string, nonce: string }} e */
  async function quemE(token, { cliente, nonce }) {
    const [cabeca, corpo, assinatura] = String(token).split("."), c = abrirParte(cabeca);
    if (c.alg !== "RS256" || !c.kid) throw new Error("assinatura de outro tipo");
    const { keys } = await buscar((await enderecos()).jwks_uri, { signal: AbortSignal.timeout(20_000) }).then((r) => r.json());
    const chave = keys.find((/** @type {any} */ k) => k.kid === c.kid && k.kty === "RSA");
    if (!chave || !verify("RSA-SHA256", Buffer.from(`${cabeca}.${corpo}`), createPublicKey({ key: chave, format: "jwk" }), Buffer.from(assinatura, "base64url"))) throw new Error("assinatura errada");
    const d = abrirParte(corpo), pra = [d.aud].flat(), segundos = agora() / 1000;
    if (d.iss !== openai.emissor || !pra.includes(cliente) || (pra.length > 1 && d.azp !== cliente)) throw new Error("login de outro programa");
    if (!(d.exp > segundos - 5) || !(d.iat < segundos + 300)) throw new Error("login vencido");
    if (d.nonce !== nonce || typeof d.sub !== "string" || !d.sub) throw new Error("login de outra tentativa");
    return { pessoa: /** @type {string} */ (d.sub), email: typeof d.email === "string" ? d.email : "" };
  }

  async function renovar() {
    const conta = ativa();
    if (!conta?.tokens) return falha("sem_login", ENTRE);
    const r = await pedirTokens({ grant_type: "refresh_token", client_id: conta.cliente, refresh_token: conta.tokens.renovar });
    // Entrou de novo no meio da renovação: vale o login novo.
    const agoraTem = ativa()?.tokens;
    if (agoraTem && agoraTem.renovar !== conta.tokens.renovar) return { ok: /** @type {const} */ (true), token: agoraTem.acesso };
    if (r.ok) {
      const tokens = emTokens(r.j, conta.tokens.renovar);
      mudarConta(conta.cliente, { tokens, ...(typeof r.j.scope === "string" ? { escopos: r.j.scope.split(" ") } : {}) });
      return { ok: /** @type {const} */ (true), token: tokens.acesso };
    }
    if (!ACABOU.has(r.codigo)) return falha("indisponivel", "A OpenAI não respondeu na hora de renovar o login. Tente de novo em instantes.", true);
    mudarConta(conta.cliente, { tokens: null });
    return falha("sem_login", "O login do ChatGPT venceu. Abra a página do programa e entre de novo.");
  }

  return {
    /** O endereço da página da OpenAI onde a pessoa entra. Conta que já entrou uma vez volta com o mesmo registro. @param {string} [cliente] */
    comecar(cliente) {
      const g = cofre.ler(), conta = g.contas.find((c) => c.cliente === cliente), state = sorteio(), nonce = sorteio(), segredo = sorteio();
      for (const [k, p] of pendentes) if (p.ate < agora()) pendentes.delete(k);
      pendentes.set(state, { nonce, segredo, cliente: conta?.cliente ?? null, ate: agora() + PRAZO_DO_LOGIN });
      const p = new URLSearchParams({
        client_id: conta?.cliente ?? PRIMEIRA_VEZ, ext_agent_host_id: g.mac, response_type: "code", redirect_uri: volta, scope: ESCOPOS, resource: openai.api,
        state, nonce, code_challenge_method: "S256", code_challenge: createHash("sha256").update(segredo).digest("base64url"),
        ...(conta ? {} : { agent_name_hint: NOME }), ...(conta?.email ? { login_hint: conta.email } : {}), ...(conta?.id ? { id_token_hint: conta.id } : {}),
        // Entrou antes sem deixar usar o plano: só aí a pergunta aparece outra vez.
        ...(conta && !conta.escopos.includes(PLANO) ? { prompt: "consent" } : {}),
      });
      return `${openai.autorizar}?${p.toString().replaceAll("+", "%20")}`;
    },

    /** A volta da OpenAI. @param {URLSearchParams} q @returns {Promise<{ ok: true, primeira: boolean } | { ok: false, texto: string }>} */
    async terminar(q) {
      const state = q.get("state") ?? "", p = pendentes.get(state);
      pendentes.delete(state);
      if (!p || p.ate < agora()) return { ok: false, texto: "Este login venceu. Clique pra entrar de novo." };
      if (q.has("iss") && q.get("iss") !== openai.emissor) return { ok: false, texto: "A resposta não veio da OpenAI. Entre de novo." };
      if (q.get("error") === "access_denied") return { ok: false, texto: "Você não autorizou, então nada mudou." };
      const codigo = q.get("code"), volto = q.get("client_id"), cliente = p.cliente ?? volto;
      if (q.has("error") || !codigo || !cliente || cliente === PRIMEIRA_VEZ || (p.cliente && volto && volto !== p.cliente)) return { ok: false, texto: "A OpenAI não terminou o login. Entre de novo." };

      const r = await pedirTokens({ grant_type: "authorization_code", client_id: cliente, code: codigo, code_verifier: p.segredo, redirect_uri: volta });
      if (!r.ok) return { ok: false, texto: r.codigo === "sem_rede" ? "Sem resposta da OpenAI. Confira a internet e entre de novo." : "A OpenAI não aceitou este login. Entre de novo." };
      let quem;
      try { quem = await quemE(r.j.id_token, { cliente, nonce: p.nonce }); } catch { return { ok: false, texto: "Não consegui conferir se este login é da OpenAI, então não guardei nada. Entre de novo." }; }

      const g = cofre.ler(), antes = g.contas.find((c) => c.cliente === cliente);
      if (antes && antes.pessoa !== quem.pessoa) return { ok: false, texto: "Você entrou com uma conta diferente da que escolheu. Use o botão de outra conta." };
      const conta = { cliente, ...quem, escopos: String(r.j.scope ?? "").split(" ").filter(Boolean), id: r.j.id_token, tokens: emTokens(r.j) };
      cofre.mudar((x) => ({ ...x, ativa: cliente, contas: [...x.contas.filter((c) => c.cliente !== cliente), conta] }));
      return { ok: true, primeira: !antes };
    },

    /** A autorização de agora, renovada se precisar. Dois pedidos juntos esperam a mesma renovação: a chave de renovar só vale uma vez. */
    async token(renovarJa = false) {
      const c = ativa();
      if (!c?.tokens) return falha("sem_login", ENTRE);
      if (!c.escopos.includes(PLANO)) return falha("sem_plano", "Você entrou, mas não deixou o programa usar o seu plano. Abra a página dele e libere.");
      if (!renovarJa && c.tokens.venceEm - FOLGA > agora()) return { ok: /** @type {const} */ (true), token: c.tokens.acesso };
      renovando ??= renovar().finally(() => { renovando = null; });
      return renovando;
    },

    /** Encerra na OpenAI e apaga daqui. O registro da conta fica, pra entrar de novo com o mesmo. */
    async sair() {
      await renovando;
      const c = ativa();
      if (!c) return { confirmado: true };
      let confirmado = !c.tokens;
      for (let vez = 0; vez < 2 && !confirmado; vez++) {
        confirmado = await enderecos().then((d) => buscar(d.revocation_endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: c.tokens?.renovar ?? "", token_type_hint: "refresh_token", client_id: c.cliente }), signal: AbortSignal.timeout(15_000) })).then((r) => r.ok, () => false);
      }
      cofre.mudar((g) => ({ ...g, ativa: null, contas: g.contas.map((x) => (x.cliente === c.cliente ? { ...x, id: "", tokens: null } : x)) }));
      return { confirmado };
    },

    /** Pra tela: nunca leva token. */
    situacao() {
      const g = cofre.ler(), c = ativa(), dentro = Boolean(c?.tokens);
      return {
        login: /** @type {"ligado" | "sem_plano" | "sem_login"} */ (!dentro ? "sem_login" : c?.escopos.includes(PLANO) ? "ligado" : "sem_plano"),
        email: dentro ? c?.email ?? "" : "", ativa: g.ativa,
        contas: g.contas.map((x) => ({ cliente: x.cliente, email: x.email })),
      };
    },
  };
}

/** @typedef {ReturnType<typeof criarLogin>} Login */
