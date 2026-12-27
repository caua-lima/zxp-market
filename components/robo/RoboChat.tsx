"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ChatFlutuante from "@/components/ChatFlutuante";
import { relacionadosDe, sugestoesPara } from "@/lib/domain/ajuda";
import { resumoDaAnalise } from "@/lib/domain/robo/responder";
import { Ficha, FichasDePromocao, ListaDeFichas } from "./Fichas";
import IconeDoRobo from "./IconeDoRobo";
import { aoPedirORobo, lerAds, useLeituraDoAds } from "./leitura";
import { pensar, type Contexto, type RespostaDoRobo } from "./pensar";
import s from "./robo.module.css";

/**
 * O robô que responde como o dono, no lugar dos dois chats antigos. Só Master.
 *
 * Quem decide é a regra (lib/domain/robo): a tela só pergunta, mostra a ficha e o motivo.
 */
type Fala = { de: "voce"; texto: string } | { de: "robo"; r: RespostaDoRobo } | { de: "robo"; pensando: string };

const COMECO_ADS = ["Quando eu subo o ROAS?", "Quais estão dando prejuízo?", "Quando eu aumento a verba?"];
const COMECO_GERAL = ["O que eu faço no Ads hoje?", "Por que a margem caiu hoje?", "Quais promoções valem a pena?"];
const horaDe = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

function Perguntas({ de, ocupado, aoTocar }: { de: readonly string[]; ocupado: boolean; aoTocar: (q: string) => void }) {
  return <div className={s.perguntas}>{de.map((q) => <button key={q} type="button" className={`btn btn-ghost btn-xs ${s.pergunta}`} disabled={ocupado} onClick={() => aoTocar(q)}>{q}</button>)}</div>;
}

export default function RoboChat({ nome, ...ctx }: Omit<Contexto, "saber"> & { nome: string }) {
  const [aberto, setAberto] = useState(false), [falas, setFalas] = useState<Fala[]>([]), [texto, setTexto] = useState(""), [ocupado, setOcupado] = useState(false);
  const { ads, pronta, lendo, erro } = useLeituraDoAds();
  const fim = useRef<HTMLDivElement>(null), noAds = ctx.aba === "ads";

  useEffect(() => aoPedirORobo(() => setAberto(true)), []);
  // Aberto na aba Ads, ele já chega com a lista: é a primeira coisa que se pergunta.
  useEffect(() => { if (aberto && noAds) void lerAds(); }, [aberto, noAds]);
  const descer = useCallback(() => requestAnimationFrame(() => fim.current?.scrollIntoView({ behavior: "smooth", block: "end" })), []);

  const perguntar = useCallback(async (pergunta: string) => {
    const q = pergunta.trim();
    if (!q || ocupado) return;
    setOcupado(true); setTexto("");
    setFalas((f) => [...f, { de: "voce", texto: q }, { de: "robo", pensando: "Pensando…" }]);
    descer();
    const dizer = (o: string) => setFalas((f) => [...f.slice(0, -1), { de: "robo", pensando: o }]);
    const r = await pensar(q, { aba: ctx.aba, metas: ctx.metas, produtos: ctx.produtos, saber: [] }, dizer).catch((): RespostaDoRobo => ({ texto: "Não consegui responder agora. Tente de novo em instantes." }));
    setFalas((f) => [...f.slice(0, -1), { de: "robo", r }]);
    setOcupado(false);
    descer();
  }, [ocupado, ctx.aba, ctx.metas, ctx.produtos, descer]);

  const paraMexer = noAds && pronta ? pronta.analise.porGrupo.mexer.length : 0;
  const sugestoes = useMemo(() => (noAds ? COMECO_ADS : [...COMECO_GERAL, ...sugestoesPara(ctx.aba).slice(0, 2).map((t) => t.pergunta)]), [noAds, ctx.aba]);
  const botoes = { ocupado, aoTocar: (q: string) => void perguntar(q) };

  return (
    <ChatFlutuante
      titulo="Robô do Cauã" subtitulo="decide do jeito que ele decide" rotuloBotao={paraMexer ? `Abrir o robô: ${paraMexer} para mexer agora` : "Abrir o robô"}
      icone={<span className={s.rosto}><IconeDoRobo tamanho={22} />{paraMexer > 0 && <span className={s.contador}>{paraMexer}</span>}</span>}
      aberto={aberto} onAberto={setAberto}
      corpo={<>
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
            {pronta && <ListaDeFichas fichas={pronta.analise.decisoes} abertos={["mexer"]} />}
          </div>
        ) : falas.length === 0 && <div className={s.fala}>{`Oi, ${nome}. Pergunte como se fosse para o Cauã. Por exemplo:`}</div>}
        {falas.length === 0 && <Perguntas {...botoes} de={sugestoes} />}

        {falas.map((f, i) => f.de === "voce" ? <div key={i} className={s.voce}>{f.texto}</div>
          : "pensando" in f ? <div key={i} className={s.fala}><span className={s.pensando}>{lendo ? "Lendo o Ads no Mercado Livre…" : f.pensando}</span></div>
            : (
              <div key={i} className={s.bloco}>
                {f.r.texto && <div className={s.fala}>{f.r.texto}</div>}
                {f.r.decisoes?.map((d) => <Ficha key={d.id} d={d} />)}
                {f.r.lista && pronta && <ListaDeFichas fichas={pronta.analise.decisoes} abertos={f.r.lista} />}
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
              </div>
            ))}
        <div ref={fim} />
      </>}
      rodape={(
        <form onSubmit={(e) => { e.preventDefault(); void perguntar(texto); }} style={{ display: "flex", gap: 6 }}>
          <input className="inp" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={noAds ? "Ex: posso subir o Menta Limão?" : "Pergunte ao robô"} aria-label="Sua pergunta para o robô" style={{ fontSize: 16 }} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!texto.trim() || ocupado}>Enviar</button>
        </form>
      )}
    />
  );
}
