"use client";

import { useEffect, useState } from "react";
import { authedFetch } from "@/lib/api/authed-fetch";
import { watchVigiasAgendaFull, type ConferenciaDaExtensao, type VigiaAgendaFull } from "@/lib/firebase/data";
import { concluidaVisivel, datasAteOLimite, datasDoTrecho, datasPorExtenso, DIAS_DA_CONCLUIDA, extensaoCalada, inboundValido } from "@/lib/domain/agenda-full";
import { rotuloDoDia } from "@/lib/domain/envio-full-agendado";
import { hojeNaOperacao } from "@/lib/domain/periodos";

/**
 * "Avise quando abrir data": o envio pro Full foi criado no ML mas está sem
 * data pra agendar. Quem olha a página é a extensão do Chrome do PC (o ML
 * recusa o servidor); o servidor ainda tenta de hora em hora
 * (lib/ml/vigia-agenda-full.ts). Abriu data: push crítico no celular.
 *
 * Agendou (até o dia limite): a leitura dos envios conclui a vigia sozinha
 * (lib/ml/envios-full-sync.ts), e ela fica aqui como "Concluída" por
 * DIAS_DA_CONCLUIDA dias.
 */
const ROTULO = {
  datas_liberadas: { texto: "DATA LIBERADA — agende já", cor: "var(--green)" },
};
/** Sem leitura da extensão ainda (o que o servidor vê é sempre o 403 do ML, então não aparece). */
const ESPERANDO_A_EXTENSAO = { texto: "Esperando a extensão do Chrome conferir", cor: "var(--muted)" };

/**
 * O que a extensão do Chrome viu (pasta extensao-vigia-full). É a fonte que
 * vale: o ML recusa a consulta do servidor. O campo no banco ainda se chama
 * `iphone` (veio da tentativa com o Scriptable, que o ML bloqueou).
 */
const ROTULO_CHROME: Record<string, { texto: string; cor: string }> = {
  datas: { texto: "DATA LIBERADA — agende já", cor: "var(--green)" },
  sem_datas: { texto: "Ainda sem data", cor: "var(--muted)" },
  login: { texto: "Entre no Mercado Livre no Chrome do PC", cor: "var(--red-text)" },
  indefinido: { texto: "A extensão não conseguiu ler a página", cor: "var(--warning)" },
};

const dia = (d: string) => datasPorExtenso([d]);

/** A situação do envio em palavras: o que a extensão viu, com os dias que abriram e o dia limite. */
function situacao(v: VigiaAgendaFull, hoje: string): { texto: string; cor: string } {
  const limite = v.limite ?? "";
  if (limite && limite < hoje) return { texto: `O limite (${dia(limite)}) já passou: nada vai tocar. Mude o dia ou pare de vigiar`, cor: "var(--red-text)" };
  const datas = datasDoTrecho(v.iphone?.trecho);
  if (v.iphone?.estado === "datas_depois") return { texto: `Só abriu ${datasPorExtenso(datas)}, depois do limite: não toca`, cor: "var(--warning)" };
  if (v.iphone?.estado === "datas" && datas.length) {
    const servem = datasAteOLimite(datas, limite);
    // O limite acabou de mudar e a extensão ainda não conferiu com ele.
    if (servem.length === 0) return { texto: `Só abriu ${datasPorExtenso(datas)}, depois do limite: não toca`, cor: "var(--warning)" };
    return { texto: `DATA LIBERADA (${datasPorExtenso(servem)}) — agende já`, cor: "var(--green)" };
  }
  const base = (v.iphone && ROTULO_CHROME[v.iphone.estado]) ?? (v.estado === "datas_liberadas" ? ROTULO.datas_liberadas : ESPERANDO_A_EXTENSAO);
  return v.iphone?.estado === "sem_datas" && limite ? { ...base, texto: `${base.texto} até ${dia(limite)}` } : base;
}

const ESTILO_DO_CAMPO = { background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--text)", font: "inherit", fontSize: ".85rem", padding: "6px 8px", colorScheme: "dark" } as const;

const PASTA_DA_EXTENSAO = "zxp-market\\extensao-vigia-full";

/** O passo a passo da extensão do Chrome e o endereço que ela usa. */
function VigiaPeloChrome() {
  const [aberto, setAberto] = useState(false);
  const [endereco, setEndereco] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const gerar = async () => {
    setOcupado(true);
    setMsg(null);
    try {
      const r = await authedFetch("/api/widget/token?uso=vigia", { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { url?: string };
      if (!r.ok || !j.url) throw new Error();
      setEndereco(j.url);
    } catch {
      setMsg("Não consegui gerar agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  };
  const copiar = async () => {
    if (!endereco) return;
    try { await navigator.clipboard.writeText(endereco); setMsg("Endereço copiado. Agora cole na extensão."); }
    catch { setMsg("Não consegui copiar sozinho: clique no texto, selecione tudo e copie."); }
  };
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 10, marginBottom: 12 }}>
      <button type="button" aria-expanded={aberto} onClick={() => setAberto((a) => !a)}
        style={{ width: "100%", display: "flex", justifyContent: "space-between", background: "none", border: 0, color: "var(--text)", font: "inherit", fontWeight: 700, padding: "10px 12px", cursor: "pointer", textAlign: "left" }}>
        <span>Ligar a vigia no Chrome do PC (grátis) — o push chega no celular</span><span aria-hidden>{aberto ? "▾" : "▸"}</span>
      </button>
      {aberto && (
        <div style={{ padding: "0 12px 12px", display: "flex", flexDirection: "column", gap: 8, fontSize: ".88rem" }}>
          <p style={{ margin: 0, color: "var(--muted)" }}>
            O ML só mostra a agenda pra quem está logado no navegador. Uma extensão no seu Chrome confere de 30 em 30 segundos, em segundo plano,
            e quando abrir data o app manda push pro celular. Basta o PC ligado com o Chrome aberto (pode minimizar e apagar a tela; não pode suspender).
          </p>
          <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.55 }}>
            <li>No Chrome do PC, abra <b>chrome://extensions</b> e ligue o <b>Modo do desenvolvedor</b> (canto de cima, à direita).</li>
            <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta <code>{PASTA_DA_EXTENSAO}</code>.</li>
            <li>Aqui, clique em <b>Gerar endereço da vigia</b> e em <b>Copiar</b>.</li>
            <li>Clique no ícone da extensão (quebra-cabeça › <b>VAZXPRESS: Vigia do Full e promoções</b>), cole o endereço, <b>Salvar</b> e aceite a permissão.</li>
            <li>Confira se está logado no Mercado Livre nesse Chrome. A extensão mostra o estado de cada envio.</li>
            <li><b>Pra vigiar envios (até 25):</b> na janelinha da extensão, digite os números separados por vírgula e clique em <b>Vigiar</b>. Ou abra a página de agendamento de cada um no ML nesse Chrome: a extensão pega sozinha. Eles aparecem aqui embaixo.</li>
          </ol>
          <p style={{ margin: 0, color: "var(--muted)", fontSize: ".8rem" }}>Gerar outro não desliga a extensão: os 3 últimos endereços continuam valendo.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={gerar} disabled={ocupado}>{endereco ? "Gerar outro" : "Gerar endereço da vigia"}</button>
            {endereco && <button type="button" className="btn btn-ghost btn-sm" onClick={copiar}>Copiar</button>}
          </div>
          {endereco && <input readOnly value={endereco} aria-label="Endereço da vigia" onFocus={(e) => e.currentTarget.select()}
            style={{ width: "100%", boxSizing: "border-box", background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--muted)", font: ".75rem/1.4 ui-monospace, monospace", padding: 10 }} />}
          {msg && <div role="status" style={{ color: "var(--green)", fontSize: ".82rem" }}>{msg}</div>}
        </div>
      )}
    </div>
  );
}

/** O dia limite de um envio na lista. Só salva no botão: o campo de data passa por dias errados enquanto se digita. */
function LimiteDoEnvio({ limite, hoje, ocupado, salvar }: { limite: string; hoje: string; ocupado: boolean; salvar: (limite: string) => Promise<boolean> }) {
  const [valor, setValor] = useState(limite);
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: ".8rem", color: "var(--muted)" }}>
        Só tocar até
        <input type="date" value={valor} min={hoje} onChange={(e) => setValor(e.target.value)} style={{ ...ESTILO_DO_CAMPO, padding: "4px 6px", fontSize: ".8rem" }} />
      </label>
      {valor !== limite && <button type="button" className="btn btn-primary btn-xs" disabled={ocupado} onClick={() => void salvar(valor)}>Salvar</button>}
      {limite && valor === limite && <button type="button" className="btn btn-ghost btn-xs" disabled={ocupado} onClick={() => void salvar("")}>Qualquer data</button>}
    </span>
  );
}

/** O modo despertador está tocando: data aberta (até o limite), alguém tocou e ninguém parou. */
const tocando = (v: VigiaAgendaFull) =>
  v.estado === "datas_liberadas" && v.iphone?.estado === "datas" && (v.alarme?.toques ?? 0) > 0 && !v.alarme?.silenciadoEm;

const hora = (ms: number) => (ms ? new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—");

/** "qua., 30/12, 18:00" — como a lista de envios pro Full mostra a coleta. */
function coletaDaConcluida(c: NonNullable<VigiaAgendaFull["concluida"]>): string {
  const t = c.coletaEm ? Date.parse(c.coletaEm) : NaN;
  return Number.isFinite(t)
    ? new Date(t).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })
    : rotuloDoDia(c.coleta);
}

/** Quantos dias a linha "Concluída" ainda fica no cartão. */
const diasQueFaltam = (em: number, agora: number) => Math.max(Math.ceil((em + DIAS_DA_CONCLUIDA * 86_400_000 - agora) / 86_400_000), 1);

export default function VigiaAgendaFull({ podeEditar }: { podeEditar: boolean }) {
  const [vigias, setVigias] = useState<VigiaAgendaFull[] | null>(null);
  const [erroLeitura, setErroLeitura] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [extensao, setExtensao] = useState<ConferenciaDaExtensao | null>(null);
  useEffect(() => watchVigiasAgendaFull((v, ext) => { setVigias(v); setExtensao(ext); setErroLeitura(false); }, () => setErroLeitura(true)), []);

  // Relógio da tela: sem ele, a extensão pararia e o cartão seguiria dizendo que está tudo bem.
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 60_000); return () => clearInterval(t); }, []);
  // Concluída (o envio foi agendado) não é vigiada: fica à parte, numa linha só, e some depois de uns dias.
  const ativas = (vigias ?? []).filter((v) => !v.concluida && v.ativa !== false);
  const concluidas = (vigias ?? []).filter((v) => v.concluida && concluidaVisivel(v.concluida.em, agora));
  const calada = ativas.length > 0 && extensaoCalada(extensao?.conferidoEm, agora);

  // Manda o MESMO aviso (tipo e prioridade) marcado como teste: se chegar, o de verdade chega.
  const testarCelular = async () => {
    setOcupado(true);
    setMsg(null);
    try {
      const r = await authedFetch("/api/full/vigia-agenda?teste=1", { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { enviados?: number };
      if (!r.ok) throw new Error();
      setMsg(j.enviados
        ? `Teste enviado pra ${j.enviados} aparelho(s). Chegou “Teste · Agenda do Full” no celular? Então o aviso de data liberada também chega.`
        : "Nenhum aparelho com notificação ligada. No celular, abra o app (pelo ícone da tela inicial), toque no sino e ligue as notificações; depois teste de novo.");
    } catch {
      setMsg("Não consegui mandar o teste agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  };

  // O dia limite: só toca com vaga até ele. O caso real: a agenda abriu, mas só pra 06/01.
  const [numero, setNumero] = useState("");
  const [limiteNovo, setLimiteNovo] = useState("");
  const hoje = hojeNaOperacao();

  const mandar = async (metodo: "POST" | "PATCH", inboundId: string, limite: string, certo: string) => {
    setOcupado(true);
    setMsg(null);
    try {
      const r = await authedFetch("/api/full/vigia-agenda", { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inboundId, limite }) });
      const j = (await r.json().catch(() => ({}))) as { mensagem?: string };
      if (!r.ok) { setMsg(j.mensagem ?? "Não consegui salvar agora. Tente de novo."); return false; }
      setMsg(certo);
      return true;
    } catch {
      setMsg("Não consegui salvar agora. Tente de novo.");
      return false;
    } finally {
      setOcupado(false);
    }
  };
  const PRAZO = "A extensão pega em até 10 min; pra valer já, clique em “Conferir agora” nela.";
  const ate = (limite: string) => (limite ? `só toca com vaga até ${dia(limite)}` : "toca com qualquer data");

  const vigiar = async () => {
    const id = inboundValido(numero);
    if (!id) { setMsg("Use o número do envio como o ML mostra, ex.: 80517703."); return; }
    // Já vigiado: muda só o limite, sem zerar o que a extensão já viu.
    // Concluída volta pelo POST: o servidor confere se o envio continua agendado dentro do limite.
    const metodo = ativas.some((v) => v.inboundId === id) ? "PATCH" : "POST";
    if (await mandar(metodo, id, limiteNovo, `Envio #${id}: ${ate(limiteNovo)}. ${PRAZO}`)) { setNumero(""); setLimiteNovo(""); }
  };

  const silenciar = async (id: string) => {
    setOcupado(true);
    try { await authedFetch(`/api/full/vigia-agenda?silenciar=${encodeURIComponent(id)}`, { method: "POST" }); } finally { setOcupado(false); }
  };

  const parar = async (id: string) => {
    setOcupado(true);
    try { await authedFetch(`/api/full/vigia-agenda?id=${encodeURIComponent(id)}`, { method: "DELETE" }); } finally { setOcupado(false); }
  };

  return (
    <section className="panel" aria-labelledby="vigia-agenda-titulo" style={{ marginBottom: 16 }}>
      <div className="panel-head">
        <span className="panel-title" id="vigia-agenda-titulo">Avise quando abrir data no Full</span>
        <span className="panel-sub">a extensão no Chrome do PC confere de 30 em 30 s; sem data, um aviso discreto de hora em hora; abriu data, o celular toca a cada ~1 min até você parar. Com um dia limite, só toca se a vaga for até aquele dia</span>
      </div>

      <VigiaPeloChrome />

      {podeEditar && (
        <form onSubmit={(e) => { e.preventDefault(); void vigiar(); }} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: ".8rem", color: "var(--muted)" }}>
            Número do envio
            <input value={numero} onChange={(e) => setNumero(e.target.value)} inputMode="numeric" placeholder="80517703" autoComplete="off" style={{ ...ESTILO_DO_CAMPO, width: 130 }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: ".8rem", color: "var(--muted)" }}>
            Só tocar se abrir até (opcional)
            <input type="date" value={limiteNovo} min={hoje} onChange={(e) => setLimiteNovo(e.target.value)} style={ESTILO_DO_CAMPO} />
          </label>
          <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado || !numero.trim()}>Vigiar</button>
        </form>
      )}
      {podeEditar && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
          <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={testarCelular}>{ocupado ? "Mandando…" : "Testar aviso no celular"}</button>
          <span style={{ color: "var(--muted)", fontSize: ".8rem" }}>manda um aviso de teste igual ao de data liberada pros aparelhos com notificação ligada</span>
        </div>
      )}
      {msg && <div className="note" role="status" style={{ marginBottom: 10 }}>{msg}</div>}
      {erroLeitura && <div className="note" role="alert">Não consegui ler as vigias. Se é a primeira vez, as regras do Firestore precisam ser publicadas.</div>}

      {calada && (
        <div className="note" role="alert" style={{ marginBottom: 12, color: "var(--red-text)", fontWeight: 700 }}>
          {extensao?.conferidoEm ? `A extensão não dá sinal desde ${hora(extensao.conferidoEm)}.` : "A extensão ainda não deu sinal."} Ninguém está olhando a agenda: deixe o PC ligado, sem suspender, com o Chrome aberto.
        </div>
      )}

      {podeEditar && ativas.filter(tocando).map((v) => (
        <div key={`alarme-${v.inboundId}`} role="alert" style={{ background: "var(--red-text)", color: "var(--on-brand)", borderRadius: 12, padding: "14px 16px", marginBottom: 12, display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1.05rem" }}>⏰ Abriu data no Full{datasDoTrecho(v.iphone?.trecho).length ? ` (${datasPorExtenso(datasAteOLimite(datasDoTrecho(v.iphone?.trecho), v.limite ?? ""))})` : ""} — envio #{v.inboundId}</div>
            <div style={{ fontSize: ".85rem", opacity: 0.9 }}>O celular toca de novo a cada ~1 min ({v.alarme?.toques ?? 1}/20) até você parar.</div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a
              className="btn btn-sm" style={{ background: "var(--text)", color: "var(--on-brand)", fontWeight: 800 }}
              href={`https://vendedores.mercadolivre.com.br/shipping/inbounds/${v.inboundId}/appointment-v2`} target="_blank" rel="noreferrer"
              // Foi agendar: o alarme para no celular e no PC (a extensão lê o "parado" na próxima rodada).
              onClick={() => { void silenciar(v.inboundId); }}
            >
              Agendar no ML
            </a>
            <button type="button" className="btn btn-sm" style={{ background: "var(--bg)", color: "var(--text)", fontWeight: 800 }} disabled={ocupado} onClick={() => silenciar(v.inboundId)}>Parar o alarme</button>
          </div>
        </div>
      ))}

      {vigias && ativas.length === 0 && !erroLeitura && <p style={{ margin: 0, color: "var(--muted)", fontSize: ".88rem" }}>Nenhum envio vigiado{concluidas.length ? " agora" : ""}. Digite o número do envio aqui em cima ou abra a página de agendamento dele no ML, no Chrome com a extensão: sem data, ele entra sozinho.</p>}
      {ativas.length > 0 && (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {ativas.map((v) => {
            const r = situacao(v, hoje);
            return (
              <li key={v.inboundId} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>Envio #{v.inboundId}</div>
                  <div style={{ color: r.cor, fontWeight: 700, fontSize: ".88rem" }}>
                    {r.texto}
                  </div>
                  <div style={{ color: "var(--muted)", fontSize: ".75rem" }}>
                    {v.iphone ? `Chrome conferiu ${hora(Math.max(v.iphone.em, extensao?.conferidoEm ?? 0))}` : "a extensão ainda não conferiu"}{v.avisadoEm ? ` · avisado ${hora(v.avisadoEm)}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  {podeEditar
                    ? <LimiteDoEnvio key={v.limite ?? ""} limite={v.limite ?? ""} hoje={hoje} ocupado={ocupado} salvar={(l) => mandar("PATCH", v.inboundId, l, `Envio #${v.inboundId}: ${ate(l)}. ${PRAZO}`)} />
                    : <span style={{ color: "var(--muted)", fontSize: ".8rem" }}>{ate(v.limite ?? "")}</span>}
                  <a className="btn btn-ghost btn-xs" href={`https://vendedores.mercadolivre.com.br/shipping/inbounds/${v.inboundId}/appointment-v2`} target="_blank" rel="noreferrer">Abrir no ML</a>
                  {podeEditar && <button type="button" className="btn btn-danger btn-xs" disabled={ocupado} onClick={() => parar(v.inboundId)}>Parar de vigiar</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {concluidas.length > 0 && (
        <ul aria-label="Vigias concluídas" style={{ listStyle: "none", margin: ativas.length ? "8px 0 0" : "10px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {concluidas.map((v) => {
            const c = v.concluida!;
            const resta = diasQueFaltam(c.em, agora);
            return (
              <li key={`ok-${v.inboundId}`} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>Envio #{v.inboundId}</div>
                  <div style={{ color: "var(--green)", fontWeight: 700, fontSize: ".88rem" }}>Concluída ✓ · coleta {coletaDaConcluida(c)}</div>
                  <div style={{ color: "var(--muted)", fontSize: ".75rem" }}>
                    Agendado no ML{v.limite ? `, dentro do limite (${dia(v.limite)})` : ""}: a vigia parou sozinha. Esta linha some em {resta} {resta === 1 ? "dia" : "dias"}.
                  </div>
                </div>
                {podeEditar && <button type="button" className="btn btn-ghost btn-xs" disabled={ocupado} onClick={() => parar(v.inboundId)}>Remover</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
