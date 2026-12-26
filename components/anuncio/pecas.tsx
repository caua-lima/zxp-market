"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Achado } from "@/lib/domain/anuncio/achado";
import s from "./anuncio.module.css";

/**
 * As peças que se repetem nos seis passos.
 *
 * Os campos guardam o que está sendo digitado até a pessoa sair deles. O texto
 * salvo passa por uma limpeza (espaço no fim, linha vazia), e sem isso o espaço
 * entre duas palavras sumiria no meio da digitação.
 */

/** Numa fileira que rola de lado no celular, deixa o item atual no meio. */
export function useAtualAVista<T extends HTMLElement>(atual: unknown) {
  const fileira = useRef<T>(null);
  useEffect(() => {
    const f = fileira.current, item = f?.querySelector("[aria-current]");
    if (!f || !item) return;
    const a = f.getBoundingClientRect(), b = item.getBoundingClientRect();
    f.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2);
  }, [atual]);
  return fileira;
}

/** Enquanto a IA reescreve um pedaço ninguém digita nele: o texto novo entraria por cima. */
export function Travado({ enquanto, children }: { enquanto: boolean; children: ReactNode }) {
  return <fieldset className={s.travado} disabled={enquanto} aria-busy={enquanto || undefined}>{children}</fieldset>;
}

export function Cartao({ titulo, explica, acao, children }: { titulo: string; explica?: ReactNode; acao?: ReactNode; children?: ReactNode }) {
  const id = useId();
  return (
    <section className={s.cartao} aria-labelledby={id}>
      <div className={s.cartaoCabeca}>
        <div>
          <h3 id={id} className={s.cartaoTitulo}>{titulo}</h3>
          {explica && <p className={s.explica}>{explica}</p>}
        </div>
        {acao}
      </div>
      {children}
    </section>
  );
}

type DoCampo = {
  rotulo: string; opcional?: boolean; ajuda?: ReactNode; valor: string; aoMudar: (v: string) => void; placeholder?: string;
  maximo?: number; linhas?: number; desligado?: boolean; modo?: "text" | "numeric" | "decimal"; aoLado?: ReactNode; id?: string;
  /** A unidade, depois do número ("cm") ou antes dele ("R$"). */
  sufixo?: string; prefixo?: string;
};

export function Campo({ rotulo, opcional, ajuda, valor, aoMudar, placeholder, maximo, linhas, desligado, modo, aoLado, id, sufixo, prefixo }: DoCampo) {
  const proprio = useId(), alvo = id ?? proprio;
  const [digitando, setDigitando] = useState<string | null>(null);
  const comuns = {
    id: alvo, value: digitando ?? valor, placeholder, maxLength: maximo, disabled: desligado, "aria-describedby": ajuda ? `${alvo}-ajuda` : undefined,
    onFocus: () => setDigitando(valor), onBlur: () => setDigitando(null),
  };
  const mudou = (v: string) => { setDigitando(v); aoMudar(v); };
  return (
    <div className={s.campo}>
      <span className={s.cartaoCabeca}>
        <label className={s.rotulo} htmlFor={alvo}>{rotulo}{(sufixo || prefixo) && <span className={s.soLeitor}> em {sufixo ?? prefixo}</span>}{opcional && <em> (opcional)</em>}</label>
        {aoLado}
      </span>
      {linhas
        ? <textarea {...comuns} className={`inp ${s.area}`} rows={linhas} onChange={(e) => mudou(e.target.value)} />
        : <span className={sufixo ? s.sufixo : prefixo ? s.prefixo : undefined}><input {...comuns} className="inp" type="text" inputMode={modo} autoComplete="off" onChange={(e) => mudou(e.target.value)} />{(sufixo || prefixo) && <span aria-hidden="true">{sufixo ?? prefixo}</span>}</span>}
      {ajuda && <span id={`${alvo}-ajuda`} className={s.ajuda}>{ajuda}</span>}
    </div>
  );
}

/** Uma lista editada como texto: um item por linha. Colar dez linhas de uma vez funciona. */
export function CampoLista({ valor, aoMudar, ...resto }: Omit<DoCampo, "valor" | "aoMudar"> & { valor: readonly string[]; aoMudar: (v: string[]) => void }) {
  return <Campo {...resto} linhas={resto.linhas ?? 4} valor={valor.join("\n")} aoMudar={(t) => aoMudar(t.split("\n").map((l) => l.trim()).filter(Boolean))} />;
}

export function Escolha<T extends string>({ rotulo, opcoes, valor, aoMudar, desligado }: { rotulo: string; opcoes: readonly { valor: T; nome: string; titulo?: string }[]; valor: T | null; aoMudar: (v: T) => void; desligado?: boolean }) {
  return (
    <div className={s.escolha} role="group" aria-label={rotulo}>
      {opcoes.map((o) => <button key={o.valor} type="button" aria-pressed={valor === o.valor} disabled={desligado} title={o.titulo} onClick={() => aoMudar(o.valor)}>{o.nome}</button>)}
    </div>
  );
}

/** O que falta e o que dá pra melhorar. O nível vai escrito: cor sozinha não diz nada a quem não a distingue. */
export function Achados({ lista, semNada, acao, nomes = { bloqueia: "Falta", avisa: "Melhore" } }: { lista: readonly Achado[]; semNada?: string; acao?: (a: Achado) => ReactNode; nomes?: Record<Achado["nivel"], string> }) {
  if (!lista.length) return semNada ? <p className={s.achadosOk}><span aria-hidden="true">✓</span>{semNada}</p> : null;
  const emOrdem = [...lista].sort((a, b) => Number(b.nivel === "bloqueia") - Number(a.nivel === "bloqueia"));
  return (
    <ul className={s.achados}>
      {emOrdem.map((a) => (
        <li key={`${a.codigo}:${a.trecho ?? ""}`} className={s.achado} data-nivel={a.nivel}>
          <strong>{nomes[a.nivel]}</strong>
          <span>{a.texto}</span>
          {acao?.(a)}
        </li>
      ))}
    </ul>
  );
}

/** A hora, atualizada de tempos em tempos. */
export function useAgora(cadaMs = 10_000): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), cadaMs); return () => clearInterval(t); }, [cadaMs]);
  return agora;
}

function useSegundos(desde?: number): number {
  const agora = useAgora(1000), [inicio] = useState(agora);
  return Math.max(0, Math.floor((agora - (desde ?? inicio)) / 1000));
}

/** A barra anda pelo tempo que costuma levar e nunca chega ao fim sozinha: 100% é só quando termina. */
export function Andando({ texto, desde, costuma }: { texto: string; desde?: number; costuma: number }) {
  const seg = useSegundos(desde);
  const parte = Math.min(94, (1 - Math.exp((-1.6 * seg) / costuma)) * 100);
  return (
    <div className={s.andando} role="status">
      <div className={s.andandoTexto}><span>{texto}</span><span aria-hidden="true">{seg < 60 ? `${seg} s` : `${Math.floor(seg / 60)} min ${seg % 60} s`}</span></div>
      <div className={s.barra} aria-hidden="true"><i style={{ width: `${parte}%` }} /></div>
    </div>
  );
}
