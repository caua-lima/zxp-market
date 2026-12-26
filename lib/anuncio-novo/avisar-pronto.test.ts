import { beforeEach, describe, expect, it, vi } from "vitest";
import { categoriaVisual, rotuloDaAcaoDoAviso } from "@/lib/domain/categoria-notificacao";
import { decidirDestinatario } from "@/lib/domain/decisao-destinatario";
import { validarDeepLink } from "@/lib/domain/deep-link";
import { DEFAULT_NOTIFICATION_PREFERENCES } from "@/lib/domain/notification-preferences";
import { redigirEvento } from "@/lib/domain/notificacao-publico";
import { lerRascunho } from "@/lib/domain/anuncio/rascunho";

/** O aviso "anúncio pronto", com banco e push de mentira. */

vi.mock("server-only", () => ({}));
const time = [
  { id: "dono@x.com", data: () => ({ email: "Dono@x.com", role: "owner" }) },
  { id: "socio@x.com", data: () => ({ email: "socio@x.com", role: "partner" }) },
  { id: "colab@x.com", data: () => ({ email: "colab@x.com", role: "equipe" }) },
];
vi.mock("@/lib/firebase/admin", () => ({ getAdminDb: () => ({ collection: () => ({ get: async () => ({ docs: time }) }) }) }));
vi.mock("@/lib/empresas", () => ({ caminhoDoTime: () => "controleAcesso" }));
const publicar = vi.fn(async (..._a: unknown[]) => ({ created: true, eventId: "x", enviados: 1 }));
vi.mock("@/lib/notification-dispatch", () => ({
  criarEventoEPublicar: (...a: unknown[]) => publicar(...a),
  especDoPush: (eventId: string, type: string, payload: unknown, _r: boolean, opcoes: unknown) => ({ eventId, type, payload, opcoes }),
}));

const { avisarAnuncioPronto, textoDoPronto } = await import("./avisar-pronto");
const AGORA = Date.parse("2026-12-25T21:30:00-03:00");
const r = lerRascunho("anuncio000001", { produto: { nome: "Garrafa Térmica" }, dados: [{ nome: "Cor", valor: "Preta", situacao: "confirmado" }], preco: { venda: 90, desconto: 0, tipo: "gold_special" } });

beforeEach(() => publicar.mockClear());

describe("avisarAnuncioPronto", () => {
  it("vai só pra quem publica, com o anúncio a um toque", async () => {
    expect(await avisarAnuncioPronto(r, "colab@x.com", AGORA)).toBe(true);
    const [evento, , opcoes] = publicar.mock.calls[0] as [{ deepLink: string; dedupeKey: string; title: string; body: string }, unknown, { audiencia: string[] }];
    expect(opcoes.audiencia).toEqual(["dono@x.com"]);
    expect(evento.dedupeKey).toBe("listing_ready:anuncio000001:2026-12-25");
    expect(evento.deepLink).toBe("/?tab=criar-anuncio&item=anuncio000001&tipo=anuncio");
    // O Service Worker do aparelho aceita este endereço.
    expect(validarDeepLink(evento.deepLink, "https://app.exemplo.com")).toBe(evento.deepLink);
  });

  it("quem marcou não recebe aviso do que ele mesmo fez", async () => {
    expect(await avisarAnuncioPronto(r, "DONO@x.com", AGORA)).toBe(false);
    expect(publicar).not.toHaveBeenCalled();
  });

  it("falha no aviso não derruba a marcação", async () => {
    publicar.mockRejectedValueOnce(new Error("sem rede"));
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await avisarAnuncioPronto(r, "colab@x.com", AGORA)).toBe(false);
    erro.mockRestore();
  });

  it("o texto diz o que falta e nunca o preço", () => {
    expect(textoDoPronto(r)).toEqual({ title: "Anúncio pronto pra publicar", body: "Garrafa Térmica · Preta. 0 de 7 imagens. Falta só você publicar." });
    expect(textoDoPronto(lerRascunho("anuncio000002", {})).body).toBe("Anúncio. 0 de 7 imagens. Falta você definir o preço e publicar.");
    expect(redigirEvento({ type: "listing_ready", ...textoDoPronto(r) }).title).toBe("Anúncio pronto pra publicar");
  });

  it("encaixa no resto dos avisos: a equipe não recebe, o toggle é o de tarefas", () => {
    const decidir = (papel: "owner" | "equipe", tarefas = true) => decidirDestinatario({
      type: "listing_ready", isSummary: false, acesso: { papel, permissoesEdicao: [] }, payload: { type: "listing_ready" }, adiamentos: 0, agora: Date.parse("2026-12-25T15:00:00-03:00"),
      leitura: { estado: "ok", prefs: { ...DEFAULT_NOTIFICATION_PREFERENCES, toggles: { ...DEFAULT_NOTIFICATION_PREFERENCES.toggles, task_assigned: tarefas } } },
    } as unknown as Parameters<typeof decidirDestinatario>[0]).acao;
    expect([decidir("owner"), decidir("owner", false), decidir("equipe")]).toEqual(["enviar", "suprimir", "suprimir"]);
    expect([categoriaVisual("listing_ready"), rotuloDaAcaoDoAviso("listing_ready")]).toEqual(["tarefa", "Abrir anúncio"]);
  });
});
