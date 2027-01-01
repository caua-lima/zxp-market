"use client";

import { useRef, useState } from "react";
import { temBloqueio } from "@/lib/domain/anuncio/achado";
import { conferirRoteiro, IMAGENS, montarPrompt, type NumeroDaImagem, type RoteiroDaImagem, type TipoDeImagem } from "@/lib/domain/anuncio/imagens";
import { montarPedidoUnico } from "@/lib/domain/anuncio/pedido-unico";
import { useMontagem } from "./contexto";
import { baixarFoto, copiarFoto, imagensOuZip, useColarImagem, useFoto } from "./fotos";
import { Andando, Cartao } from "./pecas";
import { usePrograma } from "./programa";
import s from "./anuncio.module.css";
import p from "./produto.module.css";
import z from "./facil.module.css";

/** As oito imagens em uma ida ao ChatGPT: copia um pedido, e todas voltam juntas. */
export function ImagensFacil({ aoSeguir }: { aoSeguir: () => void }) {
  const { oficina, anuncio, textos, andamento } = useMontagem(), noPlano = usePrograma() === "ligado";
  const entrada = useRef<HTMLInputElement>(null), [sobre, setSobre] = useState(false), [copiado, setCopiado] = useState(""), [semCopia, setSemCopia] = useState("");
  /** A que está sendo refeita: a próxima imagem que chegar entra no lugar dela. */
  const [lugar, setLugar] = useState<NumeroDaImagem | null>(null);
  const roteiros = Object.fromEntries(IMAGENS.map((i) => [i.n, anuncio.imagens[i.n].roteiro])) as Record<NumeroDaImagem, RoteiroDaImagem>;
  const faltam = IMAGENS.filter((i) => !anuncio.imagens[i.n].escolhida), semRoteiro = faltam.filter((i) => temBloqueio(conferirRoteiro(i.n, roteiros[i.n]))), fazer = faltam.filter((i) => !semRoteiro.includes(i));
  const escrevendo = ["escrever", "tudo"].some((t) => textos.rodando.includes(t) || textos.esperando.includes(t)), chegando = textos.rodando.includes("trazer") || textos.esperando.includes("trazer");
  const { produto } = anuncio, naImagem = { nome: produto.nome, descricaoVisual: produto.descricaoVisual, cores: produto.cores };

  async function copiar(texto: string, qual: string) {
    try { await navigator.clipboard.writeText(texto); setCopiado(qual); setSemCopia(""); } catch { setSemCopia(texto); }
  }
  async function aFoto() {
    try { await copiarFoto(anuncio.fotoPrincipal); setCopiado("foto"); } catch { await baixarFoto(anuncio.fotoPrincipal, "produto.jpg").then(() => setCopiado("baixada"), () => {}); }
  }
  function refazer(n: NumeroDaImagem) {
    setLugar(n);
    void copiar(montarPrompt({ n, produto: naImagem, roteiro: roteiros[n], estilo: anuncio.estilo }), `so:${n}`);
  }
  const trazer = (arquivos: File[]) => { if (!arquivos.length || chegando || escrevendo) return; oficina.trazerImagens(arquivos, lugar ?? undefined); setLugar(null); };
  useColarImagem(trazer);

  if (escrevendo) return <Cartao titulo="Acertando o texto com o que você corrigiu"><Andando texto="Escrevendo de novo…" desde={andamento.desde.escrever ?? andamento.desde.tudo} costuma={70} /></Cartao>;
  return (
    <>
      {andamento.falhas.escrever && <p className={s.falha} role="alert">O texto não foi refeito com o que você corrigiu. {andamento.falhas.escrever.texto} <button type="button" className="btn btn-ghost btn-xs" onClick={() => oficina.escrever()}>Tentar de novo</button></p>}
      <div className={s.duas}>
        <Cartao titulo={faltam.length === IMAGENS.length ? "1. Peça as imagens ao ChatGPT" : faltam.length ? `1. Peça ${faltam.length === 1 ? "a que falta" : `as ${faltam.length} que faltam`}` : "1. As oito estão aqui"} explica={faltam.length ? "Um pedido só faz todas, uma de cada vez." : undefined}>
          {fazer.length > 0 && (
            <>
              <ol className={s.colar}>
                <li><div><span className={s.botoes}><button type="button" className="btn btn-primary" onClick={() => void copiar(montarPedidoUnico({ produto: naImagem, estilo: anuncio.estilo, roteiros, quais: fazer.map((i) => i.n) }), "pedido")}>{copiado === "pedido" ? "Pedido copiado ✓" : "Copiar o pedido"}</button><a className="btn btn-ghost" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Abrir o ChatGPT ↗</a></span><p>Cole numa conversa nova. Não envie ainda.</p></div></li>
                <li><div><span className={s.botoes}><button type="button" className="btn btn-primary" onClick={() => void aFoto()}>{copiado === "foto" ? "Foto copiada ✓" : copiado === "baixada" ? "Foto baixada ✓" : "Copiar a foto"}</button></span><p>{copiado === "baixada" ? "Anexe a foto baixada na mesma mensagem e envie." : "Cole na mesma mensagem e envie."}</p></div></li>
                <li><div><p>Espere uns 10 minutos. Se ele parar no meio, escreva <b>continue</b>. No fim, {fazer.length > 1 ? <>baixe o arquivo <b>.zip</b> com todas</> : "baixe a imagem"}.</p></div></li>
              </ol>
              {semCopia && <textarea className={`inp ${s.area}`} readOnly value={semCopia} rows={6} aria-label="Pedido pra copiar à mão" onFocus={(e) => e.target.select()} />}
            </>
          )}
          {semRoteiro.length > 0 && <p className={s.ajuda}>{semRoteiro.some((i) => i.n === 5) ? "A 5 (medidas) ficou de fora do pedido: ainda não há medida confirmada no Produto." : `Fora do pedido, porque o texto precisa de ajuste: ${semRoteiro.map((i) => i.n).join(", ")}. Veja em “Todos os detalhes”.`}</p>}
          {!faltam.length && <p className={s.vazio}>Compare cada uma com a foto real. Não gostou de alguma? Toque em Refazer.</p>}
        </Cartao>
        <Cartao titulo="2. Traga todas de uma vez" explica={noPlano ? "O .zip do ChatGPT, ou as imagens soltas em qualquer ordem. A IA olha cada uma e põe no lugar certo." : "O .zip do ChatGPT, ou as imagens soltas. Se alguma cair no lugar errado, você troca."}>
          {lugar && <p className={s.ok}>{copiado === `so:${lugar}` ? "Pedido copiado. Cole no ChatGPT com a foto do produto. " : ""}A próxima imagem entra no lugar da <b>{lugar}</b>. <button type="button" className="btn btn-quiet btn-xs" onClick={() => setLugar(null)}>Cancelar</button></p>}
          {chegando ? <Andando texto={noPlano ? "Olhando as imagens e pondo em ordem…" : "Guardando as imagens…"} desde={andamento.desde.trazer} costuma={40} /> : (
            <div className={p.solta} data-sobre={sobre || undefined} onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)} onDrop={(e) => { e.preventDefault(); setSobre(false); trazer(imagensOuZip(e.dataTransfer.files)); }}>
              <input ref={entrada} type="file" accept={lugar ? "image/*" : "image/*,.zip,application/zip"} multiple={!lugar} className={s.soLeitor} tabIndex={-1} aria-label="Imagens do anúncio" onChange={(e) => { trazer(imagensOuZip(e.target.files)); e.target.value = ""; }} />
              <button type="button" className="btn btn-primary" onClick={() => entrada.current?.click()}>{lugar ? `Escolher a imagem ${lugar}` : "Escolher o arquivo"}</button>
              <span className={`${s.ajuda} ${s.soComMouse}`}>ou arraste pra cá</span>
            </div>
          )}
          {Boolean(andamento.repetidas) && !chegando && <p className={s.ok}>{andamento.repetidas === 1 ? "Veio uma imagem repetida, e ficou a melhor versão." : `Vieram ${andamento.repetidas} imagens repetidas, e ficou a melhor versão de cada.`}</p>}
          {andamento.falhas.trazer && !chegando && <p className={s.falha} role="alert">{andamento.falhas.trazer.texto}</p>}
        </Cartao>
      </div>
      <ol className={z.grade} data-vazia={faltam.length === IMAGENS.length || undefined} aria-label="As oito imagens, na ordem do anúncio">
        {IMAGENS.map((t) => <NaGrade key={t.n} tipo={t} travado={chegando} aoRefazer={() => refazer(t.n)} />)}
      </ol>
      <div className={s.rodape}>
        <span className={s.rodapeTexto}>{faltam.length === IMAGENS.length ? "A primeira é a que aparece na busca." : faltam.length ? <><b>{faltam.length === 1 ? "Falta 1 imagem." : `Faltam ${faltam.length} imagens.`}</b> {faltam.some((i) => i.n === 1) ? "Sem a capa não dá pra publicar." : "Dá pra publicar assim, mas vende menos."}</> : <b>As oito imagens estão no lugar.</b>}</span>
        <button type="button" className={`btn ${faltam.length ? "btn-ghost" : "btn-primary"}`} onClick={aoSeguir}>Continuar ›</button>
      </div>
    </>
  );
}

function NaGrade({ tipo, travado, aoRefazer }: { tipo: TipoDeImagem; travado: boolean; aoRefazer: () => void }) {
  const { oficina, anuncio, andamento, conferencia } = useMontagem(), { escolhida } = anuncio.imagens[tipo.n], { url } = useFoto(escolhida);
  const nota = andamento.notas[escolhida] ?? conferencia.passos.imagens.find((a) => a.codigo.endsWith(`_${tipo.n}`))?.texto;
  return (
    <li className={z.item} data-confira={(escolhida && nota) || undefined}>
      <span className={z.quadro}>
        {url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={url} alt={`Imagem ${tipo.n}: ${tipo.nome}`} />
          : <span aria-hidden="true">{tipo.n}</span>}
      </span>
      <b>{tipo.n}. {tipo.nome}</b>
      {escolhida ? (
        <>
          {nota && <small>{nota}</small>}
          <span className={z.acoes}>
            <select className="inp" aria-label={`Lugar da imagem ${tipo.n}`} disabled={travado} value={tipo.n} onChange={(e) => oficina.trocarLugar(tipo.n, Number(e.target.value) as NumeroDaImagem)}>{IMAGENS.map((i) => <option key={i.n} value={i.n}>{i.n === tipo.n ? "Trocar de lugar" : `Pôr na ${i.n}. ${i.nome}`}</option>)}</select>
            <button type="button" className="btn btn-quiet btn-xs" disabled={travado} onClick={aoRefazer}>Refazer</button>
          </span>
        </>
      ) : <small>{tipo.objetivo}</small>}
    </li>
  );
}
