"use client";

import { useState } from "react";
import { temBloqueio } from "@/lib/domain/anuncio/achado";
import { conferirAnuncio, type Passo } from "@/lib/domain/anuncio/conferencia";
import { responder } from "@/lib/domain/anuncio/dados";
import { comTudoConfirmado, faltaConferir, linkOuTexto, naCaixa } from "@/lib/domain/anuncio/de-uma-vez";
import { ESQUEMA_DA_LEITURA, ESQUEMA_DO_ANUNCIO, lerAnuncio, pedidoDaLeitura, pedidoDoAnuncio } from "@/lib/domain/anuncio/ia";
import { juntarAnuncio } from "@/lib/domain/anuncio/juntar";
import { linhasDaFicha } from "@/lib/domain/anuncio/ligar-ficha";
import { entradaDaLeitura, entradaDoAnuncio } from "@/lib/domain/anuncio/pedidos";
import { IMAGENS } from "@/lib/domain/anuncio/imagens";
import type { Rascunho } from "@/lib/domain/anuncio/rascunho";
import { useMontagem } from "./contexto";
import { ImagensFacil } from "./ImagensFacil";
import { SaidaDoPlano } from "./LigarPlano";
import { ETAPAS, type Etapa } from "./oficina";
import { Categoria, CodigoDeBarras, Linha, LinhaAvulsa, PacoteDeEnvio, type AoMudar } from "./PassoFicha";
import { EscolherDoEstoque, Fotos, useColarLeitura } from "./PassoProduto";
import { DaEquipe, DoDono, Falta, OndeVender, Previa, Publicado } from "./PassoPublicar";
import { Andando, Campo, CampoLista, Cartao } from "./pecas";
import { PeloChatGPT } from "./PeloChatGPT";
import { PrecoFacil } from "./PrecoFacil";
import { useAutomatico } from "./programa";
import s from "./anuncio.module.css";
import f from "./ficha.module.css";
import z from "./facil.module.css";

/**
 * O jeito fácil: três telas em vez de seis.
 *
 * 1. A pessoa põe a foto, a IA faz o anúncio e ela confere tudo numa lista só.
 * 2. Um pedido vai pro ChatGPT e as oito imagens voltam juntas.
 * 3. O preço já vem calculado, e é só publicar pausado.
 *
 * O jeito completo continua existindo, pra quem quer mexer em cada detalhe.
 */
type Tela = "produto" | "imagens" | "publicar";
const TELAS: { id: Tela; nome: string }[] = [{ id: "produto", nome: "Produto" }, { id: "imagens", nome: "Imagens" }, { id: "publicar", nome: "Publicar" }];

const escrito = (r: Rascunho) => Boolean(r.titulo && (r.descricao || r.descricaoLivre));
const comImagens = (r: Rascunho) => IMAGENS.filter((i) => r.imagens[i.n].escolhida).length;
/** Abre onde a pessoa parou. */
const ondeParou = (r: Rascunho): Tela => (!escrito(r) || faltaConferir(r) ? "produto" : comImagens(r) < IMAGENS.length ? "imagens" : "publicar");

export function Facil() {
  const { anuncio, pode } = useMontagem();
  const [tela, setTela] = useState<Tela>(() => ondeParou(anuncio)), [refazendo, setRefazendo] = useState(false);
  if (anuncio.situacao === "publicado") return <Publicado />;
  const ir = (t: Tela) => { setTela(t); window.scrollTo({ top: 0 }); };
  const feito: Record<Tela, string> = {
    produto: !escrito(anuncio) ? "" : faltaConferir(anuncio) ? "Falta conferir" : "Pronto",
    imagens: comImagens(anuncio) ? `${comImagens(anuncio)} de ${IMAGENS.length}` : "", publicar: anuncio.situacao === "pronto" ? "Entregue" : "",
  };
  const acabou = (t: Tela) => feito[t] === "Pronto" || feito[t] === "Entregue" || (t === "imagens" && comImagens(anuncio) === IMAGENS.length);
  return (
    <>
      <nav aria-label="Passos do anúncio">
        <ol className={`${s.trilha} ${z.trilha}`}>
          {TELAS.map((t, i) => (
            <li key={t.id}>
              <button type="button" className={s.passo} aria-current={t.id === tela ? "step" : undefined} data-estado={acabou(t.id) ? "feito" : undefined} disabled={t.id !== "produto" && !escrito(anuncio)} onClick={() => ir(t.id)}>
                <span className={s.passoNumero} aria-hidden="true">{acabou(t.id) ? "✓" : i + 1}</span>
                <span className={s.passoTexto}><span className={s.passoNome}>{t.id === "publicar" && !pode.publicar ? "Entregar" : t.nome}</span>{feito[t.id] && <span className={s.passoFalta}>{feito[t.id]}</span>}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      {tela === "produto" && (escrito(anuncio) && !refazendo ? <Conferir aoSeguir={() => ir("imagens")} aoVoltar={() => setRefazendo(true)} /> : <Comecar refazendo={refazendo} aoFicar={() => setRefazendo(false)} />)}
      {tela === "imagens" && <ImagensFacil aoSeguir={() => ir("publicar")} />}
      {tela === "publicar" && <Publicar ir={ir} />}
    </>
  );
}

// ── 1. a foto ───────────────────────────────────────────────────────────

const NOME_DA_ETAPA: Record<Etapa, string> = { fotos: "Olhar a foto e achar a categoria", parecidos: "Ver produtos parecidos no Mercado Livre", pesquisa: "Pesquisar na internet o que falta", textos: "Escrever título, descrição e textos das imagens" };

function Comecar({ refazendo, aoFicar }: { refazendo: boolean; aoFicar: () => void }) {
  const { oficina, anuncio, ia, textos, andamento, ligarIA, mudarProduto } = useMontagem();
  const { automatico } = useAutomatico(ia), [manual, setManual] = useState(false);
  const { produto } = anuncio, fazendo = textos.rodando.includes("tudo") || textos.esperando.includes("tudo"), falha = andamento.falhas.tudo;
  if (fazendo) return <Fazendo etapa={andamento.etapa} desde={andamento.desde.tudo} />;
  return (
    <>
      <div className={s.duas}>
        <Cartao titulo="Foto do produto" explica="Uma foto nítida, de frente e com o produto inteiro. Se tiver, ponha também a da embalagem: é dela que saem as medidas." acao={<EscolherDoEstoque />}>
          <Fotos />
        </Cartao>
        <Cartao titulo="Ajude a IA" explica="Nada aqui é obrigatório. Quanto mais você der, menos sobra pra conferir.">
          <Campo rotulo="Nome do produto" opcional valor={produto.nome} maximo={120} placeholder="Ex.: Garrafa Térmica 500ml" aoMudar={(nome) => mudarProduto({ nome })} />
          <Campo rotulo="Anúncio parecido" opcional valor={produto.referenciaLink || produto.referencia} maximo={8000} placeholder="Cole o link ou o texto dele" aoMudar={(v) => mudarProduto(linkOuTexto(v))} ajuda="Serve de inspiração. Nada é copiado." />
          <Campo rotulo="O que você sabe dele" opcional linhas={3} valor={produto.sobre} maximo={6000} placeholder="Medidas, material, o texto do fornecedor…" aoMudar={(sobre) => mudarProduto({ sobre })} />
        </Cartao>
      </div>
      {falha && <p className={s.falha} role="alert">{falha.texto} <SaidaDoPlano codigo={falha.codigo} /></p>}
      {manual ? <PorFora aoFechar={() => setManual(false)} /> : automatico ? (
        <div className={z.acao}>
          <button type="button" className={`btn btn-primary ${z.grande}`} disabled={!anuncio.fotos.length} onClick={() => { aoFicar(); oficina.fazerTudo(refazendo); }}>{falha ? "Continuar de onde parou" : refazendo ? "Fazer de novo" : "Fazer o anúncio"}</button>
          <span className={s.ajuda}>{anuncio.fotos.length ? "A IA faz o resto. Leva uns 3 minutos, e você confere no fim." : "Ponha a foto pra começar."}</span>
          {/* Sem crédito, limite do mês ou programa fechado: dá pra terminar do mesmo jeito. */}
          {falha && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setManual(true)}>Fazer pelo ChatGPT</button>}
          {refazendo && <button type="button" className="btn btn-quiet btn-sm" onClick={aoFicar}>Deixar como estava</button>}
        </div>
      ) : (
        <div className={z.acao}>
          <button type="button" className={`btn btn-primary ${z.grande}`} disabled={!anuncio.fotos.length} onClick={() => setManual(true)}>Fazer pelo ChatGPT</button>
          <span className={s.ajuda}>{anuncio.fotos.length ? "São duas idas ao ChatGPT: copiar, colar e trazer a resposta." : "Ponha a foto pra começar."}</span>
          {ligarIA && <button type="button" className="btn btn-ghost btn-sm" onClick={ligarIA}>Ligar o automático</button>}
        </div>
      )}
    </>
  );
}

function Fazendo({ etapa = "fotos", desde }: { etapa?: Etapa; desde?: number }) {
  const atual = ETAPAS.indexOf(etapa);
  return (
    <Cartao titulo="Fazendo o anúncio" explica="Pode mexer em outra aba do Dash. Só não feche esta página.">
      <Andando texto={`${NOME_DA_ETAPA[etapa]}…`} desde={desde} costuma={170} />
      <ol className={z.etapas}>{ETAPAS.map((e, i) => <li key={e} data-estado={i < atual ? "feita" : i === atual ? "agora" : undefined}><span aria-hidden="true">{i < atual ? "✓" : i + 1}</span>{NOME_DA_ETAPA[e]}</li>)}</ol>
    </Cartao>
  );
}

/** Sem IA ligada neste computador: a mesma coisa em duas idas ao ChatGPT. */
function PorFora({ aoFechar }: { aoFechar: () => void }) {
  const { oficina, anuncio, categoria, mudar } = useMontagem(), lida = Boolean(anuncio.produto.descricaoVisual);
  const aoColarLeitura = useColarLeitura(oficina.procurarParecidos), visto = comTudoConfirmado(anuncio);
  return (
    <Cartao titulo={lida ? "2 de 2: escrever o anúncio" : "1 de 2: olhar a foto"}>
      {lida
        ? <PeloChatGPT key="textos" fotos={anuncio.fotos.slice(0, 1).map((x) => x.id)} pedido={() => pedidoDoAnuncio(entradaDoAnuncio(visto))} esquema={ESQUEMA_DO_ANUNCIO} aoReceber={aoFechar} aoFechar={aoFechar}
            aoColar={(r) => { const a = lerAnuncio(r, anuncio.categoria?.limiteTitulo); if (!a) return "A resposta veio sem os textos do anúncio. Peça de novo no ChatGPT."; mudar(juntarAnuncio(visto, a)); return null; }} />
        : <PeloChatGPT key="leitura" fotos={anuncio.fotos.map((x) => x.id)} pedido={() => pedidoDaLeitura(entradaDaLeitura(anuncio, categoria.lida?.ficha ?? null))} esquema={ESQUEMA_DA_LEITURA} aoColar={aoColarLeitura} aoReceber={() => {}} aoFechar={aoFechar} />}
    </Cartao>
  );
}

// ── a conferência, uma só ───────────────────────────────────────────────

function Conferir({ aoSeguir, aoVoltar }: { aoSeguir: () => void; aoVoltar: () => void }) {
  const { oficina, anuncio, ia, categoria, mudar, mudarProduto } = useMontagem(), { automatico } = useAutomatico(ia);
  const ficha = categoria.lida?.ficha ?? null, previsto = conferirAnuncio(comTudoConfirmado(anuncio), ficha);
  const { linhas, avulsos } = ficha ? linhasDaFicha(anuncio.dados, ficha) : { linhas: [], avulsos: anuncio.dados };
  const faltaAgora = previsto.passos.ficha.flatMap((a) => a.codigo.match(/^ficha_(?:falta|invalido)_(.+)$/)?.[1] ?? []);
  // Quem estava faltando fica em cima até o fim: a linha não pode sumir no meio da digitação.
  const [faltavam, setFaltavam] = useState<string[]>([]), novas = faltaAgora.filter((id) => !faltavam.includes(id));
  if (novas.length) setFaltavam([...faltavam, ...novas]);
  const emCima = linhas.filter((l) => faltavam.includes(l.campo.id)), daIA = linhas.filter((l) => l.dado?.valor && !emCima.includes(l) && l.dado.situacao !== "nao_sei" && l.dado.situacao !== "nao_se_aplica");
  const palpite = (o?: string) => (o === "suposicao" ? 0 : 1), achados = [...daIA].sort((a, b) => palpite(a.dado?.origem) - palpite(b.dado?.origem)), soltos = avulsos.filter((d) => d.valor && d.situacao !== "nao_sei");
  const mudarDado: AoMudar = (alvo, r) => mudar({ dados: responder(anuncio.dados, alvo, r) }), pedeCodigo = Boolean(ficha?.gtin.obrigatorio || ficha?.gtin.condicional);
  const conferido = !faltaConferir(anuncio);

  return (
    <>
      <p className={s.abertura}><b>O anúncio está escrito.</b> Agora confira o que a IA achou do produto. Corrija o que estiver errado e toque em <b>Está tudo certo</b>: o texto e as imagens usam só o que está aqui.</p>
      <div className={s.duas}>
        <div className={s.coluna}>
          {(emCima.length > 0 || faltavam.includes("BRAND")) && (
            <Cartao titulo="Só você sabe" explica="A IA não achou, e o Mercado Livre pede.">
              {faltavam.includes("BRAND") && !emCima.some((l) => l.campo.id === "BRAND") && <Campo rotulo="Marca" valor={anuncio.produto.marca} maximo={60} placeholder='Sem marca? Escreva "Genérica"' aoMudar={(marca) => mudarProduto({ marca })} />}
              {emCima.length > 0 && <ul className={f.linhas}>{emCima.map((l) => <Linha key={l.campo.id} linha={l} simples aoMudar={mudarDado} />)}</ul>}
            </Cartao>
          )}
          <Cartao titulo="O que a IA achou" explica="Errado? Escreva por cima. Não tem certeza? Tire.">
            {!ficha && anuncio.categoria && !categoria.erro && <p className={s.vazio} role="status">Lendo o que o Mercado Livre pede…</p>}
            <div className={s.linha}>
              <Campo rotulo="Nome" valor={anuncio.produto.nome} maximo={120} aoMudar={(nome) => mudarProduto({ nome })} />
              {!faltavam.includes("BRAND") && <Campo rotulo="Marca" valor={anuncio.produto.marca} maximo={60} aoMudar={(marca) => mudarProduto({ marca })} />}
            </div>
            {achados.length + soltos.length > 0
              ? <ul className={f.linhas}>{achados.map((l) => <Linha key={l.campo.id} linha={l} simples aoMudar={mudarDado} />)}{soltos.map((d) => <LinhaAvulsa key={d.id} dado={d} simples aoMudar={mudarDado} aoTirar={() => mudar({ dados: anuncio.dados.filter((x) => x !== d) })} />)}</ul>
              : <p className={s.vazio}>Nenhum dado ainda.</p>}
          </Cartao>
        </div>
        <div className={s.coluna}>
          <PacoteDeEnvio />
          {pedeCodigo && <CodigoDeBarras />}
          <Cartao titulo="O que vem na caixa" explica="Um item por linha.">
            <CampoLista rotulo="Itens" linhas={3} valor={naCaixa(anuncio)} placeholder="1x Garrafa" aoMudar={(acompanha) => mudar({ acompanha, acompanhaSugerido: [] })} />
          </Cartao>
          <Categoria simples />
        </div>
      </div>
      <div className={s.rodape}>
        <span className={s.rodapeTexto}>{temBloqueio(previsto.passos.ficha) ? <>Pode seguir e completar depois. <b>Pra publicar ainda vai faltar:</b> {previsto.passos.ficha.find((a) => a.nivel === "bloqueia")?.texto}</> : <b>Nada faltando.</b>}</span>
        <button type="button" className="btn btn-ghost" onClick={aoVoltar}>Trocar a foto</button>
        <button type="button" className="btn btn-primary" onClick={() => { oficina.confirmar(automatico); aoSeguir(); }}>{conferido ? "Ir pras imagens ›" : "Está tudo certo ›"}</button>
      </div>
    </>
  );
}

// ── 3. publicar ─────────────────────────────────────────────────────────

function Publicar({ ir }: { ir: (t: Tela) => void }) {
  const { anuncio, pode, irPara } = useMontagem();
  // Consertar uma frase só dá no jeito completo. O resto se resolve aqui mesmo.
  const abrir = (p: Passo) => (p === "produto" || p === "ficha" ? ir("produto") : p === "imagens" && !anuncio.imagens[1].escolhida ? ir("imagens") : irPara(p));
  return (
    <>
      {anuncio.publicacoes.length > 0 && <Publicado parcial />}
      <div className={s.duas}>
        <div className={s.coluna}><OndeVender />{pode.preco && <PrecoFacil />}</div>
        <div className={s.coluna}><Previa /><Falta soOQueFalta aoAbrir={abrir} />{pode.publicar ? <DoDono /> : <DaEquipe />}</div>
      </div>
    </>
  );
}
