import { describe, expect, it } from "vitest";
import { abaQueEspera, resumoDaEspera,
  AGENTE_MENSAGERIA_MLB,
  LIMITE_MENSAGEM_PADRAO,
  TRAVA_ENVIO_MS,
  aguardandoResposta,
  audienciaDoAtendimento,
  chaveDaTrava,
  conteudoDoAvisoDeMensagem,
  conteudoDoAvisoDePergunta,
  conversaAceitaResposta,
  decidirTrava,
  dedupeDaMensagem,
  dedupeDaPergunta,
  destinatarioDaResposta,
  explicarErroDoML,
  idDeEnvioValido,
  lerConversa,
  lerMensagem,
  lerPergunta,
  naoRespondidas,
  lerComprador,
  perguntaAberta,
  primeiroNome,
  rotaDeEnvio,
  saudacao,
  trecho,
  validarTextoDaResposta,
} from "./atendimento";

/**
 * Respostas do ML montadas à mão, no formato da documentação oficial. Ids e
 * textos são inventados — nenhum teste fala com o ML, e nenhum dado de
 * comprador real entra no repositório.
 */
const LOJA = "2420261535";
const COMPRADOR = "111222333";

const perguntaDoML = (over: Record<string, unknown> = {}) => ({
  id: 13456789012,
  seller_id: Number(LOJA),
  text: "Tem na cor azul?",
  status: "UNANSWERED",
  item_id: "MLB1234567890",
  date_created: "2026-12-08T10:15:00.000-03:00",
  hold: false,
  deleted_from_listing: false,
  answer: null,
  from: { id: Number(COMPRADOR) },
  ...over,
});

const msg = (id: string, de: string, para: string, criada: string, texto = "oi") => ({
  id,
  from: { user_id: de },
  to: { user_id: para },
  text: texto,
  status: "available",
  message_date: { created: criada, received: criada, available: criada, notified: criada, read: null },
  message_resources: [{ id: "2000009876543210", name: "packs" }, { id: LOJA, name: "sellers" }],
});

describe("perguntas", () => {
  it("lê a pergunta como o ML devolve (api_version=4)", () => {
    const p = lerPergunta(perguntaDoML());
    expect(p).toMatchObject({
      id: "13456789012", texto: "Tem na cor azul?", itemId: "MLB1234567890",
      vendedorId: LOJA, compradorId: COMPRADOR, status: "UNANSWERED", resposta: null,
    });
    expect(p?.criadaEm).toBe(Date.parse("2026-12-08T10:15:00.000-03:00"));
  });

  it("lê a resposta quando já há uma", () => {
    const p = lerPergunta(perguntaDoML({ status: "ANSWERED", answer: { text: "Tem sim!", status: "ACTIVE", date_created: "2026-12-08T11:00:00.000-03:00" } }));
    expect(p?.resposta).toMatchObject({ texto: "Tem sim!", status: "ACTIVE" });
    expect(perguntaAberta(p!)).toBe(false);
  });

  it("id que não é número não é pergunta", () => {
    expect(lerPergunta({ id: "../x" })).toBeNull();
    expect(lerPergunta(null)).toBeNull();
    expect(lerPergunta([])).toBeNull();
  });

  it("só UNANSWERED espera resposta — banida, apagada e fechada não", () => {
    for (const status of ["ANSWERED", "BANNED", "CLOSED_UNANSWERED", "DELETED", "DISABLED", "UNDER_REVIEW"]) {
      expect(perguntaAberta({ status }), status).toBe(false);
    }
    expect(perguntaAberta({ status: "UNANSWERED" })).toBe(true);
  });

  it("uma pergunta, um aviso: a chave é o id da pergunta", () => {
    expect(dedupeDaPergunta("13456789012")).toBe("question_new:13456789012");
  });

  it("o aviso diz o produto e a pergunta, cortada numa linha", () => {
    const longa = "pergunta ".repeat(40);
    const c = conteudoDoAvisoDePergunta("Erva-Mate 1kg", longa);
    expect(c.title).toBe("Nova pergunta de comprador");
    expect(c.body.startsWith("Erva-Mate 1kg: “")).toBe(true);
    expect(c.body.length).toBeLessThan(220);
    expect(conteudoDoAvisoDePergunta("", "Oi")).toEqual({ title: "Nova pergunta de comprador", body: "“Oi”" });
  });
});

describe("mensagens pós-venda — leitura", () => {
  it("formato novo (messages[]): pega a mensagem, o pack e as datas", () => {
    const m = lerMensagem({ paging: { total: 1 }, messages: [msg("0a1b2c3d4e5f6071", AGENTE_MENSAGERIA_MLB, LOJA, "2026-12-08T09:00:00Z", "Quando chega?")] });
    expect(m).toMatchObject({ id: "0a1b2c3d4e5f6071", de: AGENTE_MENSAGERIA_MLB, para: LOJA, texto: "Quando chega?", packId: "2000009876543210", status: "available" });
  });

  it("formato antigo (message_id, text.plain, resource_id)", () => {
    const m = lerMensagem({
      message_id: "fedcba9876543210", from: { user_id: COMPRADOR }, to: { user_id: LOJA },
      text: { plain: "Chegou quebrado" }, resource: "orders", resource_id: "2000001111111111", status: "available",
      date_created: "2026-12-08T09:00:00Z",
    });
    expect(m).toMatchObject({ id: "fedcba9876543210", texto: "Chegou quebrado", packId: "2000001111111111" });
  });

  it("venda sem pack: usa o pedido no lugar (a doc manda)", () => {
    const sem = { ...msg("0a1b2c3d4e5f6071", COMPRADOR, LOJA, "2026-12-08T09:00:00Z"), message_resources: [{ id: "2000002222222222", name: "orders" }] };
    expect(lerMensagem(sem)?.packId).toBe("2000002222222222");
  });

  it("conversa: em ordem cronológica, com o limite e o caminho de envio", () => {
    const c = lerConversa({
      conversation_status: { path: "/packs/2000009876543210/sellers/2420261535/conversations/post_sale", status: "active", substatus: null },
      paging: { total: 2 },
      seller_max_message_length: 350,
      messages: [
        msg("0000000000000002", LOJA, AGENTE_MENSAGERIA_MLB, "2026-12-08T10:00:00Z", "Já despachamos"),
        msg("0000000000000001", AGENTE_MENSAGERIA_MLB, LOJA, "2026-12-08T09:00:00Z", "Quando chega?"),
      ],
    });
    expect(c.mensagens.map((m) => m.id)).toEqual(["0000000000000001", "0000000000000002"]);
    expect(c).toMatchObject({ status: "active", limite: 350, total: 2 });
    expect(c.caminho).toContain("/conversations/post_sale");
  });

  it("conversa sem limite declarado usa o da doc", () => {
    expect(lerConversa({ messages: [] }).limite).toBe(LIMITE_MENSAGEM_PADRAO);
    expect(lerConversa(null)).toMatchObject({ mensagens: [], status: "desconhecido" });
  });
});

describe("mensagens não respondidas — o filtro da tela de pós-venda do ML", () => {
  const doComprador = lerMensagem(msg("0000000000000001", AGENTE_MENSAGERIA_MLB, LOJA, "2026-12-08T09:00:00Z"))!;
  const daLoja = lerMensagem(msg("0000000000000002", LOJA, AGENTE_MENSAGERIA_MLB, "2026-12-08T10:00:00Z"))!;
  const deNovo = lerMensagem(msg("0000000000000003", AGENTE_MENSAGERIA_MLB, LOJA, "2026-12-08T11:00:00Z"))!;

  it("aguarda quando a ÚLTIMA mensagem é do comprador", () => {
    expect(aguardandoResposta([doComprador], LOJA)).toBe(true);
    expect(aguardandoResposta([doComprador, daLoja], LOJA)).toBe(false);
    expect(aguardandoResposta([doComprador, daLoja, deNovo], LOJA)).toBe(true);
    expect(aguardandoResposta([], LOJA)).toBe(false);
  });

  it("conta só as do comprador depois da última resposta", () => {
    expect(naoRespondidas([doComprador, daLoja, deNovo], LOJA)).toBe(1);
    expect(naoRespondidas([doComprador, deNovo], LOJA)).toBe(2);
    expect(naoRespondidas([doComprador, daLoja], LOJA)).toBe(0);
  });
});

describe("pra onde vai a resposta", () => {
  const conversa = (caminho: string | null, de: string) => ({
    caminho,
    mensagens: [lerMensagem(msg("0000000000000001", de, LOJA, "2026-12-08T09:00:00Z"))!],
  });

  it("conversa intermediada (MLB desde 02/02/2026): vai pro agente do ML", () => {
    expect(destinatarioDaResposta(conversa("/packs/1/sellers/2/conversations/post_sale", AGENTE_MENSAGERIA_MLB), LOJA)).toBe(AGENTE_MENSAGERIA_MLB);
    expect(rotaDeEnvio("2000009876543210", LOJA, "/packs/1/sellers/2/conversations/post_sale"))
      .toBe(`/messages/packs/2000009876543210/sellers/${LOJA}/conversations/post_sale?tag=post_sale`);
  });

  it("conversa antiga: vai pra quem falou com a loja, pela rota do pack", () => {
    expect(destinatarioDaResposta(conversa(null, COMPRADOR), LOJA)).toBe(COMPRADOR);
    expect(rotaDeEnvio("2000009876543210", LOJA, null)).toBe(`/messages/packs/2000009876543210/sellers/${LOJA}?tag=post_sale`);
  });

  it("ninguém falou com a loja: não há pra quem mandar (o vendedor não inicia conversa)", () => {
    expect(destinatarioDaResposta({ caminho: null, mensagens: [] }, LOJA)).toBeNull();
    expect(destinatarioDaResposta({ caminho: null, mensagens: [lerMensagem(msg("0000000000000001", LOJA, COMPRADOR, "2026-12-08T09:00:00Z"))!] }, LOJA)).toBeNull();
  });

  it("conversa bloqueada não aceita resposta", () => {
    expect(conversaAceitaResposta({ status: "blocked" })).toBe(false);
    expect(conversaAceitaResposta({ status: "active" })).toBe(true);
  });

  it("uma mensagem, um aviso", () => {
    expect(dedupeDaMensagem("0a1b2c3d4e5f6071")).toBe("message_new:0a1b2c3d4e5f6071");
    expect(conteudoDoAvisoDeMensagem("Kit 3 un", "").body).toContain("sem texto");
  });
});

describe("texto da resposta", () => {
  it("vazio e só espaço: pede o texto", () => {
    expect(validarTextoDaResposta("   ", 350)).toMatchObject({ ok: false, motivo: "vazio" });
    expect(validarTextoDaResposta(undefined, 350)).toMatchObject({ ok: false, motivo: "vazio" });
  });

  it("CRLF vira LF e caractere de controle sai — os dois o ML recusa com 403", () => {
    expect(validarTextoDaResposta("Oi\r\ntudo bem\u0085?\u0007", 350)).toEqual({ ok: true, texto: "Oi\ntudo bem?" });
  });

  it("passa do limite: diz o limite e quanto tem", () => {
    const r = validarTextoDaResposta("a".repeat(351), 350);
    expect(r).toMatchObject({ ok: false, motivo: "longo" });
    if (!r.ok) expect(r.mensagem).toContain("350");
    expect(validarTextoDaResposta("a".repeat(350), 350).ok).toBe(true);
  });

  it("na mensagem, '<' colado em letra é recusado aqui — não é trocado em silêncio", () => {
    expect(validarTextoDaResposta("A<B", 350, { mensagem: true })).toMatchObject({ ok: false, motivo: "marcacao" });
    expect(validarTextoDaResposta("a</>b", 350, { mensagem: true })).toMatchObject({ ok: false, motivo: "marcacao" });
    expect(validarTextoDaResposta("preço < 100", 350, { mensagem: true }).ok).toBe(true);
    // Na pergunta a regra não existe.
    expect(validarTextoDaResposta("A<B", 2000).ok).toBe(true);
  });
});

describe("trava de envio — uma resposta por toque", () => {
  const AGORA = 1_800_000_000_000;

  it("sem trava ou com falha anterior: toma", () => {
    expect(decidirTrava(null, AGORA, "pergunta")).toBe("tomar");
    expect(decidirTrava({ estado: "falhou", em: AGORA - 1000 }, AGORA, "mensagem")).toBe("tomar");
  });

  it("já enviada: nunca manda de novo", () => {
    expect(decidirTrava({ estado: "enviada", em: AGORA - 10 * TRAVA_ENVIO_MS }, AGORA, "pergunta")).toBe("ja_enviada");
    expect(decidirTrava({ estado: "enviada", em: AGORA }, AGORA, "mensagem")).toBe("ja_enviada");
  });

  it("enviando há pouco (duplo toque, duas pessoas): espera", () => {
    expect(decidirTrava({ estado: "enviando", em: AGORA - 5_000 }, AGORA, "pergunta")).toBe("em_andamento");
    expect(decidirTrava({ estado: "enviando", em: AGORA - 5_000 }, AGORA, "mensagem")).toBe("em_andamento");
  });

  it("enviando vencida: pergunta toma (o ML recusa a segunda resposta); mensagem fica incerta", () => {
    const vencida = { estado: "enviando" as const, em: AGORA - TRAVA_ENVIO_MS - 1 };
    expect(decidirTrava(vencida, AGORA, "pergunta")).toBe("tomar");
    expect(decidirTrava(vencida, AGORA, "mensagem")).toBe("incerto");
  });

  it("chave: por pergunta, ou por conversa + rascunho", () => {
    expect(chaveDaTrava("pergunta", "13456789012")).toBe("pergunta_13456789012");
    expect(chaveDaTrava("mensagem", "2000009876543210", "abc12345")).toBe("mensagem_2000009876543210_abc12345");
    expect(idDeEnvioValido("abc12345")).toBe(true);
    expect(idDeEnvioValido("curto")).toBe(false);
    expect(idDeEnvioValido("../../../x")).toBe(false);
    expect(idDeEnvioValido(123456789)).toBe(false);
  });
});

describe("erros do ML na língua de quem usa", () => {
  it("sem a permissão 'Comunicação pré e pós-venda' no DevCenter", () => {
    const e = explicarErroDoML(403, { code: "PA_UNAUTHORIZED_RESULT_FROM_POLICIES", message: "..." });
    expect(e.codigo).toBe("sem_permissao_ml");
    expect(e.mensagem).toContain("Comunicação pré e pós-venda");
  });

  it("conversa bloqueada, mediação e Full não entregue", () => {
    expect(explicarErroDoML(403, { error: "blocked_conversation_send_message_forbidden" }).codigo).toBe("conversa_bloqueada");
    expect(explicarErroDoML(403, { message: "The pack has an open mediation" }).codigo).toBe("mediacao");
    expect(explicarErroDoML(403, { message: "Order is Fulfillment and has not been delivered" }).codigo).toBe("full_nao_entregue");
  });

  it("pergunta já respondida ou apagada", () => {
    expect(explicarErroDoML(400, { error: "invalid_question" }).codigo).toBe("pergunta_indisponivel");
  });

  it("token, limite e ML fora do ar", () => {
    expect(explicarErroDoML(401, "").codigo).toBe("token");
    expect(explicarErroDoML(429, "").http).toBe(503);
    expect(explicarErroDoML(502, "").codigo).toBe("ml_indisponivel");
    expect(explicarErroDoML(418, "").codigo).toBe("recusado_pelo_ml");
  });
});

describe("quem recebe o aviso", () => {
  it("só quem pode atender, sem repetir e em minúsculas", () => {
    expect(audienciaDoAtendimento([
      ["Dono@Loja.com", { pode: true }],
      ["socio@loja.com", { pode: false }],
      ["dono@loja.com", { pode: true }],
      ["", { pode: true }],
      ["atende@loja.com", { pode: true }],
    ])).toEqual(["atende@loja.com", "dono@loja.com"]);
  });

  it("ninguém pode: lista vazia (quem chama não publica — evento sem audiência cairia no feed do time)", () => {
    expect(audienciaDoAtendimento([["a@b.com", { pode: false }]])).toEqual([]);
  });
});

describe("trecho", () => {
  it("uma linha só e com reticências", () => {
    expect(trecho("a\n\nb   c")).toBe("a b c");
    expect(trecho("abcdefghij", 5)).toBe("abcd…");
  });
});

describe("o comprador pelo nome", () => {
  it("primeiro nome com só a inicial maiúscula, venha como vier", () => {
    expect(primeiroNome("JOÃO CARLOS")).toBe("João");
    expect(primeiroNome("  maria ")).toBe("Maria");
    expect(primeiroNome("ana-clara")).toBe("Ana-clara");
    expect(primeiroNome("")).toBeNull();
    expect(primeiroNome("<script>")).toBeNull();
    expect(primeiroNome(42)).toBeNull();
  });

  it("do pedido (nome e apelido) ou do usuário (só apelido)", () => {
    expect(lerComprador({ id: 1, nickname: "JOAOZ123", first_name: "JOAO" })).toEqual({ nome: "Joao", apelido: "JOAOZ123" });
    expect(lerComprador({ id: 1, nickname: "JOAOZ123" })).toEqual({ nome: null, apelido: "JOAOZ123" });
    expect(lerComprador({ id: 1 })).toBeNull();
    expect(lerComprador(null)).toBeNull();
  });

  it("saudação só com nome de verdade", () => {
    expect(saudacao({ nome: "Maria", apelido: "MARIA99" })).toBe("Olá, Maria!");
    expect(saudacao({ nome: null, apelido: "MARIA99" })).toBeNull();
    expect(saudacao(null)).toBeNull();
  });
});

describe("assinarResposta", () => {
  it("fecha toda resposta com o fecho e a assinatura do CEO", async () => {
    const { assinarResposta } = await import("./atendimento");
    expect(assinarResposta("Olá, João! Temos sim, envio no mesmo dia.")).toBe(
      "Olá, João! Temos sim, envio no mesmo dia.\n\nQualquer dúvida, conte com a gente!\nAtt., Cauã Lima | CEO VAZXPRESS",
    );
  });
  it("não assina duas vezes nem assina texto vazio", async () => {
    const { assinarResposta } = await import("./atendimento");
    const uma = assinarResposta("Temos sim.");
    expect(assinarResposta(uma)).toBe(uma);
    expect(assinarResposta("Temos sim.\nAtt, Cauã")).toBe("Temos sim.\nAtt, Cauã");
    expect(assinarResposta("Temos sim. Abraço, Caua Lima")).toBe("Temos sim. Abraço, Caua Lima");
    expect(assinarResposta("   ")).toBe("");
  });
  it("cabe no teto do pós-venda com folga", async () => {
    const { assinarResposta, LIMITE_MENSAGEM_PADRAO } = await import("./atendimento");
    expect(assinarResposta("x").length - 1).toBeLessThan(LIMITE_MENSAGEM_PADRAO / 4);
  });
});

describe("a tela não esconde quem espera", () => {
  it("abre onde tem alguém esperando; sem ter lido, fica nas perguntas", () => {
    expect([abaQueEspera(0, 1), abaQueEspera(null, 2), abaQueEspera(2, 1), abaQueEspera(0, 0), abaQueEspera(0, null)]).toEqual(["mensagens", "mensagens", "perguntas", "perguntas", "perguntas"]);
  });
  it("o resumo conta as duas, e não diz zero sem ter lido", () => {
    expect(resumoDaEspera(0, 1)).toBe("Nenhuma pergunta e 1 mensagem esperando resposta");
    expect(resumoDaEspera(2, 3)).toBe("2 perguntas e 3 mensagens esperando resposta");
    expect(resumoDaEspera(0, 0)).toBe("Ninguém esperando resposta");
    expect(resumoDaEspera(0, null)).toBe("Perguntas e mensagens de compradores");
  });
});
