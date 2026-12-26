"use client";

import MenuDeAcoes from "@/components/MenuDeAcoes";
import StatusBadge from "@/components/StatusBadge";
import { haQuantoTempo } from "@/lib/domain/ao-vivo";
import type { ResumoDoRascunho, SituacaoDoRascunho } from "@/lib/domain/anuncio/rascunho";
import { useAgora } from "./pecas";
import s from "./anuncio.module.css";
import l from "./lista.module.css";

type DaLista = { anuncios: ResumoDoRascunho[]; abrindo: string; dono: boolean; aoAbrir: (id: string) => void; aoDuplicar: (id: string) => void; aoApagar: (a: ResumoDoRascunho) => void };

const GRUPOS: { situacao: SituacaoDoRascunho; nome: (dono: boolean) => string }[] = [
  { situacao: "pronto", nome: (dono) => (dono ? "Prontos pra você publicar" : "Com o dono, pra publicar") },
  { situacao: "montando", nome: () => "Em montagem" },
  { situacao: "publicado", nome: () => "Publicados" },
];

export function ListaDeAnuncios({ anuncios, dono, ...resto }: DaLista) {
  const agora = useAgora(60_000);
  return (
    <>
      {GRUPOS.map((g) => {
        const deste = anuncios.filter((a) => a.situacao === g.situacao);
        return deste.length > 0 && (
          <section key={g.situacao} aria-label={g.nome(dono)}>
            <h3 className={l.grupo}>{g.nome(dono)} <span>{deste.length}</span></h3>
            <ul className={l.lista}>{deste.map((a) => <Item key={a.id} a={a} agora={agora} {...resto} />)}</ul>
          </section>
        );
      })}
    </>
  );
}

function Item({ a, agora, abrindo, aoAbrir, aoDuplicar, aoApagar }: { a: ResumoDoRascunho; agora: number } & Omit<DaLista, "anuncios" | "dono">) {
  const nome = a.nome || "Sem nome ainda";
  return (
    <li className={l.item}>
      <span className={l.foto}>
        {a.miniatura
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={a.miniatura} alt="" />
          : <span aria-hidden="true">?</span>}
      </span>
      <span className={l.texto}>
        <button type="button" className={l.abrir} onClick={() => aoAbrir(a.id)} disabled={Boolean(abrindo)}>{abrindo === a.id ? "Abrindo…" : nome}</button>
        {a.titulo && a.titulo !== a.nome && <span className={l.titulo}>{a.titulo}</span>}
        <span className={s.ajuda}>{a.situacao === "publicado" ? a.mlbs.join(" · ") : `${a.imagensProntas} de 7 imagens`} · mexido {haQuantoTempo(a.atualizadoEm, agora)}</span>
      </span>
      <span className={l.lado}>
        {a.situacao === "pronto" && <StatusBadge tom="ok" icone="✓">Pronto</StatusBadge>}
        {a.situacao === "publicado" && <StatusBadge tom="info">Publicado</StatusBadge>}
        <MenuDeAcoes rotuloAcessivel={`Mais ações de ${nome}`} itens={[{ rotulo: "Duplicar pra outra cor ou sabor", onClick: () => aoDuplicar(a.id) }, { rotulo: a.situacao === "publicado" ? "Tirar da lista" : "Apagar", perigo: true, onClick: () => aoApagar(a) }]} />
      </span>
    </li>
  );
}

/** Primeira vez: o que acontece, em três linhas, e o botão. */
export function ComoFunciona({ aoCriar, criando }: { aoCriar: () => void; criando: boolean }) {
  return (
    <section className={l.primeira} aria-label="Como funciona">
      <ol>
        <li><b>Ponha a foto e o nome.</b><span>A IA olha o produto, acha a categoria e sugere a ficha. Você confirma.</span></li>
        <li><b>Receba o anúncio escrito.</b><span>Título, campo Modelo, descrição e as sete imagens, dentro das regras do Mercado Livre.</span></li>
        <li><b>Publique pausado.</b><span>Full, Agências ou os dois. Só começa a vender quando você puser estoque.</span></li>
      </ol>
      <button type="button" className="btn btn-primary" onClick={aoCriar} disabled={criando}>{criando ? "Abrindo…" : "Criar o primeiro anúncio"}</button>
    </section>
  );
}
