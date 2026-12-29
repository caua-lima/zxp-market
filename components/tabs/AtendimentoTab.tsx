"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authedFetch } from "@/lib/api/authed-fetch";
import { useAuth } from "@/lib/firebase/auth-context";
import TelaHeader from "@/components/TelaHeader";
import EstadoVazio from "@/components/EstadoVazio";
import { assistirFeed, marcarVariosLidos } from "@/lib/firebase/notificacoes";
import { estaLido } from "@/lib/domain/central-feed";
import type { NotificationEvent } from "@/lib/domain/notifications";
import { ASSINATURA_DA_RESPOSTA, FECHO_DA_RESPOSTA, LIMITE_MENSAGEM_PADRAO, LIMITE_RESPOSTA_PERGUNTA, abaQueEspera, assinarResposta, resumoDaEspera, saudacao, trecho } from "@/lib/domain/atendimento";

/**
 * ATENDIMENTO (pedido do dono, 08/12/2026): perguntas de comprador e mensagens
 * pós-venda não respondidas, com resposta pelo próprio app.
 *
 * ─── O QUE ESTA TELA FAZ NO MERCADO LIVRE ───────────────────────────────
 *
 * Ler não muda nada lá: a conversa é lida com `mark_as_read=false`. Só o botão
 * de enviar escreve — POST /answers (a resposta fica PÚBLICA no anúncio) ou a
 * mensagem pós-venda (vai direto ao comprador). Cada envio leva uma trava no
 * servidor (lib/domain/atendimento › decidirTrava): duplo toque, rede que
 * reenvia ou duas pessoas na mesma pergunta não mandam duas respostas.
 *
 * ─── E AS NOTIFICAÇÕES ──────────────────────────────────────────────────
 *
 * Os avisos de pergunta e de mensagem vivem no feed pessoal de quem atende
 * (lib/ml/atendimento › quemAtende). A tela escuta esse feed: mostra os
 * avisos recentes, marca com um ponto o item que tem aviso não lido, recarrega
 * a lista quando chega aviso novo e marca como lido ao abrir o item.
 */

type Aba = "perguntas" | "mensagens";
export type ItemAberto = { tipo: "pergunta" | "conversa"; id: string } | null;

type Anuncio = { id: string; titulo: string; miniatura: string | null; link: string | null };
type Comprador = { nome: string | null; apelido: string | null };
type Pergunta = {
  id: string; texto: string; itemId: string; status: string; criadaEm: number | null;
  resposta: { texto: string; status: string; criadaEm: number | null } | null;
  anuncio: Anuncio | null;
  comprador?: Comprador | null;
};
type Mensagem = { id: string; de: string; texto: string; criadaEm: number | null; status: string; daLoja?: boolean };
type Pedido = { pedidos: string[]; produtos: string[]; status: string | null; criadoEm: string | null };
type Conversa = {
  packId: string; aguardando: boolean; naoRespondidas: number; status: string; substatus: string | null;
  limite: number; podeResponder: boolean; ultima: Mensagem | null; pedido: Pedido; mensagens?: Mensagem[];
  comprador?: Comprador | null;
};

type Erro = { mensagem: string; codigo?: string };

const TIPOS_DO_ATENDIMENTO = new Set(["question_new", "message_new"]);

function quando(ms: number | null | undefined): string {
  if (!ms) return "";
  const d = new Date(ms);
  const hoje = new Date();
  const mesmoDia = d.toDateString() === hoje.toDateString();
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return mesmoDia ? `hoje ${hora}` : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${hora}`;
}

async function lerJson<T>(r: Response): Promise<T & { error?: string; mensagem?: string }> {
  return (await r.json().catch(() => ({}))) as T & { error?: string; mensagem?: string };
}

function erroDe(r: Response, j: { error?: string; mensagem?: string }): Erro {
  if (r.status === 403) return { mensagem: "Seu acesso não inclui o Atendimento. Peça ao dono pra liberar em Acesso.", codigo: "forbidden" };
  return { mensagem: j.mensagem || `O servidor respondeu ${r.status}.`, codigo: j.error };
}

/** Id do rascunho: o mesmo envio repetido leva o mesmo id e o servidor não duplica. */
function novoIdDeEnvio(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export default function AtendimentoTab({
  aberto, chaveDeNavegacao, filtroInicial, onAbrir, onFechar,
}: {
  aberto: ItemAberto;
  chaveDeNavegacao: number;
  filtroInicial?: Aba | null;
  onAbrir: (item: NonNullable<ItemAberto>) => void;
  onFechar: () => void;
}) {
  const { user } = useAuth();
  const email = (user?.email ?? "").toLowerCase();
  const [aba, setAba] = useState<Aba>(() => (aberto?.tipo === "conversa" ? "mensagens" : aberto?.tipo === "pergunta" ? "perguntas" : filtroInicial ?? "perguntas"));

  const [perguntas, setPerguntas] = useState<Pergunta[] | null>(null);
  const [conversas, setConversas] = useState<Conversa[] | null>(null);
  const [avisoParcial, setAvisoParcial] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<Aba, Erro | null>>({ perguntas: null, mensagens: null });
  const [lendo, setLendo] = useState(0);
  const carregando = lendo > 0, erroLista = erros[aba];
  /** A pessoa (ou o link do aviso) já escolheu a aba: a tela não troca mais sozinha. */
  const escolheu = useRef(Boolean(aberto || filtroInicial));

  const [avisos, setAvisos] = useState<NotificationEvent[]>([]);

  // Deep link abre já na aba do item.
  useEffect(() => {
    if (aberto?.tipo) escolheu.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- segue a navegação (toque na notificação), que vem de fora
    if (aberto?.tipo === "conversa") setAba("mensagens");
    else if (aberto?.tipo === "pergunta") setAba("perguntas");
  }, [aberto?.tipo, aberto?.id, chaveDeNavegacao]);

  const carregarLista = useCallback(async (qual: Aba): Promise<number | null> => {
    const errar = (e: Erro | null) => setErros((x) => ({ ...x, [qual]: e }));
    setLendo((n) => n + 1);
    errar(null);
    try {
      const r = await authedFetch(qual === "perguntas" ? "/api/atendimento/perguntas" : "/api/atendimento/conversas", { cache: "no-store" });
      const j = await lerJson<{ perguntas?: Pergunta[]; conversas?: Conversa[]; avisoParcial?: string | null }>(r);
      if (!r.ok) { errar(erroDe(r, j)); return null; }
      if (qual === "perguntas") { setPerguntas(j.perguntas ?? []); return j.perguntas?.length ?? 0; }
      setConversas(j.conversas ?? []); setAvisoParcial(j.avisoParcial ?? null);
      return j.conversas?.length ?? 0;
    } catch {
      errar({ mensagem: "Sem conexão com o servidor." });
      return null;
    } finally {
      setLendo((n) => n - 1);
    }
  }, []);

  // As duas listas juntas: mensagem que só aparecia depois do clique na outra aba ficava sem resposta.
  const carregarTudo = useCallback(() => Promise.all([carregarLista("perguntas"), carregarLista("mensagens")]), [carregarLista]);
  useEffect(() => {
    let vale = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga assíncrona ao abrir a tela
    void carregarTudo().then(([p, m]) => { if (vale && !escolheu.current) setAba(abaQueEspera(p, m)); });
    return () => { vale = false; };
  }, [carregarTudo]);
  const irPara = (qual: Aba) => {
    escolheu.current = true;
    setAba(qual);
    if (aberto && (aberto.tipo === "conversa") !== (qual === "mensagens")) onFechar();
    if (!carregando) void carregarLista(qual);
  };

  // Avisos de atendimento do feed pessoal — e a lista recarrega quando chega um novo.
  const ultimoAviso = useRef<string | null>(null);
  useEffect(() => {
    if (!email) return;
    return assistirFeed({ tipo: "pessoal", email }, (p) => {
      const meus = p.itens.filter((i) => TIPOS_DO_ATENDIMENTO.has(i.type));
      setAvisos(meus);
      const topo = meus[0]?.id ?? null;
      if (ultimoAviso.current !== null && topo && topo !== ultimoAviso.current) {
        void carregarLista(meus[0].type === "message_new" ? "mensagens" : "perguntas");
      }
      ultimoAviso.current = topo ?? "";
    }, () => { /* o aviso é um extra: a lista continua vindo do ML */ });
  }, [email, carregarLista]);

  const naoLidosPorItem = useMemo(() => {
    const m = new Map<string, NotificationEvent[]>();
    for (const a of avisos) {
      if (estaLido(a, email)) continue;
      const chave = a.type === "question_new" ? `pergunta:${a.questionId ?? ""}` : `conversa:${a.packId ?? ""}`;
      m.set(chave, [...(m.get(chave) ?? []), a]);
    }
    return m;
  }, [avisos, email]);

  // Abrir um item marca os avisos dele como lidos.
  useEffect(() => {
    if (!aberto || !email) return;
    const pendentes = naoLidosPorItem.get(`${aberto.tipo}:${aberto.id}`) ?? [];
    if (pendentes.length) void marcarVariosLidos(pendentes.map((a) => ({ id: a.id, origem: "pessoal" as const })), email).catch(() => {});
  }, [aberto, email, naoLidosPorItem]);

  const outra: Aba = aba === "perguntas" ? "mensagens" : "perguntas";
  const naOutra = (outra === "mensagens" ? conversas : perguntas)?.length ?? 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <TelaHeader
        titulo="Atendimento"
        subtitulo={resumoDaEspera(perguntas?.length ?? null, conversas?.length ?? null)}
        acao={{ rotulo: carregando ? "Atualizando…" : "Atualizar", onClick: () => void carregarTudo(), desabilitada: carregando }}
      />

      <div className="seg" role="tablist" aria-label="Tipo de atendimento">
        <button type="button" role="tab" aria-selected={aba === "perguntas"} className={`seg-btn${aba === "perguntas" ? " active" : ""}`} onClick={() => irPara("perguntas")}>
          Perguntas{perguntas ? ` (${perguntas.length})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={aba === "mensagens"} className={`seg-btn${aba === "mensagens" ? " active" : ""}`} onClick={() => irPara("mensagens")}>
          Mensagens não respondidas{conversas ? ` (${conversas.length})` : ""}
        </button>
      </div>

      {erroLista && (
        <div className="note note-danger" role="alert">
          {erroLista.mensagem}
          {erroLista.codigo === "sem_permissao_ml" && <> Enquanto isso, responda pelo app do Mercado Livre.</>}
        </div>
      )}
      {erros[outra] && (
        <div className="note note-warn" role="status">Não consegui ver {outra === "mensagens" ? "as mensagens" : "as perguntas"} agora: {erros[outra].mensagem} Toque em Atualizar.</div>
      )}
      {naOutra > 0 && (aba === "perguntas" ? perguntas : conversas)?.length === 0 && (
        <div className="note note-warn" role="status">
          {outra === "mensagens" ? (naOutra === 1 ? "1 mensagem está" : `${naOutra} mensagens estão`) : (naOutra === 1 ? "1 pergunta está" : `${naOutra} perguntas estão`)} esperando resposta.{" "}
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => irPara(outra)}>Ver {outra}</button>
        </div>
      )}
      {aba === "mensagens" && avisoParcial && <div className="note note-warn" role="status">Lista parcial: {avisoParcial}.</div>}

      <div className={`atd-grade${aberto ? " tem-detalhe" : ""}`}>
        <div className="atd-lista">
          {aba === "perguntas" && perguntas && perguntas.length === 0 && !erroLista && (
            <EstadoVazio icone="✓">Nenhuma pergunta esperando resposta.</EstadoVazio>
          )}
          {aba === "mensagens" && conversas && conversas.length === 0 && !erroLista && (
            <EstadoVazio icone="✓">Nenhuma conversa esperando a loja.</EstadoVazio>
          )}
          {aba === "perguntas" && perguntas?.map((p) => (
            <button key={p.id} type="button" className={`atd-item${aberto?.tipo === "pergunta" && aberto.id === p.id ? " ativo" : ""}`} onClick={() => onAbrir({ tipo: "pergunta", id: p.id })}>
              {naoLidosPorItem.has(`pergunta:${p.id}`) ? <span className="atd-novo" aria-label="aviso não lido" /> : null}
              {/* eslint-disable-next-line @next/next/no-img-element -- miniatura vinda do ML, já pequena */}
              {p.anuncio?.miniatura ? <img className="atd-item-mini" src={p.anuncio.miniatura} alt="" loading="lazy" /> : <span className="atd-item-mini" aria-hidden />}
              <span className="atd-item-texto">
                <span className="atd-item-titulo">{p.anuncio?.titulo ?? p.itemId}</span>
                <span className="atd-item-corpo">{p.texto || "(sem texto)"}</span>
                <span className="atd-item-meta">{quando(p.criadaEm)}</span>
              </span>
            </button>
          ))}
          {aba === "mensagens" && conversas?.map((c) => (
            <button key={c.packId} type="button" className={`atd-item${aberto?.tipo === "conversa" && aberto.id === c.packId ? " ativo" : ""}`} onClick={() => onAbrir({ tipo: "conversa", id: c.packId })}>
              {naoLidosPorItem.has(`conversa:${c.packId}`) ? <span className="atd-novo" aria-label="aviso não lido" /> : null}
              <span className="atd-item-texto">
                <span className="atd-item-titulo">{c.pedido.produtos[0] ?? `Pedido ${c.pedido.pedidos[0] ?? c.packId}`}{c.pedido.produtos.length > 1 ? ` e outros ${c.pedido.produtos.length - 1}` : ""}</span>
                <span className="atd-item-corpo">{c.ultima?.texto ? trecho(c.ultima.texto, 160) : "(mensagem sem texto — talvez um anexo)"}</span>
                <span className="atd-item-meta">
                  {quando(c.ultima?.criadaEm)}
                  {c.naoRespondidas > 1 && <span className="chip chip-muted">{c.naoRespondidas} sem resposta</span>}
                  {!c.podeResponder && <span className="chip chip-yellow">bloqueada</span>}
                </span>
              </span>
            </button>
          ))}

          {avisos.length > 0 && (
            <details className="panel" style={{ padding: "10px 14px" }} open={!perguntas?.length && !conversas?.length}>
              <summary style={{ cursor: "pointer", fontSize: ".8rem", fontWeight: 600 }}>Notificações de atendimento ({avisos.filter((a) => !estaLido(a, email)).length} não lidas)</summary>
              <div className="atd-avisos" style={{ marginTop: 8 }}>
                {avisos.slice(0, 15).map((a) => {
                  const alvo = a.type === "question_new" ? (a.questionId ? { tipo: "pergunta" as const, id: a.questionId } : null) : (a.packId ? { tipo: "conversa" as const, id: a.packId } : null);
                  return (
                    <button key={a.id} type="button" className={`atd-aviso${estaLido(a, email) ? " lido" : ""}`} disabled={!alvo} onClick={() => alvo && onAbrir(alvo)}>
                      <span aria-hidden>{a.type === "question_new" ? "❓" : "💬"}</span>
                      <span>{a.body}</span>
                    </button>
                  );
                })}
              </div>
            </details>
          )}
        </div>

        <div className="atd-detalhe">
          {aberto?.tipo === "pergunta" && (
            <DetalheDaPergunta key={`p:${aberto.id}:${chaveDeNavegacao}`} id={aberto.id} anuncioDaLista={perguntas?.find((x) => x.id === aberto.id)?.anuncio ?? null} onFechar={onFechar} onRespondida={() => void carregarLista("perguntas")} />
          )}
          {aberto?.tipo === "conversa" && (
            <DetalheDaConversa key={`c:${aberto.id}:${chaveDeNavegacao}`} packId={aberto.id} onFechar={onFechar} onRespondida={() => void carregarLista("mensagens")} />
          )}
          {!aberto && (
            <div className="panel" style={{ color: "var(--muted)", fontSize: ".875rem" }}>
              Escolha uma {aba === "perguntas" ? "pergunta" : "conversa"} pra ler e responder. A resposta sai pelo Mercado Livre, em nome da loja.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Quem perguntou ou escreveu: nome (quando o ML dá) e apelido. Só na tela, nunca gravado. */
function LinhaDoComprador({ comprador }: { comprador?: Comprador | null }) {
  if (!comprador?.nome && !comprador?.apelido) return null;
  return (
    <div style={{ fontSize: ".85rem" }}>
      <span style={{ color: "var(--muted)" }}>Comprador: </span>
      <b>{comprador.nome ?? comprador.apelido}</b>
      {comprador.nome && comprador.apelido ? <span style={{ color: "var(--muted)" }}> · {comprador.apelido}</span> : null}
    </div>
  );
}

function Compositor({
  limite, enviando, onEnviar, rotulo, aviso, comprador,
}: {
  limite: number;
  enviando: boolean;
  onEnviar: (texto: string) => Promise<boolean>;
  rotulo: string;
  aviso: string;
  comprador?: Comprador | null;
}) {
  const [texto, setTexto] = useState("");
  const campo = useRef<HTMLTextAreaElement>(null);
  const ola = saudacao(comprador ?? null);
  const tamanhoDigitado = texto.replace(/\r\n?/g, "\n").trim().length;
  // O contador mede o que SAI: o texto com o fecho e a assinatura (o servidor assina igual).
  const assinado = assinarResposta(texto);
  const tamanho = assinado.length;
  const assinaSozinho = tamanhoDigitado > 0 && assinado !== texto.replace(/\r\n?/g, "\n").trim();
  const estourou = tamanho > limite;
  return (
    <form
      className="config-field"
      style={{ margin: 0 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (enviando || !tamanhoDigitado || estourou) return;
        if (await onEnviar(texto)) setTexto("");
      }}
    >
      <label htmlFor="atd-resposta">Sua resposta</label>
      {ola && !texto.trimStart().startsWith(ola) && (
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          style={{ alignSelf: "flex-start", marginBottom: 6 }}
          disabled={enviando}
          onClick={() => { setTexto((t) => `${ola} ${t.trimStart()}`); campo.current?.focus(); }}
        >
          Começar com “{ola}”
        </button>
      )}
      <textarea ref={campo} id="atd-resposta" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={limite + 200} disabled={enviando} placeholder="Escreva a resposta…" />
      {(assinaSozinho || !tamanhoDigitado) && (
        <div className="atd-assinatura" aria-label="Assinatura que vai no fim da resposta">
          <span className="atd-assinatura-rotulo">Vai no fim, automático</span>
          <span>{FECHO_DA_RESPOSTA}</span>
          <span>{ASSINATURA_DA_RESPOSTA}</span>
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 6, flexWrap: "wrap" }}>
        <span className="hint" style={{ margin: 0 }}>{aviso}</span>
        <span className={`atd-contador${estourou ? " estourou" : ""}`}>{tamanho}/{limite}</span>
      </div>
      <button type="submit" className="btn btn-primary" style={{ marginTop: 10 }} disabled={enviando || !tamanhoDigitado || estourou}>
        {enviando ? "Enviando…" : rotulo}
      </button>
    </form>
  );
}

function DetalheDaPergunta({ id, anuncioDaLista, onFechar, onRespondida }: { id: string; anuncioDaLista: Anuncio | null; onFechar: () => void; onRespondida: () => void }) {
  const [p, setP] = useState<Pergunta | null>(null);
  const [erro, setErro] = useState<Erro | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ok, setOk] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const r = await authedFetch(`/api/atendimento/perguntas?id=${encodeURIComponent(id)}`, { cache: "no-store" });
      const j = await lerJson<{ pergunta?: Pergunta }>(r);
      if (!r.ok || !j.pergunta) { setErro(erroDe(r, j)); return; }
      setP(j.pergunta);
    } catch { setErro({ mensagem: "Sem conexão com o servidor." }); }
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga assíncrona (setState só depois do fetch)
  useEffect(() => { void carregar(); }, [carregar]);

  async function enviar(texto: string): Promise<boolean> {
    setEnviando(true); setErro(null); setOk(null);
    try {
      const r = await authedFetch("/api/atendimento/perguntas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, texto }) });
      const j = await lerJson<{ pergunta?: Pergunta }>(r);
      if (!r.ok) { setErro(erroDe(r, j)); if (r.status === 409) void carregar(); return false; }
      if (j.pergunta) setP(j.pergunta);
      setOk("Resposta enviada ao Mercado Livre.");
      onRespondida();
      return true;
    } catch {
      setErro({ mensagem: "A conexão caiu durante o envio. Atualize a pergunta antes de mandar de novo." });
      return false;
    } finally { setEnviando(false); }
  }

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onFechar}>‹ Voltar</button>
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => void carregar()}>Atualizar</button>
      </div>
      {erro && <div className="note note-danger" role="alert">{erro.mensagem}</div>}
      {ok && <div className="note note-accent" role="status">{ok}</div>}
      {!p && !erro && <div style={{ color: "var(--muted)" }}>Carregando a pergunta…</div>}
      {p && (() => {
        // O anúncio da lista vale quando a releitura do detalhe não trouxe (limite do ML, por exemplo).
        const anuncio = p.anuncio ?? anuncioDaLista;
        return (
        <>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- miniatura vinda do ML, já pequena */}
            {anuncio?.miniatura && <img className="atd-item-mini" src={anuncio.miniatura} alt="" />}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: ".9rem" }}>{anuncio?.titulo ?? p.itemId}</div>
              {anuncio?.link && <a href={anuncio.link} target="_blank" rel="noreferrer" style={{ fontSize: ".75rem", color: "var(--info)" }}>Ver anúncio no Mercado Livre ↗</a>}
            </div>
          </div>
          <LinhaDoComprador comprador={p.comprador} />
          <div className="atd-bolha">
            {p.texto || "(sem texto)"}
            <span className="atd-bolha-hora">Pergunta · {quando(p.criadaEm)}</span>
          </div>
          {p.resposta && (
            <div className="atd-bolha loja">
              {p.resposta.texto || "(resposta sem texto)"}
              <span className="atd-bolha-hora">Resposta da loja · {quando(p.resposta.criadaEm)}{p.resposta.status && p.resposta.status !== "ACTIVE" ? ` · ${p.resposta.status}` : ""}</span>
            </div>
          )}
          {p.status === "UNANSWERED" ? (
            <Compositor
              limite={LIMITE_RESPOSTA_PERGUNTA}
              enviando={enviando}
              onEnviar={enviar}
              rotulo="Responder no Mercado Livre"
              aviso="A resposta fica pública no anúncio, em nome da loja."
              comprador={p.comprador}
            />
          ) : (
            <div className="note note-purple">Esta pergunta está como <b>{p.status.toLowerCase()}</b> no Mercado Livre — não aceita mais resposta.</div>
          )}
        </>
        );
      })()}
    </div>
  );
}

function DetalheDaConversa({ packId, onFechar, onRespondida }: { packId: string; onFechar: () => void; onRespondida: () => void }) {
  const [c, setC] = useState<Conversa | null>(null);
  const [erro, setErro] = useState<Erro | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  // Um id por rascunho: renovado quando a conversa é relida (o envio anterior já se resolveu ou foi conferido).
  const idEnvio = useRef(novoIdDeEnvio());
  const fim = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const r = await authedFetch(`/api/atendimento/conversas?pack=${encodeURIComponent(packId)}`, { cache: "no-store" });
      const j = await lerJson<{ conversa?: Conversa }>(r);
      if (!r.ok || !j.conversa) { setErro(erroDe(r, j)); return; }
      setC(j.conversa);
      idEnvio.current = novoIdDeEnvio();
    } catch { setErro({ mensagem: "Sem conexão com o servidor." }); }
  }, [packId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga assíncrona (setState só depois do fetch)
  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => { fim.current?.scrollIntoView({ block: "nearest" }); }, [c?.mensagens?.length]);

  async function enviar(texto: string): Promise<boolean> {
    setEnviando(true); setErro(null); setOk(null);
    try {
      const r = await authedFetch("/api/atendimento/conversas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pack: packId, texto, idEnvio: idEnvio.current }) });
      const j = await lerJson<{ emRevisao?: boolean }>(r);
      if (!r.ok) { setErro(erroDe(r, j)); return false; }
      setOk(j.emRevisao ? "Mensagem enviada — o Mercado Livre está revisando antes de entregar." : "Mensagem enviada ao comprador.");
      onRespondida();
      await carregar();
      return true;
    } catch {
      setErro({ mensagem: "A conexão caiu durante o envio. Atualize a conversa e confira antes de mandar de novo." });
      return false;
    } finally { setEnviando(false); }
  }

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onFechar}>‹ Voltar</button>
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => void carregar()}>Atualizar conversa</button>
      </div>
      {erro && <div className="note note-danger" role="alert">{erro.mensagem}</div>}
      {ok && <div className="note note-accent" role="status">{ok}</div>}
      {!c && !erro && <div style={{ color: "var(--muted)" }}>Carregando a conversa…</div>}
      {c && (
        <>
          <div>
            <div style={{ fontWeight: 600, fontSize: ".9rem" }}>{c.pedido.produtos.join(" · ") || "Pedido"}</div>
            <div style={{ fontSize: ".75rem", color: "var(--muted)" }}>
              {c.pedido.pedidos.length ? `Pedido ${c.pedido.pedidos.join(", ")}` : `Conversa ${c.packId}`}
              {c.pedido.status ? ` · ${c.pedido.status}` : ""}
            </div>
          </div>
          <LinhaDoComprador comprador={c.comprador} />
          <div className="atd-conversa" aria-live="polite">
            {(c.mensagens ?? []).map((m) => (
              <div key={m.id} className={`atd-bolha${m.daLoja ? " loja" : ""}`}>
                {m.texto || "(sem texto — talvez um anexo; veja no app do Mercado Livre)"}
                <span className="atd-bolha-hora">{m.daLoja ? "Loja" : "Comprador"} · {quando(m.criadaEm)}{m.status && m.status !== "available" ? ` · ${m.status}` : ""}</span>
              </div>
            ))}
            <div ref={fim} />
          </div>
          {c.podeResponder ? (
            <Compositor
              limite={c.limite || LIMITE_MENSAGEM_PADRAO}
              enviando={enviando}
              onEnviar={enviar}
              rotulo="Enviar ao comprador"
              comprador={c.comprador}
              aviso="Vai direto ao comprador pelo Mercado Livre. Uma mensagem por vez."
            />
          ) : (
            <div className="note note-warn">
              {c.status === "blocked"
                ? `O Mercado Livre bloqueou esta conversa${c.substatus ? ` (${c.substatus})` : ""} — não dá pra responder por aqui.`
                : "O comprador ainda não escreveu — o Mercado Livre não deixa a loja começar a conversa."}
            </div>
          )}
        </>
      )}
    </div>
  );
}
