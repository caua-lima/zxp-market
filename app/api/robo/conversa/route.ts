import { NextResponse } from "next/server";
import { erro, ok } from "@/lib/anuncio-novo/resposta";
import { requireAccess } from "@/lib/api-auth";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import { ajudaParaORobo } from "@/lib/domain/robo/ajuda";
import type { FatoDeCampanha, FatosDoAds, Turno } from "@/lib/domain/robo/conversa";
import { REGRAS_ADS, type AcaoAds } from "@/lib/domain/robo/regras-ads";
import { regrasEscritas } from "@/lib/domain/robo/regras-escritas";
import { limparTexto, MAX_PERGUNTA } from "@/lib/domain/robo/saber";
import { getAdminDb } from "@/lib/firebase/admin";
import { conversar } from "@/lib/robo/conversar";

/**
 * A pergunta que a regra não entendeu sozinha, respondida com IA. Só Master.
 *
 * Os números de Ads vêm da tela, que já leu o Mercado Livre: ler de novo aqui custaria 15
 * segundos. As regras e o que o dono ensinou são sempre os do servidor.
 *
 *   POST { pergunta, aba, conversa?, ads?, produtos?, metas } → { r }
 */
export const maxDuration = 60;

const ACOES: readonly AcaoAds[] = ["subir_roas", "baixar_roas", "subir_verba", "cortar_verba", "tirar_promocao", "esperar", "deixar", "conferir", "falar"];
const lista = (v: unknown, maximo: number): unknown[] => (Array.isArray(v) ? v.slice(0, maximo) : []);
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const nomes = (v: unknown, maximo: number) => lista(v, maximo).map((x) => limparTexto(x, 120)).filter(Boolean);

function lerAds(v: unknown): FatosDoAds | null {
  const a = obj(v), campanhas = lista(a.campanhas, 80).flatMap((x): FatoDeCampanha[] => {
    const c = obj(x), id = limparTexto(c.id, 64), nome = limparTexto(c.nome, 120), acao = ACOES.find((y) => y === c.acao), historico = limparTexto(c.historico, 1200);
    return id && nome && acao ? [{ id, nome, produtos: nomes(c.produtos, 20), canal: c.canal === "full" || c.canal === "agencias" ? c.canal : null, acao, decisao: limparTexto(c.decisao, 1500), numeros: limparTexto(c.numeros, 1200), ...(historico ? { historico } : {}) }] : [];
  });
  return campanhas.length ? { campanhas, geral: limparTexto(a.geral, 2500) } : null;
}
const margemOu = (v: unknown, padrao: number) => (typeof v === "number" && v > 0 && v < 100 ? v : padrao);

export async function POST(req: Request) {
  const gate = await requireAccess(req, { capacidade: "administrar" });
  if (gate instanceof NextResponse) return gate;
  const c = obj(await req.json().catch(() => null)), pergunta = limparTexto(c.pergunta, MAX_PERGUNTA), aba = limparTexto(c.aba, 40), metas = obj(c.metas);
  if (pergunta.length < 2) return erro(400, "falta_texto", "Escreva a pergunta.");

  const r = await conversar(getAdminDb(), {
    pergunta, aba, hoje: hojeNaOperacao(), ads: lerAds(c.ads), produtos: nomes(c.produtos, 300), ajuda: ajudaParaORobo(pergunta, aba),
    conversa: lista(c.conversa, 3).map((t): Turno => ({ pergunta: limparTexto(obj(t).pergunta, MAX_PERGUNTA), resposta: limparTexto(obj(t).resposta, 1500) })).filter((t) => t.pergunta && t.resposta),
    regras: regrasEscritas(REGRAS_ADS, { liquida: margemOu(metas.liquida, 10), bruta: margemOu(metas.bruta, 15) }, c.emTreino === true),
  });
  return r.ok ? ok({ r: r.r }) : erro(r.codigo === "sem_chave" || r.codigo === "limite_do_mes" ? 409 : 502, r.codigo, r.texto);
}
