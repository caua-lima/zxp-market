"use client";

import { useEffect, useState, type ReactNode } from "react";
import { hojeNaOperacao, somarDias } from "@/lib/domain/periodos";
import { licoesDoHistorico } from "@/lib/domain/robo/historico-falas";
import { REGRAS_ADS, diaCurto } from "@/lib/domain/robo/regras-ads";
import { regrasEscritas, type AssuntoDaRegra, type MetasDoRobo } from "@/lib/domain/robo/regras-escritas";
import { aindaVale, DIAS_DO_RECADO, diaDe, MAX_PERGUNTA, MAX_RESPOSTA, valePadrao, type CampanhaCitada, type QuantoVale, type Saber } from "@/lib/domain/robo/saber";
import type { DuvidaNaTela } from "@/lib/robo/estado";
import { junto } from "./Fichas";
import { lerHistorico, useHistorico } from "./historico";
import { mandar, useSaber } from "./saber";
import s from "./robo.module.css";

/**
 * O lado de quem ensina: responder a dúvida, corrigir o robô, deixar um recado numa
 * campanha. É um formulário só, e o que muda é o que ele já traz preenchido.
 */
export type Licao =
  | { tipo: "duvida"; duvida: DuvidaNaTela }
  /** Ensinar do zero, ou corrigir uma resposta que ele deu (`pergunta` e `resposta` já preenchidas). */
  | { tipo: "resposta"; id?: string; pergunta: string; resposta: string; ate?: string }
  | { tipo: "recado"; id?: string; campanha: CampanhaCitada; resposta: string; ate?: string; segurar?: boolean };

export function FormularioDeLicao({ licao, aoFechar }: { licao: Licao; aoFechar: (feito: string | null) => void }) {
  const d = licao.tipo === "duvida" ? licao.duvida : null, campanha = d ? d.campanha : licao.tipo === "recado" ? licao.campanha : undefined, hoje = hojeNaOperacao();
  const [pergunta, setPergunta] = useState(licao.tipo === "resposta" ? licao.pergunta : ""), [resposta, setResposta] = useState(licao.tipo === "duvida" ? "" : licao.resposta);
  const [quanto, setQuanto] = useState<QuantoVale>(d ? valePadrao(d) : campanha ? "campanha" : "sempre");
  // Recado novo já vem com prazo: sem ele, a campanha fica parada e ninguém lembra por quê.
  const [ate, setAte] = useState(licao.tipo === "duvida" ? (campanha ? somarDias(hoje, DIAS_DO_RECADO) : "") : licao.ate ?? (licao.tipo === "recado" && !licao.id ? somarDias(hoje, DIAS_DO_RECADO) : ""));
  const [segurar, setSegurar] = useState(licao.tipo === "recado" ? licao.segurar ?? !licao.id : false), [mandando, setMandando] = useState(false), [erro, setErro] = useState("");
  const temPrazo = quanto !== "so_esta", pronto = resposta.trim().length > 1 && (licao.tipo !== "resposta" || pergunta.trim().length > 2);

  async function guardar() {
    setMandando(true); setErro("");
    const prazo = temPrazo && ate ? { ate } : {};
    const r = d ? await mandar<{ aprendi: boolean }>("duvidas", { acao: "responder", id: d.id, resposta, quanto, ...prazo, segurar })
      : await mandar("saber", { acao: "ensinar", ...(licao.tipo !== "duvida" && licao.id ? { id: licao.id } : {}), pergunta, resposta, ...(campanha ? { campanha, segurar } : {}), ...prazo });
    setMandando(false);
    if (!r.ok) { setErro(r.texto); return; }
    aoFechar(d ? (d.minha ? "Guardei." : `Respondido. ${d.de} recebe o aviso agora.`) : campanha ? `Guardei. O recado aparece em ${campanha.nome}.` : "Guardei. Da próxima vez que perguntarem isso, eu respondo assim.");
  }

  return (
    <form className={s.licao} onSubmit={(e) => { e.preventDefault(); if (pronto && !mandando) void guardar(); }}>
      {campanha && <span className={s.nome}>{campanha.nome}</span>}
      {licao.tipo === "resposta" && <label className={s.campo}><span>Pergunta</span><input className="inp" value={pergunta} maxLength={MAX_PERGUNTA} onChange={(e) => setPergunta(e.target.value)} placeholder="Como ela costuma perguntar" /></label>}
      <label className={s.campo}><span>{licao.tipo === "recado" ? "Recado" : "Resposta"}</span><textarea className="inp" rows={3} value={resposta} maxLength={MAX_RESPOSTA} onChange={(e) => setResposta(e.target.value)} placeholder={licao.tipo === "recado" ? "Ex: estou testando a foto nova" : "Do jeito que você falaria"} /></label>
      {d && (
        <fieldset className={s.opcoes}>
          <legend>Esta resposta vale</legend>
          {([campanha ? ["campanha", "Para esta campanha"] : ["sempre", "Sempre que perguntarem isso"], ["so_esta", "Só desta vez"]] as [QuantoVale, string][]).map(([v, nome]) => (
            <label key={v} className={s.opcao}><input type="radio" name={`vale-${d.id}`} checked={quanto === v} onChange={() => setQuanto(v)} /><span>{nome}</span></label>
          ))}
        </fieldset>
      )}
      {temPrazo && <label className={s.campo}><span>{campanha ? "Vale até" : "Vale até (deixe vazio se é para sempre)"}</span><input className="inp" type="date" min={hoje} value={ate} onChange={(e) => setAte(e.target.value)} /></label>}
      {campanha && temPrazo && <label className={s.opcao}><input type="checkbox" checked={segurar} onChange={(e) => setSegurar(e.target.checked)} /><span>Ninguém mexe nela {ate ? `até ${diaCurto(ate)}` : "até eu tirar o recado"}</span></label>}
      {erro && <span className={s.aviso} role="alert">{erro}</span>}
      <div className={s.acoes}>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!pronto || mandando}>{mandando ? "Guardando…" : d ? "Responder" : "Guardar"}</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={mandando} onClick={() => aoFechar(null)}>Cancelar</button>
      </div>
    </form>
  );
}

/** Botão que pede um segundo toque antes de tirar. */
function Tirar({ nome, aoTirar }: { nome: string; aoTirar: () => Promise<unknown> }) {
  const [certeza, setCerteza] = useState(false), [indo, setIndo] = useState(false);
  return <button type="button" className={`btn btn-xs ${certeza ? "btn-danger" : "btn-ghost"}`} disabled={indo} onBlur={() => setCerteza(false)} onClick={() => { if (!certeza) { setCerteza(true); return; } setIndo(true); void aoTirar().finally(() => setIndo(false)); }}>{indo ? "Tirando…" : certeza ? "Toque de novo para tirar" : nome}</button>;
}

/** Uma coisa que o dono ensinou. */
export function FichaDeSaber({ x, acoes }: { x: Saber; acoes?: ReactNode }) {
  const hoje = hojeNaOperacao();
  return (
    <div className={s.ficha}>
      {x.campanha && <span className={s.nome}>{x.campanha.nome}</span>}
      {(!x.campanha || !x.pergunta.startsWith("Recado sobre ")) && <span className={s.ordem}>{x.pergunta}</span>}
      <span className={s.porque} style={{ whiteSpace: "pre-line" }}>{x.resposta}</span>
      <span className={s.regra}>{x.por}, em {diaDe(x.em)}.{x.segurar ? " Ninguém mexe na campanha." : ""}{x.ate ? (aindaVale(x, hoje) ? ` Vale até ${diaCurto(x.ate)}.` : ` Venceu em ${diaCurto(x.ate)}.`) : ""}</span>
      {acoes && <div className={s.acoes}>{acoes}</div>}
    </div>
  );
}

const ASSUNTOS: [AssuntoDaRegra, string][] = [["ads", "Ads"], ["promocao", "Promoções"], ["margem", "Margem"], ["estoque", "Full"], ["vendas", "Vendas e meta"], ["clientes", "Clientes"], ["financeiro", "Financeiro"], ["geral", "O que pode ser feito sem perguntar"]];

/** O botão do dono: enquanto o treinamento está aberto, o robô lembra a Luiza de falar com ele antes de mudar alguma coisa. */
function Treinamento({ aberto }: { aberto: boolean }) {
  const [certeza, setCerteza] = useState(false), [indo, setIndo] = useState(false), [erro, setErro] = useState("");
  async function mudar() {
    if (!certeza) { setCerteza(true); return; }
    setIndo(true); setErro("");
    const r = await mandar("saber", { acao: "treino", aberto: !aberto });
    setIndo(false); setCerteza(false);
    if (!r.ok) setErro(r.texto);
  }
  return (
    <div className={s.ficha}>
      <span className={s.ordem}>{aberto ? "A Luiza está em treinamento" : "O treinamento da Luiza acabou"}</span>
      <span className={s.porque}>{aberto ? "Antes de cada mudança, o robô lembra ela de falar com você. Encerre quando ela puder fazer sozinha." : "O robô não pede mais para ela falar com você antes. O que está fora da regra continua com você."}</span>
      {erro && <span className={s.aviso} role="alert">{erro}</span>}
      <div className={s.acoes}><button type="button" className={`btn btn-xs ${certeza ? "btn-primary" : "btn-ghost"}`} disabled={indo} onBlur={() => setCerteza(false)} onClick={() => void mudar()}>{indo ? "Guardando…" : certeza ? "Toque de novo para confirmar" : aberto ? "Encerrar o treinamento" : "Voltar para o treinamento"}</button></div>
    </div>
  );
}

/** O que as mudanças já feitas ensinaram. Muda sozinho, a cada dia que passa. */
function OQueOHistoricoEnsinou() {
  const { h, lendo, erro } = useHistorico();
  useEffect(() => { void lerHistorico(); }, []);
  const licoes = h ? licoesDoHistorico(h) : [];
  return (
    <>
      <h3 className={s.titulo}>O que o histórico ensinou</h3>
      {licoes.length ? (
        <details className={s.grupo}>
          <summary><span>Das {h!.mudancas.length} mudanças desde {diaCurto(h!.de)} ({licoes.length})</span></summary>
          <div className={s.dentro}>{licoes.map((l) => <div key={l.id} className={s.ficha}><span className={s.ordem}>{l.titulo}</span><span className={s.porque}>{junto(l.texto)}</span></div>)}</div>
        </details>
      ) : <span className={s.regra}>{lendo ? "Lendo…" : erro || "Ainda não tem mudança bastante para tirar uma conclusão."}</span>}
    </>
  );
}

/** Tudo que o robô usa para responder: o que o dono ensinou, o que o histórico mostrou e as regras. */
export function AbaDoQueSei({ metas }: { metas: MetasDoRobo }) {
  const { saber, ensino, treino, emTreino, ia, lidoEm, lendo, erro } = useSaber(), [licao, setLicao] = useState<Licao | null>(null), [feito, setFeito] = useState(""), hoje = hojeNaOperacao();
  const regras = regrasEscritas(REGRAS_ADS, metas, emTreino), valem = saber.filter((x) => aindaVale(x, hoje)), vencidos = saber.filter((x) => !aindaVale(x, hoje));
  const abrir = (l: Licao) => { setFeito(""); setLicao(l); };
  const item = (x: Saber) => {
    const corrigir: Licao = x.campanha ? { tipo: "recado", id: x.id, campanha: x.campanha, resposta: x.resposta, ate: x.ate, segurar: x.segurar } : { tipo: "resposta", id: x.id, pergunta: x.pergunta, resposta: x.resposta, ate: x.ate };
    if (licao && licao.tipo !== "duvida" && licao.id === x.id) return <FormularioDeLicao key={x.id} licao={licao} aoFechar={(f) => { setLicao(null); setFeito(f ?? ""); }} />;
    return <FichaDeSaber key={x.id} x={x} acoes={ensino && <><button type="button" className="btn btn-ghost btn-xs" onClick={() => abrir(corrigir)}>Corrigir</button><Tirar nome="Tirar" aoTirar={() => mandar("saber", { acao: "apagar", id: x.id })} /></>} />;
  };

  return (
    <>
      {ensino && (licao?.tipo === "resposta" && !licao.id
        ? <FormularioDeLicao licao={licao} aoFechar={(f) => { setLicao(null); setFeito(f ?? ""); }} />
        : <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => abrir({ tipo: "resposta", pergunta: "", resposta: "" })}>Ensinar uma resposta</button>)}
      {feito && <div className={s.fala} role="status">{feito}</div>}
      {ensino && lidoEm > 0 && <Treinamento aberto={treino} />}
      {ensino && lidoEm > 0 && !ia && <div className={s.fala}>A conversa livre está desligada, então eu só respondo o que tem regra ou resposta sua. Para ligar, coloque a chave da OpenAI em Criar anúncio, no botão de três pontos › ChatGPT automático.</div>}
      {erro && <span className={s.aviso}>{erro}</span>}

      <h3 className={s.titulo}>O que o Cauã ensinou</h3>
      {valem.length ? valem.map(item) : <span className={s.regra}>{lendo ? "Lendo…" : ensino ? "Nada ainda. O que você responder em Dúvidas aparece aqui." : "Nada ainda. O que ele responder nas dúvidas aparece aqui."}</span>}
      {vencidos.length > 0 && <details className={s.grupo}><summary><span>Já venceu ({vencidos.length})</span></summary><div className={s.dentro}>{vencidos.map(item)}</div></details>}

      <OQueOHistoricoEnsinou />

      <h3 className={s.titulo}>As regras</h3>
      {ASSUNTOS.map(([a, nome]) => ({ a, nome, delas: regras.filter((r) => r.assunto === a) })).filter((x) => x.delas.length > 0).map(({ a, nome, delas }) => (
        <details key={a} className={s.grupo}>
          <summary><span>{nome} ({delas.length})</span></summary>
          <div className={s.dentro}>{delas.map((r) => <div key={r.id} className={s.ficha}><span className={s.ordem}>{r.pergunta}</span><span className={s.porque} style={{ whiteSpace: "pre-line" }}>{r.resposta}</span></div>)}</div>
        </details>
      ))}
    </>
  );
}

/** As perguntas que esperam pelo dono, e as que ele já respondeu. */
export function AbaDasDuvidas() {
  const { duvidas, ensino, lendo, erro } = useSaber(), [aberta, setAberta] = useState<string | null>(null), [feito, setFeito] = useState("");
  const esperando = duvidas.filter((d) => d.situacao === "aberta"), fechadas = duvidas.filter((d) => d.situacao !== "aberta");
  const quem = (d: DuvidaNaTela) => `${d.minha ? "Você perguntou" : `${d.de} perguntou`} em ${diaDe(d.em)}`;
  return (
    <>
      {feito && <div className={s.fala} role="status">{feito}</div>}
      {erro && <span className={s.aviso}>{erro}</span>}
      {!esperando.length && <div className={s.fala}>{lendo && !duvidas.length ? "Lendo…" : ensino ? "Nenhuma pergunta esperando você." : "Nenhuma pergunta esperando o Cauã."}</div>}
      {esperando.map((d) => (
        <div key={d.id} className={s.ficha} data-grupo="esperar">
          <span className={s.nome}>{quem(d)}{d.campanha ? ` · ${d.campanha.nome}` : ""}</span>
          <span className={s.ordem}>{d.pergunta}</span>
          {d.oQueEuDisse && <span className={s.regra} style={{ whiteSpace: "pre-line" }}>O robô disse: {d.oQueEuDisse}</span>}
          {!ensino ? <span className={s.regra}>Esperando o Cauã responder.</span>
            : aberta === d.id ? <FormularioDeLicao licao={{ tipo: "duvida", duvida: d }} aoFechar={(f) => { setAberta(null); setFeito(f ?? ""); }} />
              : <div className={s.acoes}><button type="button" className="btn btn-primary btn-sm" onClick={() => { setFeito(""); setAberta(d.id); }}>Responder</button><Tirar nome="Descartar" aoTirar={() => mandar("duvidas", { acao: "descartar", id: d.id })} /></div>}
        </div>
      ))}
      {fechadas.length > 0 && (
        <details className={s.grupo} open={!ensino && !esperando.length}>
          <summary><span>Já respondidas ({fechadas.length})</span></summary>
          <div className={s.dentro}>{fechadas.map((d) => (
            <div key={d.id} className={s.ficha}>
              <span className={s.nome}>{quem(d)}{d.campanha ? ` · ${d.campanha.nome}` : ""}</span>
              <span className={s.ordem}>{d.pergunta}</span>
              <span className={s.porque} style={{ whiteSpace: "pre-line" }}>{d.resposta ?? "Descartada, sem resposta."}</span>
              {d.respondidaEm && d.resposta && <span className={s.regra}>Respondida em {diaDe(d.respondidaEm)}.</span>}
            </div>
          ))}</div>
        </details>
      )}
    </>
  );
}
