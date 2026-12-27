import { beforeEach, describe, expect, it, vi } from "vitest";
import { REGRAS_ADS } from "@/lib/domain/robo/regras-ads";
import { regrasEscritas } from "@/lib/domain/robo/regras-escritas";
import { bancoDeMemoria } from "@/lib/test/banco-de-memoria";

/** A conversa com a OpenAI de mentira: gasto somado, recusa tentada de novo uma vez e sem chave não chama. */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/empresas", () => ({ caminhoDoTime: () => "controleAcesso" }));
const responder = vi.fn();
vi.mock("@/lib/ia/openai", () => ({ responderNoFormato: (...a: unknown[]) => responder(...a) }));
const { conversar } = await import("./conversar");

const AGORA = Date.parse("2026-03-20T14:00:00-03:00");
const base = { tipo: "resposta", assunto: "nenhum", codigos: [], codigo: "", acao: "nenhuma", recorte: "nenhum", dia: "", produto: "", preco: 0, texto: "" };
const usage = { input_tokens: 5000, output_tokens: 500 };
const p = {
  pergunta: "por que a caneca piorou?", aba: "ads", hoje: "2026-03-20", conversa: [], produtos: ["Caneca"], ajuda: [], regras: regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 }),
  ads: { geral: "", campanhas: [{ id: "1", nome: "Caneca - Full", produtos: ["Caneca"], canal: "full" as const, acao: "subir_roas" as const, decisao: "Suba o ROAS.", numeros: "margem da venda direta 1,8%" }] },
};
const time = { "dono@x.com": { email: "dono@x.com", role: "owner", displayName: "Cauã" } };
let banco = bancoDeMemoria({});
beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", "chave-de-teste"); responder.mockReset();
  banco = bancoDeMemoria({ controleAcesso: time, robo_config: { saber: { professor: "dono@x.com", itens: [{ id: "a", pergunta: "Posso trocar a cor?", resposta: "Não.", por: "Cauã", em: 1 }, { id: "b", pergunta: "Recado", resposta: "Só dela.", por: "Cauã", em: 1, campanha: { id: "1", nome: "Caneca - Full" } }] } } });
});

describe("conversar", () => {
  it("leva o que ele ensinou, soma o gasto e devolve a resposta conferida", async () => {
    responder.mockResolvedValue({ ok: true, json: { ...base, texto: "A Caneca deixou 1,8% de margem." }, usage });
    expect(await conversar(banco.db, p, AGORA)).toEqual({ ok: true, r: { tipo: "resposta", texto: "A Caneca deixou 1,8% de margem.", campanhas: ["1"] } });
    const { pedido } = responder.mock.calls[0][0] as { pedido: string };
    expect(pedido).toContain("Posso trocar a cor?");
    // Recado de campanha já está na decisão dela; e-mail nenhum sai daqui.
    expect(pedido).not.toContain("Só dela.");
    expect(pedido).not.toContain("@");
    expect(banco.col("ia_config").get("uso_2026-03")).toMatchObject({ conversar: 1, usd: (5000 * 2 + 500 * 10) / 1_000_000 });
  });
  it("número inventado: tenta de novo com o motivo, e desiste na segunda", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    responder.mockResolvedValueOnce({ ok: true, json: { ...base, texto: "Deixou 40% de margem." }, usage }).mockResolvedValueOnce({ ok: true, json: { ...base, tipo: "nao_sei" }, usage });
    expect(await conversar(banco.db, p, AGORA)).toEqual({ ok: true, r: { tipo: "nao_sei" } });
    expect((responder.mock.calls[1][0] as { pedido: string }).pedido).toContain("40% não está nos fatos");
    expect(JSON.stringify(aviso.mock.calls)).not.toContain("40");
    responder.mockResolvedValue({ ok: true, json: { ...base, texto: "Deixou 40% de margem." }, usage });
    expect(await conversar(banco.db, p, AGORA)).toMatchObject({ ok: false, codigo: "recusada" });
    expect(responder).toHaveBeenCalledTimes(4);
    aviso.mockRestore();
  });
  it("sem chave ou no limite do mês, não chama a OpenAI", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    expect(await conversar(banco.db, p, AGORA)).toMatchObject({ ok: false, codigo: "sem_chave" });
    vi.stubEnv("OPENAI_API_KEY", "chave-de-teste");
    banco.col("ia_config").set("uso_2026-03", { usd: 9.99 });
    expect(await conversar(banco.db, p, AGORA)).toMatchObject({ ok: false, codigo: "limite_do_mes" });
    expect(responder).not.toHaveBeenCalled();
  });
  it("OpenAI fora do ar vira uma frase", async () => {
    responder.mockResolvedValue({ ok: false, erro: { codigo: "ocupada", texto: "A OpenAI está ocupada.", repetir: true } });
    expect(await conversar(banco.db, p, AGORA)).toEqual({ ok: false, codigo: "ocupada", texto: "A conversa livre não respondeu agora. A OpenAI está ocupada." });
  });
});
