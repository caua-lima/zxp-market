"use client";

import { useState } from "react";
import StatusBadge from "@/components/StatusBadge";
import { haQuantoTempo } from "@/lib/domain/ao-vivo";
import type { ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import { gruposPraCorrigir, ondeEstao, type AnuncioNoAr, type ConferenciaNoAr, type GrupoNoAr } from "@/lib/domain/anuncio/no-ar";
import { api } from "./api";
import { CorrigirDescricao } from "./CorrigirDescricao";
import { Andando, useAgora } from "./pecas";
import s from "./anuncio.module.css";
import l from "./lista.module.css";

/**
 * As descrições dos anúncios que já vendem: o que o comprador está vendo
 * errado, com o conserto pronto. Só do dono.
 *
 * Abre com o resultado guardado. Ler tudo de novo no Mercado Livre é um clique.
 */
export function NoAr({ conferencia: c, produtos, ligada, aoMudar }: { conferencia: ConferenciaNoAr | null; produtos?: readonly ProdutoParaAnunciar[]; ligada: boolean; aoMudar: (c: ConferenciaNoAr | null) => void }) {
  const agora = useAgora(60_000);
  const [lendo, setLendo] = useState(false), [erro, setErro] = useState(""), [aberto, setAberto] = useState<GrupoNoAr | null>(null);
  const grupos = c ? gruposPraCorrigir(c) : [], trocados = c?.anuncios.filter((a) => a.trocada) ?? [];

  async function conferir() {
    setLendo(true); setErro("");
    try { aoMudar(await api.noAr.conferir()); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui conferir."); }
    setLendo(false);
  }

  return (
    <section className={`${s.coluna} ${l.noAr}`} aria-label="Descrições no ar">
      <div className={s.cartao}>
        <div className={s.iaLinha}>
          <div className={s.iaTexto}>
            <h3 className={s.cartaoTitulo}>Descrições que já estão no ar</h3>
            <p className={s.explica}>{c ? <Resumo c={c} grupos={grupos} agora={agora} /> : "O Dash lê a descrição dos seus anúncios, mostra o que o comprador vê errado e traz o texto corrigido. Nada muda no Mercado Livre sem você aplicar."}</p>
          </div>
          {!lendo && <button type="button" className={`btn ${c ? "btn-ghost" : "btn-primary"}`} onClick={() => void conferir()}>{c ? "Conferir de novo" : "Conferir agora"}</button>}
        </div>
        {lendo && <Andando texto="Lendo a descrição de cada anúncio…" costuma={12} />}
        {erro && <p className={s.falha} role="alert">{erro}</p>}
        {c && c.semLer.length > 0 && !lendo && <p className={s.vazio}>O Mercado Livre não respondeu por {c.semLer.length === 1 ? "um anúncio" : `${c.semLer.length} anúncios`}: {c.semLer.join(", ")}. Confira de novo daqui a pouco.</p>}
      </div>

      {grupos.length > 0 && <ul className={l.lista}>{grupos.map((g) => <Item key={g.marca} g={g} aoAbrir={() => setAberto(g)} />)}</ul>}
      {trocados.length > 0 && <Trocados lista={trocados} agora={agora} aoMudar={aoMudar} />}
      <CorrigirDescricao grupo={aberto} produtos={produtos} ligada={ligada} aoFechar={() => setAberto(null)} aoMudar={aoMudar} />
    </section>
  );
}

function Resumo({ c, grupos, agora }: { c: ConferenciaNoAr; grupos: GrupoNoAr[]; agora: number }) {
  const noAr = (grave: boolean) => grupos.filter((g) => g.grave === grave).flatMap((g) => g.anuncios).filter((a) => !a.pausado).length, erradas = noAr(true), olhar = noAr(false);
  const pausadas = grupos.flatMap((g) => g.anuncios).filter((a) => a.pausado).length;
  return <>{c.conferidos} {c.conferidos === 1 ? "conferida" : "conferidas"} {haQuantoTempo(c.em, agora)}. <b>{erradas === 0 ? "Nenhuma no ar com erro." : erradas === 1 ? "Uma no ar precisa de correção." : `${erradas} no ar precisam de correção.`}</b>{olhar > 0 && ` ${olhar === 1 ? "Outra vale" : `Outras ${olhar} valem`} uma olhada.`}{pausadas > 0 && ` ${pausadas === 1 ? "Mais uma, pausada, também tem" : `Mais ${pausadas}, pausadas, também têm`} o que arrumar.`}</>;
}

function Item({ g, aoAbrir }: { g: GrupoNoAr; aoAbrir: () => void }) {
  const [a] = g.anuncios, resto = g.achados.length - 1;
  return (
    <li className={l.item}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={l.foto}>{a.miniatura ? <img src={a.miniatura} alt="" loading="lazy" /> : <span aria-hidden="true">?</span>}</span>
      <span className={l.texto}>
        <button type="button" className={l.abrir} onClick={aoAbrir}>{a.titulo}</button>
        <span className={l.titulo}>{g.achados[0].texto}{resto > 0 && ` E mais ${resto}.`}</span>
        <span className={s.ajuda}>{ondeEstao(g.anuncios)}{g.anuncios.length > 1 && ` · ${g.anuncios.length} anúncios com este texto`}</span>
      </span>
      <span className={l.lado}>
        <StatusBadge tom={g.grave ? "erro" : "atencao"} icone="!">{g.grave ? "Corrigir" : "Olhar"}</StatusBadge>
        {g.anuncios.every((x) => x.pausado) && <span className={s.ajuda}>Pausado</span>}
      </span>
    </li>
  );
}

/** O que foi trocado por aqui. A volta fica à mão enquanto ninguém mexer no texto de novo. */
function Trocados({ lista, agora, aoMudar }: { lista: AnuncioNoAr[]; agora: number; aoMudar: (c: ConferenciaNoAr | null) => void }) {
  const [indo, setIndo] = useState(""), [erro, setErro] = useState("");
  async function voltar(a: AnuncioNoAr) {
    if (!window.confirm(`Voltar a descrição de "${a.titulo}" pro texto de antes? Os erros que ela tinha voltam junto.`)) return;
    setIndo(a.mlb); setErro("");
    try { aoMudar((await api.noAr.voltar(a.mlb)).conferencia); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui voltar."); }
    setIndo("");
  }
  return (
    <details className={s.dobra}>
      <summary>{lista.length === 1 ? "Uma descrição trocada por aqui" : `${lista.length} descrições trocadas por aqui`}</summary>
      {erro && <p className={s.falha} role="alert">{erro}</p>}
      <ul className={l.trocados}>
        {lista.map((a) => (
          <li key={a.mlb}>
            <span><b>{a.titulo}</b><span className={s.ajuda}>{ondeEstao([a])} · {a.mlb} · trocada {haQuantoTempo(a.trocada?.em ?? agora, agora)}</span></span>
            {a.trocada?.semAntes
              ? <span className={s.ajuda}>Antes não tinha descrição</span>
              : <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(indo)} onClick={() => void voltar(a)}>{indo === a.mlb ? "Voltando…" : "Voltar ao texto de antes"}</button>}
          </li>
        ))}
      </ul>
    </details>
  );
}
