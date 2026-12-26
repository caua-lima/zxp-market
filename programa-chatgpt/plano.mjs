// @ts-check
import { OPENAI } from "./config.mjs";

/**
 * O pedido do Dash, feito com o plano da pessoa.
 *
 * A OpenAI aceita texto e pesquisa na internet neste caminho. Imagem, não. Ela
 * também recusa alguns campos que aceita com chave (limite de tokens, de buscas),
 * então o pedido daqui é mais curto que o de `lib/ia/openai.ts`.
 *
 * Quem entende a resposta é o Dash: o programa só leva e traz.
 *
 * @typedef {import("./login.mjs").Erro} Erro
 * @typedef {{ pedido: string, esquema: Record<string, unknown>, nome: string, fotos?: string[], esforco?: "low" | "medium" | "high", pesquisar?: boolean, modelo: string }} Pedido
 * @typedef {{ ok: true, modelo: string, resposta: { status: string, output: unknown[] } } | { ok: false, erro: Erro }} Saida
 * @typedef {{ status: number, codigo: string, param: string, mensagem: string }} Recusa
 */

const PRAZO = 9 * 60_000;
const HORA = 60 * 60_000;
const esperar = (/** @type {number} */ ms) => new Promise((ok) => setTimeout(ok, ms));
/** @param {any} v @returns {Record<string, any>} */
const obj = (v) => (v && typeof v === "object" ? v : {});

/** @type {Record<string, Omit<Erro, "codigo">>} */
const FRASES = {
  limite_do_plano: { texto: "O ChatGPT avisou que chegou no limite de uso. Pode ser o do seu plano ou o que você deu pra este programa. Veja qual foi no uso do ChatGPT.", repetir: false },
  sem_login: { texto: "O ChatGPT não reconheceu o login. Abra a página do programa e entre de novo.", repetir: false },
  sem_permissao: { texto: "A OpenAI não deixa usar esta conta do ChatGPT num programa. Faça copiando e colando.", repetir: false },
  bloqueada: { texto: "O filtro da OpenAI recusou este pedido. Mude o texto ou a foto e tente de novo.", repetir: false },
  ocupada: { texto: "O ChatGPT está ocupado agora. Espere um minuto e tente de novo.", repetir: true },
  indisponivel: { texto: "O ChatGPT não respondeu. Tente de novo em instantes.", repetir: true },
  pedido: { texto: "O ChatGPT não aceitou o pedido.", repetir: false },
};
/** @param {string} codigo @returns {{ ok: false, erro: Erro }} */
const falha = (codigo, mais = "") => ({ ok: false, erro: { codigo, ...FRASES[codigo], ...(mais ? { texto: `${FRASES[codigo].texto} ${mais}` } : {}) } });

/** @param {Recusa} r */
export function traduzir({ status, codigo, mensagem }) {
  if (codigo === "subscription_sharing_usage_limit_exceeded") return falha("limite_do_plano");
  if (codigo === "subscription_sharing_user_not_eligible") return falha("sem_permissao");
  if (/moderation|content_policy|cyber_policy/.test(codigo)) return falha("bloqueada");
  if (status === 401) return falha("sem_login");
  if (codigo === "rate_limit_exceeded" || status === 429) return falha("ocupada");
  if (status === 0 || status >= 500) return falha("indisponivel");
  const disse = mensagem ? `Ele disse: "${mensagem.replace(/\s+/g, " ").slice(0, 200)}"` : "";
  return status === 403 ? falha("sem_permissao", disse) : falha("pedido", disse);
}

/** @param {Pedido} p @param {string} modelo */
export const montarCorpo = (p, modelo) => ({
  model: modelo, store: false, stream: true, reasoning: { effort: p.esforco ?? "medium" },
  input: [{ role: "user", content: [{ type: "input_text", text: p.pedido }, ...(p.fotos ?? []).map((image_url) => ({ type: "input_image", image_url, detail: "high" }))] }],
  text: { format: { type: "json_schema", name: p.nome, strict: true, schema: p.esquema } },
  // Lojas do Brasil primeiro, e a lista de páginas abertas: é com ela que o Dash confere se o link existe.
  ...(p.pesquisar ? { tools: [{ type: "web_search", search_context_size: "medium", user_location: { type: "approximate", country: "BR" } }], include: ["web_search_call.action.sources"] } : {}),
});

/**
 * A OpenAI ainda está liberando este caminho aos poucos e diz qual campo não
 * aceitou. O que é só capricho sai e o pedido vai de novo; sem o formato fixo, ele
 * vai escrito no fim. `null` quando o que ela recusou é o próprio pedido.
 *
 * @param {Record<string, any>} corpo @param {string} param
 */
export function semOQueNaoAceita(corpo, param) {
  const c = { ...corpo }, { content } = corpo.input[0];
  if (/^include/.test(param) && c.include) delete c.include;
  else if (/^reasoning/.test(param) && c.reasoning) delete c.reasoning;
  else if (/detail$/.test(param) && content.some((/** @type {any} */ i) => i.detail)) c.input = [{ role: "user", content: content.map((/** @type {any} */ { detail: _, ...i }) => i) }];
  else if (/^tools.*(?:location|context_size)/.test(param) && c.tools?.[0].search_context_size) c.tools = [{ type: "web_search" }];
  else if (/^text/.test(param) && c.text) {
    const formato = `\n\nFORMATO DA RESPOSTA\nResponda só com um JSON que siga este esquema, sem nenhum texto antes ou depois:\n${JSON.stringify(c.text.format.schema)}`;
    c.input = [{ role: "user", content: content.map((/** @type {any} */ i, /** @type {number} */ n) => (n === 0 ? { ...i, text: i.text + formato } : i)) }];
    delete c.text;
  } else return null;
  return c;
}

/** Os eventos da OpenAI, um por vez: blocos de linhas `data:` separados por linha em branco. @param {AsyncIterable<Uint8Array>} corpo */
export async function* lerEventos(corpo) {
  const texto = new TextDecoder();
  let resto = "";
  for await (const pedaco of corpo) {
    resto += texto.decode(pedaco, { stream: true });
    const blocos = resto.split(/\r?\n\r?\n/);
    resto = blocos.pop() ?? "";
    for (const b of blocos) {
      const dados = b.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!dados || dados === "[DONE]") continue;
      try { yield /** @type {Record<string, any>} */ (JSON.parse(dados)); } catch { /* evento que não é JSON não traz nada pra nós */ }
    }
  }
}

/**
 * @param {{ login: Pick<import("./login.mjs").Login, "token">, api?: string, buscar?: typeof fetch, pausa?: number, agora?: () => number }} e
 */
export function criarPlano({ login, api = OPENAI.api, buscar = fetch, pausa = 4_000, agora = Date.now }) {
  /** @type {{ em: number, token: string, slugs: string[] } | null} */
  let modelos = null;

  /** O modelo que o Dash usa, se a conta tem. Senão, o primeiro da lista dela. @param {string} preferido @param {string} token @param {AbortSignal} sinal */
  async function modeloDaConta(preferido, token, sinal) {
    if (!modelos || modelos.token !== token || agora() - modelos.em > HORA) {
      const r = await buscar(`${api}/models`, { headers: { Authorization: `Bearer ${token}` }, signal: sinal }).then((x) => (x.ok ? x.json() : null), () => null);
      const lista = Array.isArray(r?.models) ? r.models : [];
      const slugs = lista.filter((/** @type {any} */ m) => m?.visibility === "list" && typeof m.slug === "string").map((/** @type {any} */ m) => m.slug);
      // Sem a lista, tenta o de sempre: a resposta do pedido diz se não pode.
      if (!slugs.length) return preferido;
      modelos = { em: agora(), token, slugs };
    }
    return modelos.slugs.includes(preferido) ? preferido : modelos.slugs[0];
  }

  /** @param {Record<string, unknown>} corpo @param {string} token @param {AbortSignal} sinal @returns {Promise<{ ok: true, resposta: { status: string, output: unknown[] } } | ({ ok: false } & Recusa)>} */
  async function mandar(corpo, token, sinal) {
    const naoDeu = (/** @type {number} */ status, /** @type {any} */ e) => ({ ok: /** @type {const} */ (false), status, codigo: String(obj(e).code ?? ""), param: String(obj(e).param ?? ""), mensagem: String(obj(e).message ?? "") });
    try {
      const r = await buscar(`${api}/responses`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "text/event-stream" }, body: JSON.stringify(corpo), signal: sinal });
      if (!r.ok || !r.body) {
        // Antes de a resposta começar, o erro pode vir só como { detail: "..." }.
        const j = obj(await r.json().catch(() => null));
        return naoDeu(r.status, j.error ?? { message: typeof j.detail === "string" ? j.detail : "" });
      }
      /** @type {unknown[]} */
      const itens = [];
      for await (const ev of lerEventos(/** @type {any} */ (r.body))) {
        if (ev.type === "response.output_item.done") itens.push(ev.item);
        else if (ev.type === "response.completed" || ev.type === "response.incomplete") {
          const { output } = obj(ev.response);
          return { ok: true, resposta: { status: ev.type === "response.completed" ? "completed" : "incomplete", output: Array.isArray(output) && output.length ? output : itens } };
        } else if (ev.type === "response.failed") return naoDeu(200, obj(ev.response).error);
        else if (ev.type === "error") return naoDeu(200, ev.error ?? ev);
      }
    } catch { /* caiu no meio ou passou do prazo: sem resposta */ }
    return naoDeu(0, null);
  }

  return {
    /** @param {Pedido} p @param {AbortSignal} parar @returns {Promise<Saida>} */
    async responder(p, parar) {
      const sinal = AbortSignal.any([parar, AbortSignal.timeout(PRAZO)]);
      let t = await login.token();
      if (!t.ok) return t;
      const modelo = await modeloDaConta(p.modelo, t.token, sinal);
      /** @type {Record<string, any>} */
      let corpo = montarCorpo(p, modelo);
      let renovou = false, insistiu = false;
      for (;;) {
        const r = await mandar(corpo, t.token, sinal);
        if (r.ok) return { ok: true, modelo, resposta: r.resposta };
        if (sinal.aborted) return falha("indisponivel");
        if (r.status === 401 && !renovou) {
          renovou = true;
          t = await login.token(true);
          if (!t.ok) return t;
          continue;
        }
        const menor = r.codigo === "subscription_sharing_unsupported_capability" ? semOQueNaoAceita(corpo, r.param) : null;
        if (menor) { corpo = menor; continue; }
        const saida = traduzir(r);
        // Uma vez só, e só pro que é passageiro: insistir com o limite estourado não adianta.
        if (!saida.erro.repetir || insistiu) return saida;
        insistiu = true;
        await esperar(pausa);
      }
    },
  };
}

/** @typedef {ReturnType<typeof criarPlano>} Plano */
