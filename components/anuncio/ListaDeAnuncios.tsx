"use client";

import MenuDeAcoes from "@/components/MenuDeAcoes";
import StatusBadge from "@/components/StatusBadge";
import { haQuantoTempo } from "@/lib/domain/ao-vivo";
import { QUANTAS_IMAGENS } from "@/lib/domain/anuncio/imagens";
import type { ResumoDoRascunho, SituacaoDoRascunho } from "@/lib/domain/anuncio/rascunho";
import { useResumosVivos, type ResumoVivo } from "./oficina";
import { useAgora } from "./pecas";
import s from "./anuncio.module.css";
import l from "./lista.module.css";

type DaLista = { anuncios: ResumoVivo[]; abrindo: string; dono: boolean; aoAbrir: (id: string) => void; aoDuplicar: (id: string) => void; aoApagar: (a: ResumoDoRascunho) => void };

type Grupo = SituacaoDoRascunho | "refeito";
/** Refeito e já aplicado sai do meio do que ainda está sendo montado. */
const grupoDe = (a: ResumoVivo): Grupo => (a.refaz?.aplicadoEm && a.situacao === "montando" ? "refeito" : a.situacao);
const GRUPOS: { situacao: Grupo; nome: (dono: boolean) => string }[] = [
  { situacao: "pronto", nome: (dono) => (dono ? "Prontos pra você publicar" : "Com o dono, pra publicar") },
  { situacao: "montando", nome: () => "Em montagem" },
  { situacao: "refeito", nome: () => "Refeitos" },
  { situacao: "publicado", nome: () => "Publicados" },
];

/** O que veio do banco, com os anúncios que passaram pela tela já em dia. Sem nenhum, explica como funciona. */
export function ListaDeAnuncios({ anuncios: doBanco, dono, aoCriar, ...resto }: DaLista & { aoCriar: () => void }) {
  const agora = useAgora(60_000), vivos = useResumosVivos();
  const anuncios = [...vivos.values(), ...doBanco.filter((a) => !vivos.has(a.id))].sort((a, z) => z.atualizadoEm - a.atualizadoEm);
  if (!anuncios.length) return <ComoFunciona dono={dono} aoCriar={aoCriar} criando={resto.abrindo === "novo"} />;
  return (
    <>
      {GRUPOS.map((g) => {
        const deste = anuncios.filter((a) => grupoDe(a) === g.situacao);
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

function Item({ a, agora, abrindo, aoAbrir, aoDuplicar, aoApagar }: { a: ResumoVivo; agora: number } & Omit<DaLista, "anuncios" | "dono">) {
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
        <span className={s.ajuda}>{a.variacao && `${a.variacao} · `}{a.refaz && `${a.refaz.mlb} · `}{a.situacao === "publicado" ? a.mlbs.join(" · ") : `${a.imagensProntas} de ${QUANTAS_IMAGENS} imagens`} · {a.fazendo || `mexido ${haQuantoTempo(a.atualizadoEm, agora)}`}</span>
      </span>
      <span className={l.lado}>
        {a.situacao === "pronto" && <StatusBadge tom="ok" icone="✓">Pronto</StatusBadge>}
        {a.refaz && a.situacao !== "pronto" && <StatusBadge tom={a.refaz.aplicadoEm ? "ok" : "info"} icone={a.refaz.aplicadoEm ? "✓" : undefined}>{a.refaz.aplicadoEm ? "Aplicado" : "Refazendo"}</StatusBadge>}
        {a.situacao === "publicado" && <StatusBadge tom="info">Publicado</StatusBadge>}
        <MenuDeAcoes rotuloAcessivel={`Mais ações de ${nome}`} itens={[{ rotulo: "Duplicar pra outra cor ou sabor", onClick: () => aoDuplicar(a.id) }, { rotulo: a.situacao === "publicado" ? "Tirar da lista" : "Apagar", perigo: true, onClick: () => aoApagar(a) }]} />
      </span>
    </li>
  );
}

/** Primeira vez: o que acontece, em três linhas, e o botão. A equipe monta; quem publica é o dono. */
function ComoFunciona({ dono, aoCriar, criando }: { dono: boolean; aoCriar: () => void; criando: boolean }) {
  return (
    <section className={l.primeira} aria-label="Como funciona">
      <ol>
        <li><b>Ponha a foto e toque em Fazer o anúncio.</b><span>A IA acha a categoria, os dados e escreve tudo. Você confere uma vez.</span></li>
        <li><b>Peça as imagens ao ChatGPT.</b><span>Um pedido só faz as oito. Traga todas juntas e o Dash põe em ordem.</span></li>
        {dono
          ? <li><b>Publique pausado.</b><span>O preço já vem com 50% de margem. Só começa a vender quando você puser estoque.</span></li>
          : <li><b>Marque como pronto.</b><span>O dono recebe um aviso, define o preço e publica.</span></li>}
      </ol>
      <button type="button" className="btn btn-primary" onClick={aoCriar} disabled={criando}>{criando ? "Abrindo…" : "Criar o primeiro anúncio"}</button>
    </section>
  );
}
