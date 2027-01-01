"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import MenuDeAcoes from "@/components/MenuDeAcoes";
import { conferirAnuncio, passosDe, type Conferencia, type Passo } from "@/lib/domain/anuncio/conferencia";
import { semRefazerSozinho } from "@/lib/domain/anuncio/de-uma-vez";
import type { PedidoDeMudanca } from "@/lib/domain/anuncio/juntar";
import type { ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import type { Rascunho } from "@/lib/domain/anuncio/rascunho";
import { idDaAcao } from "./AcaoDaIA";
import { api, type CategoriaDaTela, type EstadoDaIA, type PodeNaTela } from "./api";
import { MontagemCtx, type Montagem as DadosDaMontagem } from "./contexto";
import { abrirOficina, useOficina } from "./oficina";
import { useAutomatico } from "./programa";
import { Facil } from "./Facil";
import { PassoComparar } from "./PassoComparar";
import { PassoFicha } from "./PassoFicha";
import { PassoImagens } from "./PassoImagens";
import { PassoPreco } from "./PassoPreco";
import { PassoProduto } from "./PassoProduto";
import { PassoPublicar } from "./PassoPublicar";
import { PassoTextos } from "./PassoTextos";
import { useAtualAVista } from "./pecas";
import s from "./anuncio.module.css";

const TELA: Record<Passo, () => React.ReactNode> = { produto: PassoProduto, ficha: PassoFicha, textos: PassoTextos, imagens: PassoImagens, preco: PassoPreco, publicar: PassoPublicar };
const SALVO = { salvo: "Salvo", salvando: "Salvando…" } as const;

type DaMontagem = {
  inicial: Rascunho; pode: PodeNaTela; ia: EstadoDaIA; produtos?: ProdutoParaAnunciar[];
  aoVoltar: () => void; aoDuplicar: (anuncio: Rascunho) => void; aoApagar: (anuncio: Rascunho) => void; ligarIA?: () => void;
};

/** O anúncio aberto. Começa no jeito fácil (três telas); os seis passos ficam em "Todos os detalhes". Tudo salvo sozinho. */
export function Montagem({ inicial, pode, ia, produtos, aoVoltar, aoDuplicar, aoApagar, ligarIA }: DaMontagem) {
  const [oficina] = useState(() => abrirOficina(inicial, pode));
  const { anuncio, salvo, textos, imagens, andamento } = useOficina(oficina);
  const categoria = useCategoria(anuncio.categoria?.id ?? "");
  const conferencia = useMemo(() => conferirAnuncio(anuncio, categoria.lida?.ficha ?? null), [anuncio, categoria.lida]);
  const publicado = anuncio.situacao === "publicado", naVisao = useMemo(() => comoAPessoaVe(conferencia, categoria.lendo), [conferencia, categoria.lendo]);
  const passos = passosDe(anuncio);
  const [passo, setPasso] = useState<Passo>(() => (publicado ? "publicar" : anuncio.refaz && !anuncio.descricao && !anuncio.descricaoLivre && !anuncio.avaliacao.length ? "produto" : primeiroComAlgo(naVisao, pode, passos)));
  const [manual, abrirManual] = useState(""), { automatico } = useAutomatico(ia);
  const trilha = useAtualAVista<HTMLOListElement>(passo);

  // Refazer e cópia partem de um anúncio pronto: ali se mexe em pedaços, e o jeito completo serve melhor.
  const temFacil = !anuncio.refaz && !anuncio.copia, [completo, setCompleto] = useState(false), facil = temFacil && !completo;
  const irPara = (p: Passo) => { setPasso(p); setCompleto(true); window.scrollTo({ top: 0 }); };
  const vezDaIA = trabalhoDaIA(passo, anuncio), trabalhando = vezDaIA && (textos.rodando.includes(vezDaIA.tarefa) || textos.esperando.includes(vezDaIA.tarefa));
  const noManual = vezDaIA && manual === vezDaIA.tarefa, oferecer = vezDaIA && !trabalhando && !noManual;
  function chamarIA(tarefa: string) {
    document.getElementById(idDaAcao(tarefa))?.scrollIntoView({ block: "center" });
    if (!automatico) abrirManual(tarefa);
    else if (tarefa === "ler_fotos") oficina.lerFotos();
    else if (tarefa === "avaliar_fotos") oficina.avaliarFotos();
    else oficina.escrever();
  }
  const mudar = useCallback((m: PedidoDeMudanca) => oficina.salvador.mudar(semRefazerSozinho(m)), [oficina]);
  const i = passos.findIndex((p) => p.id === passo), antes = passos[i - 1], depois = passos[i + 1], Tela = passo === "publicar" && anuncio.refaz ? PassoComparar : TELA[publicado ? "publicar" : passo];

  const dados: DadosDaMontagem = {
    oficina, anuncio, pode, ia, produtos, categoria, conferencia: naVisao, textos, imagens, andamento, ligarIA, irPara, manual, abrirManual,
    mudar, mudarProduto: (campos) => oficina.salvador.mudar({ campos }), duplicar: () => aoDuplicar(anuncio),
  };
  return (
    <MontagemCtx.Provider value={dados}>
      <div className={s.montagem}>
        <div className={s.topo}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={aoVoltar}>‹ Anúncios</button>
          {anuncio.miniatura && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={s.topoFoto} src={anuncio.miniatura} alt="" />
          )}
          <div className={s.topoNome}>
            <h2>{anuncio.produto.nome || "Anúncio novo"}</h2>
            {publicado
              ? <span className={s.salvo}>Publicado</span>
              : <span className={s.salvo} data-situacao={salvo.situacao} role="status">{salvo.situacao === "falhou" ? `Ainda não salvou: ${salvo.erro.replace(/\s*Tente de novo\.$/, "")} Tentando de novo…` : salvo.situacao === "parado" ? salvo.erro : SALVO[salvo.situacao]}</span>}
          </div>
          <div className={s.topoAcoes}>
            {temFacil && !publicado && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setCompleto(facil); window.scrollTo({ top: 0 }); }}>{facil ? "Todos os detalhes" : "‹ Voltar pro jeito fácil"}</button>}
            <MenuDeAcoes className="btn btn-ghost btn-sm" rotuloAcessivel="Mais ações deste anúncio" itens={[
              { rotulo: "Duplicar pra outra cor ou sabor", onClick: () => aoDuplicar(anuncio) },
              { rotulo: "Apagar este anúncio", perigo: true, onClick: () => aoApagar(anuncio) },
            ]} />
          </div>
        </div>

        {!facil && !publicado && (
          <nav aria-label="Passos do anúncio">
            <ol className={s.trilha} data-passos={passos.length} ref={trilha}>
              {passos.map((p, k) => {
                const { estado, texto } = situacaoDoPasso(p.id, naVisao, anuncio, pode);
                return (
                  <li key={p.id}>
                    <button type="button" className={s.passo} aria-current={p.id === passo ? "step" : undefined} data-estado={estado} onClick={() => irPara(p.id)}>
                      <span className={s.passoNumero} aria-hidden="true">{estado === "feito" ? "✓" : k + 1}</span>
                      <span className={s.passoTexto}><span className={s.passoNome}>{p.id === "publicar" && !pode.publicar ? "Revisar" : p.nome}</span><span className={s.passoFalta}>{texto}</span></span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        )}

        {facil ? <Facil /> : <Tela />}

        {!facil && !publicado && (
          <div className={s.rodape}>
            {antes && <button type="button" className="btn btn-ghost" onClick={() => irPara(antes.id)}>‹ {antes.nome}</button>}
            <span className={s.rodapeTexto}>{trabalhando ? vezDaIA.andando : noManual ? <><b>Siga os três passos na tela.</b> Quando a resposta entrar, este aviso some.</> : vezDaIA ? vezDaIA.texto : passo === "publicar" && anuncio.refaz ? <><b>Nada muda no Mercado Livre</b> {pode.publicar ? "até você aplicar." : "até o dono aplicar."}</> : oQueFalta(naVisao, passo)}</span>
            {depois && <button type="button" className={`btn ${vezDaIA && !trabalhando ? "btn-ghost" : "btn-primary"}`} onClick={() => irPara(depois.id)}>{depois.id === "publicar" && !pode.publicar ? "Revisar" : depois.nome} ›</button>}
            {oferecer && <button type="button" className="btn btn-primary" onClick={() => chamarIA(vezDaIA.tarefa)}>{vezDaIA.rotulo}{automatico ? "" : " pelo ChatGPT"}</button>}
          </div>
        )}
      </div>
    </MontagemCtx.Provider>
  );
}

/** A ficha da categoria escolhida, lida do Mercado Livre. */
function useCategoria(id: string) {
  const [lida, setLida] = useState<{ id: string; dados: CategoriaDaTela | null; erro: string }>({ id: "", dados: null, erro: "" });
  const [vez, setVez] = useState(0);
  useEffect(() => {
    if (!id) return;
    let vale = true;
    api.categoria(id).then((dados) => { if (vale) setLida({ id, dados, erro: "" }); }, (e: Error) => { if (vale) setLida({ id, dados: null, erro: e.message }); });
    return () => { vale = false; };
  }, [id, vez]);
  const desta = lida.id === id;
  return useMemo(() => ({ lida: desta ? lida.dados : null, erro: desta ? lida.erro : "", lendo: Boolean(id) && !desta, tentar: () => { setLida({ id: "", dados: null, erro: "" }); setVez((v) => v + 1); } }), [desta, id, lida]);
}

/** Enquanto a ficha chega, "não consegui ler" ainda não é verdade. */
const comoAPessoaVe = (c: Conferencia, lendo: boolean): Conferencia => (lendo ? { ...c, passos: { ...c.passos, ficha: c.passos.ficha.filter((a) => a.codigo !== "ficha_carregando") } } : c);

const bloqueios = (c: Conferencia, p: Passo) => c.passos[p].filter((a) => a.nivel === "bloqueia").length;

/** Abre onde a pessoa tem algo a fazer. Preço, só pra quem define. */
const primeiroComAlgo = (c: Conferencia, pode: PodeNaTela, passos: ReturnType<typeof passosDe>): Passo => passos.find((p) => bloqueios(c, p.id) && (p.id !== "preco" || pode.preco))?.id ?? "publicar";

function situacaoDoPasso(p: Passo, c: Conferencia, r: Rascunho, pode: PodeNaTela): { estado?: "feito" | "avisos"; texto: string } {
  if (p === "preco" && !pode.preco) return r.precoDefinido ? { estado: "feito", texto: "Definido" } : { texto: "Com o dono" };
  if (p === "publicar" && !pode.publicar && r.situacao === "pronto") return { estado: "feito", texto: "Entregue" };
  if (r.refaz && p === "publicar" && r.situacao !== "pronto") return r.refaz.aplicado ? { estado: "feito", texto: "Aplicado" } : { texto: "Antes e depois" };
  if (r.refaz && p === "textos" && trabalhoDaIA(p, r)) return { texto: "Pra refazer" };
  const falta = bloqueios(c, p), avisos = c.passos[p].length - falta;
  if (falta) return { texto: `${falta} a fazer` };
  return avisos ? { estado: "avisos", texto: `${avisos} pra melhorar` } : { estado: "feito", texto: "Pronto" };
}

/** O que a IA ainda faz neste passo antes de valer a pena seguir. O rodapé oferece isso primeiro. */
function trabalhoDaIA(p: Passo, r: Rascunho): { tarefa: string; rotulo: string; texto: React.ReactNode; andando: React.ReactNode } | null {
  if (p === "produto" && r.fotos.length > 0 && r.produto.nome && !r.produto.descricaoVisual) return { tarefa: "ler_fotos", rotulo: "Ler as fotos", texto: <><b>Agora a IA lê as fotos.</b> É ela que preenche a ficha do próximo passo.</>, andando: <><b>A IA está lendo as fotos.</b> Pode continuar preenchendo.</> };
  if (p === "textos" && r.produto.nome && (r.refaz || !r.titulo) && !r.descricao && !r.descricaoLivre) return { tarefa: "escrever", rotulo: "Escrever o anúncio", texto: <><b>Agora a IA escreve o anúncio.</b> Sai tudo de uma vez e você revisa.</>, andando: <><b>A IA está escrevendo o anúncio.</b> Dá pra ir vendo os outros passos.</> };
  if (p === "imagens" && r.refaz && !r.avaliacao.length) return { tarefa: "avaliar_fotos", rotulo: "Avaliar as fotos", texto: <><b>Agora a IA olha as fotos de hoje.</b> Ela diz qual fica e qual refazer.</>, andando: <><b>A IA está olhando as fotos.</b> Leva menos de um minuto.</> };
  return null;
}

function oQueFalta(c: Conferencia, p: Passo): React.ReactNode {
  const falta = c.passos[p].filter((a) => a.nivel === "bloqueia");
  if (!falta.length) return c.passos[p].length ? <><b>Dá pra seguir.</b> Pra melhorar: {c.passos[p][0].texto}</> : <b>Este passo está pronto.</b>;
  return <><b>{falta.length === 1 ? "Falta 1 coisa:" : `Faltam ${falta.length} coisas:`}</b> {falta[0].texto}</>;
}
