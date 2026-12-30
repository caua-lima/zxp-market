"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { semAcento } from "@/lib/domain/anuncio/palavras";
import type { ResumoDoRascunho } from "@/lib/domain/anuncio/rascunho";
import type { AnuncioPraRefazer } from "@/lib/ml/refazer";
import { api } from "./api";
import { Andando, Campo } from "./pecas";
import s from "./anuncio.module.css";
import l from "./lista.module.css";
import r from "./refazer.module.css";

/** Escolhe o anúncio que está no ar. Escolher só lê: nada muda no Mercado Livre. */
export function EscolherPraRefazer({ rascunhos, aoFechar, aoContinuar, aoTrazer }: {
  rascunhos: readonly ResumoDoRascunho[]; aoFechar: () => void; aoContinuar: (id: string) => void; aoTrazer: (mlb: string) => Promise<void>;
}) {
  const [lista, setLista] = useState<AnuncioPraRefazer[] | null>(null), [busca, setBusca] = useState(""), [erro, setErro] = useState(""), [trazendo, setTrazendo] = useState("");
  useEffect(() => {
    let vale = true;
    api.refazer.listar().then((x) => { if (vale) setLista(x); }, (e: Error) => { if (vale) setErro(e.message); });
    return () => { vale = false; };
  }, []);
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean), achados = (lista ?? []).filter((a) => { const t = semAcento(`${a.titulo} ${a.mlb}`); return palavras.every((p) => t.includes(p)); });
  const comecados = new Map(rascunhos.flatMap((x) => (x.refaz ? [[x.refaz.mlb, x.id] as const] : [])));

  async function escolher(a: AnuncioPraRefazer) {
    const ja = comecados.get(a.mlb);
    if (ja) return aoContinuar(ja);
    setTrazendo(a.mlb); setErro("");
    try { await aoTrazer(a.mlb); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui trazer este anúncio."); setTrazendo(""); }
  }
  return (
    <Modal open onClose={() => { if (!trazendo) aoFechar(); }} wide titulo="Refazer um anúncio que está no ar">
      <div className={s.coluna}>
        <div>
          <h3 className={s.cartaoTitulo}>Refazer um anúncio que está no ar</h3>
          <p className={s.explica}>Continua sendo o mesmo anúncio, com as vendas e as avaliações dele. Nada muda no Mercado Livre até o dono aplicar.</p>
        </div>
        {trazendo ? <Andando texto="Trazendo as fotos, os textos e a ficha…" costuma={12} /> : (
          <>
            <Campo rotulo="Procurar" valor={busca} placeholder="Ex.: coador" aoMudar={setBusca} />
            {!lista && !erro && <Andando texto="Buscando os seus anúncios…" costuma={5} />}
            {lista && !achados.length && <p className={s.vazio}>Nenhum anúncio com esse nome. Os de catálogo não aparecem: a página deles é do Mercado Livre.</p>}
          </>
        )}
        {erro && <p className={s.falha} role="alert">{erro}</p>}
        {!trazendo && achados.length > 0 && (
          <ul className={r.escolher}>
            {achados.map((a) => (
              <li key={a.mlb} className={l.item}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <span className={l.foto}>{a.miniatura ? <img src={a.miniatura} alt="" loading="lazy" /> : <span aria-hidden="true">?</span>}</span>
                <span className={l.texto}>
                  <button type="button" className={l.abrir} onClick={() => void escolher(a)}>{a.titulo}</button>
                  <span className={s.ajuda}>{a.full ? "Full" : "Agências"} · {a.mlb}{a.pausado && " · pausado"}{comecados.has(a.mlb) && <b> · já começado, continuar</b>}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <span><button type="button" className="btn btn-ghost" disabled={Boolean(trazendo)} onClick={aoFechar}>Fechar</button></span>
      </div>
    </Modal>
  );
}
