"use client";

import { useEffect, useState } from "react";
import StatusBadge from "@/components/StatusBadge";
import { origemEmPalavras, type DadosDaDescricao } from "@/lib/domain/anuncio/achar-dados";
import { comoEntra, type Pergunta, type Resposta } from "@/lib/domain/anuncio/dados-que-faltam";
import type { Lacuna } from "@/lib/domain/anuncio/descricao";
import { soOlhandoOProduto } from "@/lib/domain/anuncio/nao-se-copia";
import { ESQUEMA_DA_PESQUISA, faltaPesquisar, pedidoDaPesquisa } from "@/lib/domain/anuncio/pesquisa-web";
import { api, FalhaDaApi } from "./api";
import { SaidaDoPlano, UsandoOPlano } from "./LigarPlano";
import { PeloChatGPT } from "./PeloChatGPT";
import { peloPlano } from "./plano";
import { programa, usePrograma } from "./programa";
import { Andando, Campo } from "./pecas";
import s from "./anuncio.module.css";
import n from "./noar.module.css";

/**
 * Os dados que faltam na descrição, já procurados.
 *
 * Ao abrir, o Dash procura no Mercado Livre e, com o automático ligado (plano do
 * ChatGPT ou chave), na internet. O que achou já entra no texto, dizendo de onde
 * veio. A pessoa só confere: ela não tem como saber a espessura do plástico de cabeça.
 */

/** A procura continua com a janela fechada: abrir de novo espera a mesma, sem pagar outra. */
const andamento = new Map<string, Promise<DadosDaDescricao>>();
function umaSo(chave: string, fazer: () => Promise<DadosDaDescricao>): Promise<DadosDaDescricao> {
  const ja = andamento.get(chave);
  if (ja) return ja;
  const nova = fazer(), acabou = () => { andamento.delete(chave); };
  andamento.set(chave, nova);
  nova.then(acabou, acabou);
  return nova;
}

export type Procura = {
  dados: DadosDaDescricao | null;
  /** Onde está procurando agora. */
  onde: "ml" | "internet" | "";
  erro: string; codigo: string;
  /** As perguntas que ainda valem uma pesquisa. */
  faltam: number[];
  parar: () => void; repetir: () => void;
  /** Pesquisa outra vez na internet o que a primeira não achou. */
  pesquisarDeNovo: () => void; receber: (d: DadosDaDescricao) => void;
};

export function useProcura(e: { ids: readonly string[]; irmaos: readonly string[]; titulo: string; texto: string; perguntas: readonly Pergunta[]; guardados: DadosDaDescricao | null; ligada: boolean }): Procura {
  const { titulo, texto } = e, ids = e.ids.join(","), irmaos = e.irmaos.join(",");
  const [dados, setDados] = useState(e.guardados), [falha, setFalha] = useState({ texto: "", codigo: "" }), [parou, setParou] = useState(false), [deNovo, setDeNovo] = useState(false);
  const faltam = faltaPesquisar(e.perguntas, dados?.dados ?? []);
  const onde = !e.perguntas.length || falha.texto || parou ? "" : !dados ? "ml" : e.ligada && (!dados.pesquisado || deNovo) && faltam.length ? "internet" : "";
  useEffect(() => {
    if (!onde) return;
    let vale = true;
    umaSo(`${onde}:${texto}`, () => (
      onde === "ml" || !dados ? api.noAr.procurarDados(ids.split(","), irmaos.split(",").filter(Boolean), texto)
        : programa.ligado() ? peloPlano.pesquisar({ titulo, texto, dados }) : api.noAr.pesquisarDados(titulo, texto)
    )).then((d) => { if (vale) { setDados(d); if (onde === "internet") setDeNovo(false); } }, (x: Error) => { if (vale) setFalha({ texto: x.message, codigo: x instanceof FalhaDaApi ? x.codigo : "" }); });
    return () => { vale = false; };
  }, [onde, ids, irmaos, titulo, texto, dados]);
  const semFalha = () => setFalha({ texto: "", codigo: "" });
  const outraVez = () => { semFalha(); setParou(false); };
  return { dados, onde, erro: falha.texto, codigo: falha.codigo, faltam, parar: () => setParou(true), repetir: outraVez, pesquisarDeNovo: () => { setDeNovo(true); outraVez(); }, receber: (d) => { semFalha(); setDados(d); } };
}

export function DadosQueFaltam({ lacunas, perguntas, procura, resposta, digitou, aoDigitar, titulo, texto, ligada }: {
  lacunas: readonly Lacuna[]; perguntas: readonly Pergunta[]; procura: Procura;
  resposta: (i: number) => Resposta | null; digitou: (i: number) => boolean;
  /** `undefined` volta pro valor que o Dash achou. */
  aoDigitar: (i: number, valor: string | undefined) => void;
  titulo: string; texto: string; ligada: boolean;
}) {
  const { dados, onde, erro } = procura, achados = dados?.dados ?? [], quantos = perguntas.filter((_, i) => achados[i]).length;
  const noPlano = usePrograma() === "ligado", aproximados = perguntas.some((_, i) => resposta(i)?.aproximado);

  return (
    <div className={n.bloco}>
      <h3 className={s.cartaoTitulo}>Dados que faltavam</h3>
      <p className={s.explica}>
        {onde ? "O comprador vê o [CONFIRMAR] escrito. O Dash está procurando cada dado pra você."
          : quantos === perguntas.length ? "O Dash achou e já pôs no texto. Confira antes de aplicar."
          : quantos > 0 ? `O Dash achou ${quantos} de ${perguntas.length} e já pôs no texto. O que ficar em branco sai da descrição, com a linha.`
          : "O comprador vê o [CONFIRMAR] escrito. O que ficar em branco sai da descrição, com a linha."}
        {aproximados && " Aproximado é o que não foi medido no seu produto: entra com \"aprox.\"."}
      </p>
      {onde && (
        <div className={s.coluna}>
          <Andando key={onde} texto={onde === "ml" ? "Procurando no Mercado Livre…" : noPlano ? "O seu ChatGPT está pesquisando na internet…" : "Pesquisando na internet…"} costuma={onde === "ml" ? 4 : 60} />
          {onde === "internet" && noPlano && <><UsandoOPlano /><p className={s.plano}>Pode fechar esta janela, mas deixe a aba do Dash aberta até terminar.</p></>}
          {onde === "internet" && <div className={s.botoes}><button type="button" className="btn btn-quiet btn-sm" onClick={procura.parar}>Não esperar</button></div>}
        </div>
      )}
      {erro && <p className={s.falha} role="alert">{erro} <SaidaDoPlano codigo={procura.codigo} /> <button type="button" className="btn btn-ghost btn-xs" onClick={procura.repetir}>Tentar de novo</button></p>}
      {!onde && dados && <Faltou perguntas={perguntas} procura={procura} dados={dados} vazios={procura.faltam.filter((i) => !resposta(i)?.valor.trim()).length} titulo={titulo} texto={texto} ligada={ligada} />}
      {perguntas.map((p, i) => {
        const r = resposta(i), achado = digitou(i) ? null : achados[i], { antes, depois } = lacunas[p.lacunas[0]];
        return (
          <Campo key={i} rotulo={p.rotulo} valor={r?.valor ?? ""} maximo={120} placeholder={onde ? "Procurando…" : undefined} aoMudar={(v) => aoDigitar(i, v)}
            aoLado={r?.aproximado ? <StatusBadge tom="atencao" icone="≈">Aproximado</StatusBadge> : digitou(i) && achados[i] ? <button type="button" className="btn btn-quiet btn-xs" onClick={() => aoDigitar(i, undefined)}>Usar o que o Dash achou</button> : undefined}
            ajuda={<>
              {achado && <span className={n.fonte}>{achado.link ? <a href={achado.link} target="_blank" rel="noreferrer">{origemEmPalavras(achado)} ↗</a> : origemEmPalavras(achado)}</span>}
              {r?.valor.trim() ? <span className={n.linha}>No texto: {antes} <b>{comoEntra(r.valor, r.aproximado, antes, depois)}</b> {depois}{p.lacunas.length > 1 && ` (e em mais ${p.lacunas.length - 1} lugar)`}</span> : !onde && <span className={n.linha}>{soOlhandoOProduto(p) && "Isto muda de um produto pra outro: olhe no seu. "}Em branco, a linha sai do texto.</span>}
            </>} />
        );
      })}
    </div>
  );
}

/** O que nem o Mercado Livre tem: o ChatGPT da pessoa pesquisa, e ela só cola a resposta. */
function Faltou({ perguntas, procura, dados, vazios, titulo, texto, ligada }: { perguntas: readonly Pergunta[]; procura: Procura; dados: DadosDaDescricao; vazios: number; titulo: string; texto: string; ligada: boolean }) {
  const [colando, setColando] = useState(false), noPlano = usePrograma() === "ligado";
  const pesquisou = dados.pesquisado > 0, soPacote = !vazios && !pesquisou && procura.faltam.some((i) => dados.dados[i]?.origem === "pacote");
  if (!vazios && !soPacote) return null;
  return (
    <div className={`${s.ia} ${s.iaCompacta}`}>
      <div className={s.iaLinha}>
        <div className={s.iaTexto}>
          <p className={s.iaTitulo}>{soPacote ? "Só achei o peso com a embalagem" : vazios === 1 ? "Falta achar um dado" : `Falta achar ${vazios} dados`}</p>
          <p className={s.explica}>{pesquisou ? "A pesquisa não achou uma página que diga. Se tiver o produto à mão, meça e preencha." : `O Mercado Livre não tem. O seu ChatGPT pesquisa na internet e traz o valor com o link da página.${ligada ? "" : " Com o automático ligado, o Dash pesquisa sozinho."}`}</p>
        </div>
        {!colando && <div className={s.botoes}><button type="button" className={`btn btn-sm ${pesquisou || soPacote ? "btn-ghost" : "btn-primary"}`} onClick={noPlano ? procura.pesquisarDeNovo : () => setColando(true)}>{pesquisou ? "Pesquisar de novo pelo ChatGPT" : "Pesquisar pelo ChatGPT"}</button></div>}
      </div>
      {colando && (
        <PeloChatGPT pedido={() => pedidoDaPesquisa({ titulo, texto, perguntas, dados })} esquema={ESQUEMA_DA_PESQUISA} aoReceber={() => setColando(false)} aoFechar={() => setColando(false)}
          aoColar={(r) => api.noAr.colarDados(texto, r).then((d) => { procura.receber(d); return null; }, (x: Error) => x.message)} />
      )}
    </div>
  );
}
