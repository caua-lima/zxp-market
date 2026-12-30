"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ChatFlutuante from "@/components/ChatFlutuante";
import { relacionadosDe, sugestoesPara } from "@/lib/domain/ajuda";
import { TIPO_DO_ROBO } from "@/lib/domain/destino-notificacao";
import { hojeNaOperacao } from "@/lib/domain/periodos";
import type { DecisaoAds } from "@/lib/domain/robo/regras-ads";
import { resumoDaAnalise } from "@/lib/domain/robo/responder";
import { conhecimento, type CampanhaCitada } from "@/lib/domain/robo/saber";
import { BotaoDeAplicar, BotaoDeAplicarVarias } from "@/components/ads/BotaoDeAplicar";
import { mudancaDaDecisao } from "@/lib/domain/ads-mudar";
import { AbaDasDuvidas, AbaDoQueSei, FichaDeSaber, FormularioDeLicao, type Licao } from "./Aprender";
import { Ficha, FichasDePromocao, junto, ListaDeFichas } from "./Fichas";
import IconeDoRobo from "./IconeDoRobo";
import { aoPedirORobo, lerAds, useLeituraDoAds, type AbaDoRobo } from "./leitura";
import { nomesDosProdutos } from "./nomes";
import { pensar, type Contexto, type RespostaDoRobo } from "./pensar";
import { lerSaber, mandar, saberAgora, useSaber } from "./saber";
import s from "./robo.module.css";

/**
 * O robô que responde como o dono, no lugar dos dois chats antigos. Só Master.
 *
 * Quem decide é a regra (lib/domain/robo): a tela só pergunta, mostra a ficha e o motivo.
 * O que não tem regra vai para o dono, e a resposta dele passa a ser do robô.
 */
type Respondida = { de: "robo"; r: RespostaDoRobo; pergunta: string };
type Fala = { de: "voce"; texto: string } | Respondida | { de: "robo"; pensando: string };
const respondidasDe = (falas: readonly Fala[]): Respondida[] => falas.flatMap((f) => (f.de === "robo" && "r" in f ? [f] : []));
const discordou = (r: RespostaDoRobo) => r.e?.assunto === "conversa" && r.e.qual === "errou";

const COMECO_ADS = ["O que deu certo até hoje?", "Quando eu subo o ROAS?", "Quais estão dando prejuízo?", "Onde é preço, e não ROAS?"];
const COMECO_GERAL = ["Por onde eu começo o dia?", "Quem está esperando resposta?", "O que eu faço no Ads hoje?", "O que mando para o Full?", "Por que a margem caiu hoje?", "Quais promoções valem a pena?"];
/** Em treinamento, toda resposta que manda mudar alguma coisa lembra de falar com o dono antes. */
const TREINO = "Você está em treinamento: fale com o Cauã antes de mudar.";
const mandaMudar = (r: RespostaDoRobo) => [...(r.decisoes ?? []), ...(r.fichas ?? []), ...(r.promocoes ?? [])].some((d) => d.grupo === "mexer") || Boolean(r.lista?.includes("mexer"));
/** As abas ficam presas no alto da conversa. */
const ALTURA_DAS_ABAS = 62;
const horaDe = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const aplicavel = (d: DecisaoAds) => mudancaDaDecisao(d) != null;
const citar = (d: DecisaoAds): CampanhaCitada => ({ id: d.id, nome: d.nome });
/** O que o robô disse, em texto, para o dono ver junto da pergunta. */
const emTexto = (r: RespostaDoRobo) => [r.texto, ...(r.decisoes ?? []).slice(0, 3).map((d) => `${d.nome}: ${d.titulo}. ${d.porque}`), ...(r.promocoes ?? []).slice(0, 3).map((f) => `${f.nome}: ${f.titulo}. ${f.porque}`), ...(r.fichas ?? []).slice(0, 3).map((f) => `${f.nome}: ${f.titulo}`)].filter(Boolean).join("\n");

function Perguntas({ de, ocupado, aoTocar }: { de: readonly string[]; ocupado: boolean; aoTocar: (q: string) => void }) {
  return <div className={s.perguntas}>{de.map((q) => <button key={q} type="button" className={`btn btn-ghost btn-xs ${s.pergunta}`} disabled={ocupado} onClick={() => aoTocar(q)}>{q}</button>)}</div>;
}

export default function RoboChat({ nome, produtos, ...ctx }: Omit<Contexto, "saber" | "ia" | "conversa" | "antes" | "ensino" | "emTreino" | "produtos"> & { nome: string; /** `null` = o Estoque ainda está carregando. */ produtos: readonly string[] | null }) {
  const [aberto, setAberto] = useState(false), [aba, setAba] = useState<AbaDoRobo>("conversa"), [falas, setFalas] = useState<Fala[]>([]), [texto, setTexto] = useState(""), [ocupado, setOcupado] = useState(false);
  /** Formulário aberto embaixo da conversa, e o que aconteceu com o último. */
  const [licao, setLicao] = useState<Licao | null>(null), [feito, setFeito] = useState(""), [mandando, setMandando] = useState(false);
  const { ads, pronta, lendo, erro } = useLeituraDoAds(), { duvidas, ensino, emTreino, erro: semSaber } = useSaber();
  const nomes = useRef(produtos);
  useEffect(() => { nomes.current = produtos; }, [produtos]);
  const fim = useRef<HTMLDivElement>(null), ultima = useRef<HTMLDivElement>(null), noAds = ctx.aba === "ads", esperando = duvidas.filter((d) => d.situacao === "aberta").length;

  useEffect(() => aoPedirORobo((qual) => { setAba(qual); setAberto(true); if (qual === "duvidas") void lerSaber(true); }), []);
  // App aberto pelo toque no aviso: já entra nas dúvidas, e o parâmetro sai do endereço.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("tipo") !== TIPO_DO_ROBO || p.get("item")) return;
    p.delete("tipo");
    window.history.replaceState(window.history.state, "", window.location.pathname + (p.toString() ? `?${p}` : "") + window.location.hash);
    const t = setTimeout(() => { setAba("duvidas"); setAberto(true); });
    return () => clearTimeout(t);
  }, []);
  // Aberto na aba Ads, ele já chega com a lista: é a primeira coisa que se pergunta.
  useEffect(() => { if (aberto) void (noAds ? lerAds() : lerSaber()); }, [aberto, noAds]);
  const descer = useCallback(() => requestAnimationFrame(() => fim.current?.scrollIntoView({ behavior: "smooth", block: "end" })), []);

  /** Resposta pronta: a pergunta vai para o alto, e a leitura começa pelo começo. O fim só interessa a quem está escrevendo. */
  const mostrarResposta = useCallback(() => requestAnimationFrame(() => {
    const p = ultima.current, corpo = p?.parentElement;
    if (p && corpo) corpo.scrollTo({ top: p.offsetTop - corpo.offsetTop - ALTURA_DAS_ABAS, behavior: "smooth" });
  }), []);

  const perguntar = useCallback(async (pergunta: string) => {
    const q = pergunta.trim();
    if (!q || ocupado) return;
    setOcupado(true); setTexto(""); setLicao(null); setFeito("");
    // "Por quê?" e "e se eu não mexer?" só fazem sentido com o que veio antes.
    const respondidas = respondidasDe(falas), antes = respondidas.at(-1)?.r.e ?? null;
    const conversa = respondidas.slice(-3).map((f) => ({ pergunta: f.pergunta, resposta: emTexto(f.r) }));
    setFalas((f) => [...f, { de: "voce", texto: q }, { de: "robo", pensando: "Pensando…" }]);
    descer();
    const dizer = (o: string) => setFalas((f) => [...f.slice(0, -1), { de: "robo", pensando: o }]);
    const [daLoja] = await Promise.all([nomesDosProdutos(() => nomes.current, dizer), lerSaber()]);
    const { saber, ia, ensino, emTreino } = saberAgora();
    const r = await pensar(q, { aba: ctx.aba, metas: ctx.metas, produtos: daLoja, saber: conhecimento(saber, hojeNaOperacao()), ia, ensino, emTreino, conversa, antes }, dizer).catch((): RespostaDoRobo => ({ texto: "Não consegui responder agora. Tente de novo em instantes." }));
    setFalas((f) => [...f.slice(0, -1), { de: "robo", r, pergunta: q }]);
    setOcupado(false);
    mostrarResposta();
  }, [ocupado, falas, ctx.aba, ctx.metas, descer, mostrarResposta]);

  /** De qual resposta os botões falam: "isso está errado" é sobre a de antes. */
  const emQuestao = (f: Respondida): Respondida => (discordou(f.r) ? respondidasDe(falas).filter((x) => !discordou(x.r)).at(-1) ?? f : f);
  async function mandarParaODono(f: Respondida) {
    const { pergunta, r } = emQuestao(f), reclamou = discordou(f.r) ? `\n\nQuem perguntou não concordou: "${f.pergunta}"` : "";
    setMandando(true);
    const campanha = r.decisoes?.length === 1 ? { campanha: citar(r.decisoes[0]) } : {};
    const x = await mandar<{ nova: boolean; avisado: boolean }>("duvidas", { acao: "perguntar", pergunta, aba: ctx.aba, ...campanha, ...(r.perguntarAoDono && !r.decisoes?.length && !reclamou ? {} : { oQueEuDisse: `${emTexto(r).slice(0, 600)}${reclamou}` }) });
    setMandando(false);
    setFeito(!x.ok ? x.texto : !x.j.nova ? "Essa pergunta já está com o Cauã. A resposta aparece em Dúvidas." : x.j.avisado ? "Mandei para o Cauã. Quando ele responder, você recebe um aviso." : "Guardei a pergunta, mas o aviso no celular dele falhou. Avise ele por fora.");
    descer();
  }
  /** Corrigir o robô: numa campanha vira recado; no resto, a resposta certa para aquela pergunta. */
  function abrirCorrecao(f: Respondida) {
    const { pergunta, r } = emQuestao(f);
    const guardado = r.saberes?.length === 1 && !r.perguntarAoDono ? r.saberes[0] : null;
    setFeito("");
    setLicao(guardado ? { tipo: "resposta", id: guardado.id, pergunta: guardado.pergunta, resposta: guardado.resposta, ate: guardado.ate }
      : r.decisoes?.length === 1 ? { tipo: "recado", campanha: citar(r.decisoes[0]), resposta: "" } : { tipo: "resposta", pergunta, resposta: "" });
    descer();
  }
  const recado = (d: DecisaoAds) => ensino && <button type="button" className="btn btn-ghost btn-xs" onClick={() => { setFeito(""); setLicao({ tipo: "recado", campanha: citar(d), resposta: "" }); descer(); }}>Deixar recado</button>;

  const acoes = (d: DecisaoAds) => (aplicavel(d) || ensino) && <>{aplicavel(d) && <BotaoDeAplicar d={d} />}{recado(d)}</>;

  const paraMexer = noAds && pronta ? pronta.analise.porGrupo.mexer.length : 0;
  const sugestoes = useMemo(() => (noAds ? COMECO_ADS : [...COMECO_GERAL, ...sugestoesPara(ctx.aba).slice(0, 2).map((t) => t.pergunta)]), [noAds, ctx.aba]);
  const botoes = { ocupado, aoTocar: (q: string) => void perguntar(q) };
  const abas: [AbaDoRobo, string][] = [["conversa", "Conversa"], ["duvidas", esperando ? `Dúvidas (${esperando})` : "Dúvidas"], ["saber", "O que eu sei"]];

  const conversa = (
    <>
      {noAds ? (
        <div className={s.bloco}>
          <div className={s.fala}>{pronta ? `Oi, ${nome}. Olhei os últimos ${pronta.regras.dias} dias. ${resumoDaAnalise(pronta.analise)}` : lendo ? <span className={s.pensando}>Lendo os últimos 5 dias no Mercado Livre. Leva uns 15 segundos…</span> : erro || `Oi, ${nome}. Pergunte como se fosse para o Cauã.`}</div>
          {ads && (
            <div className={s.lido}>
              <span>Lido às {horaDe(ads.lidoEm)}{ads.faltaOntem ? ". Faltam as vendas de ontem" : ""}</span>
              <button type="button" className="btn btn-ghost btn-xs" disabled={lendo} onClick={() => void lerAds(true)}>{lendo ? "Atualizando…" : "Atualizar"}</button>
            </div>
          )}
          {!ads && !lendo && erro && <div className={s.perguntas}><button type="button" className="btn btn-ghost btn-xs" onClick={() => void lerAds(true)}>Tentar de novo</button></div>}
          {pronta && semSaber && <span className={s.aviso}>Não consegui ler os recados do Cauã agora. Toque em Atualizar antes de mexer.</span>}
          {pronta && emTreino && pronta.analise.porGrupo.mexer.length > 0 && <span className={s.aviso}>{TREINO}</span>}
          {pronta && <BotaoDeAplicarVarias decisoes={pronta.analise.porGrupo.mexer} />}
          {pronta && <ListaDeFichas fichas={pronta.analise.lista} abertos={["mexer"]} acoesDe={acoes} />}
        </div>
      ) : falas.length === 0 && <div className={s.fala}>{`Oi, ${nome}. Pergunte como se fosse para o Cauã. Por exemplo:`}</div>}
      {falas.length === 0 && <Perguntas {...botoes} de={sugestoes} />}

      {falas.map((f, i) => f.de === "voce" ? <div key={i} ref={i >= falas.length - 2 ? ultima : undefined} className={s.voce}>{f.texto}</div>
        : "pensando" in f ? <div key={i} className={s.fala}><span className={s.pensando}>{lendo ? "Lendo o Ads no Mercado Livre…" : f.pensando}</span></div>
          : (
            <div key={i} className={s.bloco}>
              {f.r.texto && <div className={s.fala}>{junto(f.r.texto)}{f.r.daIA && <span className={s.assinatura}>Escrito pela IA, com as regras do Cauã e os números do Dash.</span>}</div>}
              {emTreino && mandaMudar(f.r) && <span className={s.aviso}>{TREINO}</span>}
              {f.r.nota && <span className={s.regra}>{f.r.nota}</span>}
              {f.r.saberes && f.r.perguntarAoDono && f.r.saberes.map((x) => <FichaDeSaber key={x.id} x={x} />)}
              {f.r.decisoes?.map((d) => <Ficha key={d.id} d={d} acoes={aplicavel(d) && <BotaoDeAplicar d={d} />} />)}
              {f.r.lista?.includes("mexer") && pronta && <BotaoDeAplicarVarias decisoes={pronta.analise.porGrupo.mexer} />}
              {f.r.lista && pronta && <ListaDeFichas fichas={pronta.analise.lista} abertos={f.r.lista} acoesDe={(d) => aplicavel(d) && <BotaoDeAplicar d={d} />} />}
              {f.r.fichas?.map((d) => <Ficha key={d.id} d={d} />)}
              {f.r.promocoes && <FichasDePromocao fichas={f.r.promocoes} />}
              {f.r.topicos?.map((t) => (
                <div key={t.id} className={s.ficha}>
                  <span className={s.ordem}>{t.pergunta}</span>
                  <span className={s.porque} style={{ whiteSpace: "pre-line" }}>{t.resposta}</span>
                  {relacionadosDe(t).length > 0 && <Perguntas {...botoes} de={relacionadosDe(t).map((x) => x.pergunta)} />}
                </div>
              ))}
              {f.r.seguintes && i === falas.length - 1 && <Perguntas {...botoes} de={f.r.seguintes} />}
              {i === falas.length - 1 && !licao && !feito && (
                <div className={s.perguntas}>
                  {ensino ? <button type="button" className={`btn btn-xs ${f.r.perguntarAoDono ? "btn-primary" : "btn-ghost"}`} onClick={() => abrirCorrecao(f)}>{f.r.perguntarAoDono ? "Ensinar a resposta" : "Corrigir esta resposta"}</button>
                    : <button type="button" className={`btn btn-xs ${f.r.perguntarAoDono ? "btn-primary" : "btn-ghost"}`} disabled={mandando} onClick={() => void mandarParaODono(f)}>{mandando ? "Mandando…" : "Perguntar para o Cauã"}</button>}
                </div>
              )}
            </div>
          ))}
      {licao && <FormularioDeLicao key={JSON.stringify(licao)} licao={licao} aoFechar={(o) => { setLicao(null); setFeito(o ?? ""); descer(); }} />}
      {feito && <div className={s.fala} role="status">{feito}</div>}
      <div ref={fim} />
    </>
  );

  return (
    <ChatFlutuante
      titulo="Robô do Cauã" subtitulo="decide do jeito que ele decide" rotuloBotao={paraMexer ? `Abrir o robô: ${paraMexer} para mexer agora` : "Abrir o robô"}
      icone={<span className={s.rosto}><IconeDoRobo tamanho={22} />{paraMexer > 0 && <span className={s.contador}>{paraMexer}</span>}</span>}
      aberto={aberto} onAberto={setAberto}
      corpo={<>
        <div className={`seg ${s.abas}`} role="tablist" aria-label="Partes do robô">
          {abas.map(([id, rotulo]) => <button key={id} type="button" role="tab" aria-selected={aba === id} className={`seg-btn ${aba === id ? "active" : ""}`} onClick={() => setAba(id)}>{rotulo}</button>)}
        </div>
        {aba === "conversa" ? conversa : aba === "duvidas" ? <AbaDasDuvidas /> : <AbaDoQueSei metas={ctx.metas} />}
      </>}
      rodape={aba !== "conversa" ? null : (
        <form onSubmit={(e) => { e.preventDefault(); void perguntar(texto); }} style={{ display: "flex", gap: 6 }}>
          <input className="inp" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={noAds ? "Ex: posso subir o Menta Limão?" : "Pergunte ao robô"} aria-label="Sua pergunta para o robô" style={{ fontSize: 16 }} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!texto.trim() || ocupado}>Enviar</button>
        </form>
      )}
    />
  );
}
