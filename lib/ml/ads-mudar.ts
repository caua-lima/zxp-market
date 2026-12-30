import "server-only";
import { conferir, igual, valorDe, valorEmTexto, type CampanhaNoMl, type MudancaDeAds, type ResultadoDaMudanca } from "@/lib/domain/ads-mudar";
import { permissaoDeAds } from "@/lib/domain/token-ml";
import { log } from "@/lib/log";
import { lerCampanhasAgora, type CampanhaAgoraNoMl } from "./ads";
import { fetchML } from "./fetch-ml";

/**
 * A mudança no Mercado Livre, pela API oficial do Product Ads:
 *
 *   PUT /marketplace/advertising/{site}/product_ads/campaigns/{id}   api-version: 2
 *   { "roas_target": 17.9 }  e/ou  { "budget": 30 }     só o que mudou
 *
 * Lê antes (a campanha ainda está como a pessoa viu?), grava uma vez só, sem repetir sozinho,
 * e lê depois: o que vale é o que o ML mostra, e não o que ele respondeu.
 */
const ML_API = "https://api.mercadolibre.com";
/** Com a função perto do limite, o que falta fica para a próxima vez. */
const TEMPO_MAXIMO = 38_000;
const ESPERA_PARA_RELER = 1500;

/**
 * Visto em 30/12/2026: 401 "User does not have permission to write", com a permissão Publicidade em
 * leitura e escrita no aplicativo. O recado diz de quem é o bloqueio pelo que veio no acesso.
 */
export function recadoSemPermissao(escopos: string | null | undefined): string {
  const p = permissaoDeAds(escopos), comeco = "O Mercado Livre ainda não deixa o Dash mudar o Ads. Por enquanto, mude por lá.";
  if (p === "escrita") return `${comeco} A conexão do Dash já tem a permissão de Publicidade com escrita, então quem libera é o suporte do Mercado Livre.`;
  if (p === "nao_sei") return `${comeco} Cauã: conecte a conta de novo, no ícone de tomada no alto da tela, e tente outra vez. Se continuar, quem libera é o suporte do Mercado Livre.`;
  return `${comeco} A conexão do Dash está ${p === "leitura" ? "só com leitura em" : "sem a permissão de"} Publicidade. Cauã: conecte a conta de novo, no ícone de tomada no alto da tela.`;
}

type Resposta = { ok: true } | { ok: false; status: number | null; texto: string };
export type MudancaFeita = { mudanca: MudancaDeAds; antes: CampanhaNoMl; depois: CampanhaNoMl };
export type Aplicado = { resultados: ResultadoDaMudanca[]; feitas: MudancaFeita[]; semPermissao: boolean };

async function gravar(c: CampanhaAgoraNoMl, corpo: object, token: string): Promise<Resposta> {
  const caminhos = [`/marketplace/advertising/${c.siteId}/product_ads/campaigns/${c.id}`, `/advertising/${c.siteId}/product_ads/campaigns/${c.id}`];
  let recusa: Resposta | null = null;
  for (const caminho of caminhos) {
    const r = await fetchML(ML_API + caminho, {
      method: "PUT", cache: "no-store", body: JSON.stringify(corpo),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", "Api-Version": "2" },
    }, { maxTentativas: 1 }).catch(() => null);
    if (!r) return { ok: false, status: null, texto: "" };
    if (r.ok) return { ok: true };
    const ultima = { ok: false as const, status: r.status, texto: (await r.text().catch(() => "")).slice(0, 300) };
    log.error("ads", { mensagem: "o ML recusou a mudança da campanha", caminho: caminho.replace(c.id, "{id}"), status: r.status, resposta: ultima.texto });
    // O primeiro endereço é o do manual internacional; o segundo, o das lojas do país. Recusa de
    // acesso ou endereço que não existe num deles não diz nada do outro. Nos demais casos o ML já respondeu.
    if (![401, 403, 404, 405].includes(r.status)) return ultima;
    // Vale o "sem permissão": é mais claro que o "não existe" do outro endereço.
    if (!recusa || r.status === 401 || r.status === 403) recusa = ultima;
  }
  return recusa ?? { ok: false, status: null, texto: "" };
}

function motivoDoMl(r: { status: number | null; texto: string }): string {
  if (r.status === 429) return "O Mercado Livre pediu para esperar um pouco. Tente de novo em um minuto.";
  if (r.status == null || r.status >= 500) return "O Mercado Livre não respondeu agora. Tente de novo em um minuto.";
  if (r.status === 404 || r.status === 405) return "O Mercado Livre não aceitou mudar esta campanha por aqui. Mude por lá.";
  const dito = oQueOMlDisse(r.texto);
  return `O Mercado Livre recusou${dito ? `: ${dito}` : "."}`;
}

/** A frase e o código que o ML mandou, sem o resto do corpo. */
function oQueOMlDisse(texto: string): string {
  try {
    const j = JSON.parse(texto) as Record<string, unknown>;
    return [...new Set([j.message, j.code, j.error, j.blocked_by].filter((x): x is string => typeof x === "string" && x.trim() !== ""))].join(" · ").slice(0, 200);
  } catch { return ""; }
}

export async function aplicarNoMl(mudancas: readonly MudancaDeAds[], token: string, { agora = Date.now, esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) } = {}): Promise<Aplicado | null> {
  const comeco = agora(), antes = await lerCampanhasAgora(token);
  if (!antes) return null;

  const resultados = new Map<MudancaDeAds, ResultadoDaMudanca>(), dizer = (m: MudancaDeAds, situacao: ResultadoDaMudanca["situacao"], texto: string) => void resultados.set(m, { ...m, nome: antes.get(m.id)?.nome || m.nome, situacao, texto });
  const porCampanha = new Map<string, MudancaDeAds[]>();
  for (const m of mudancas) {
    const c = conferir(m, antes.get(m.id));
    if (c === "ja_estava") dizer(m, "ja_estava", `Já estava em ${valorEmTexto(m.campo, m.para)}.`);
    else if (c !== "aplicar") dizer(m, "recusado", c.recusa);
    else porCampanha.set(m.id, [...(porCampanha.get(m.id) ?? []), m]);
  }

  // Uma de cada vez, e ROAS e verba da mesma campanha juntos: cada gravação recomeça o aprendizado.
  const gravadas = new Map<MudancaDeAds, Resposta>();
  let semPermissao = false;
  for (const [id, delas] of porCampanha) {
    if (semPermissao || agora() - comeco > TEMPO_MAXIMO) { for (const m of delas) dizer(m, "nao_tentou", semPermissao ? "Não tentei." : "Não deu tempo. Aplique de novo."); continue; }
    const r = await gravar(antes.get(id)!, Object.fromEntries(delas.map((m) => [m.campo === "roas" ? "roas_target" : "budget", m.para])), token);
    if (!r.ok && (r.status === 401 || r.status === 403)) semPermissao = true;
    for (const m of delas) gravadas.set(m, r);
  }

  const feitas: MudancaFeita[] = [];
  if (gravadas.size) {
    const chegou = (l: Map<string, CampanhaNoMl> | null) => [...gravadas].every(([m, r]) => !r.ok || igual(valorDe(l?.get(m.id) ?? { roas: 0, verba: 0 }, m.campo), m.para));
    let depois = await lerCampanhasAgora(token);
    if (!chegou(depois)) { await esperar(ESPERA_PARA_RELER); depois = (await lerCampanhasAgora(token)) ?? depois; }
    for (const [m, r] of gravadas) {
      const c = depois?.get(m.id), a = antes.get(m.id)!;
      // Sem resposta não é "não mudou": quem diz é a releitura.
      if (c && igual(valorDe(c, m.campo), m.para)) {
        const outro = m.campo === "roas" ? "verba" : "roas", mexeuNoOutro = !gravadasTem(gravadas, m.id, outro) && !igual(valorDe(c, outro), valorDe(a, outro));
        dizer(m, "feito", mexeuNoOutro ? `Mudou, mas o Mercado Livre mexeu também ${outro === "verba" ? "na verba" : "no ROAS"}: agora está em ${valorEmTexto(outro, valorDe(c, outro))}. Confira.` : `Mudou no Mercado Livre: agora está em ${valorEmTexto(m.campo, m.para)}.`);
        feitas.push({ mudanca: m, antes: a, depois: c });
      } else if (r.ok || r.status == null) dizer(m, "sem_confirmar", r.ok ? "O Mercado Livre aceitou, mas ainda mostra o valor antigo. Confira em alguns minutos antes de tentar de novo." : "O Mercado Livre não respondeu, e a campanha continua no valor antigo. Confira em alguns minutos.");
      else dizer(m, "recusado", semPermissao && (r.status === 401 || r.status === 403) ? `O Mercado Livre não deixou o Dash mudar. Resposta dele: ${[r.status, oQueOMlDisse(r.texto)].filter(Boolean).join(", ")}.` : motivoDoMl(r));
    }
  }
  return { resultados: mudancas.map((m) => resultados.get(m)!), feitas, semPermissao };
}

const gravadasTem = (g: ReadonlyMap<MudancaDeAds, Resposta>, id: string, campo: MudancaDeAds["campo"]) => [...g.keys()].some((m) => m.id === id && m.campo === campo);
