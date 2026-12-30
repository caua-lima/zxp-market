"use client";

import { useState, type ReactNode } from "react";
import type { Esquema } from "@/lib/domain/anuncio/esquema";
import type { TarefaDeTexto } from "./oficina";
import { useMontagem } from "./contexto";
import { AVISO_DO_PROGRAMA } from "@/lib/domain/anuncio/programa";
import { SaidaDoPlano, UsandoOPlano } from "./LigarPlano";
import { PeloChatGPT } from "./PeloChatGPT";
import { useAutomatico } from "./programa";
import { Andando } from "./pecas";
import s from "./anuncio.module.css";

/** Onde a caixa deste trabalho está na tela, pro rodapé levar até ela. */
export const idDaAcao = (tarefa: TarefaDeTexto) => `ia-${tarefa.replace(":", "-")}`;

/**
 * Um trabalho da IA, pelos três caminhos.
 *
 * Com o programa do ChatGPT ou a chave da OpenAI ligados, um botão faz tudo. Sem
 * eles, o mesmo pedido é copiado pro ChatGPT que a pessoa já paga e a resposta
 * volta colada: o resultado passa pelas mesmas travas.
 */
export function AcaoDaIA({ tarefa, titulo, texto, rotulo, andando, costuma, falta, aoRodar, copiar, semFotos, fotosDoPedido, compacta, feita, children }: {
  tarefa: TarefaDeTexto;
  titulo: string; texto?: ReactNode; rotulo: string;
  andando: string; costuma: number;
  /** O que impede de começar ("Ponha uma foto antes"). */
  falta?: string;
  aoRodar: () => void;
  copiar: { pedido: () => string; esquema: Esquema; aoColar: (resposta: unknown) => string | null; deuCerto: string };
  /** O pedido é só texto: copiando e colando, não pede pra anexar foto. */
  semFotos?: boolean;
  /** Quais fotos anexar, se não são as reais do produto. */
  fotosDoPedido?: readonly string[];
  compacta?: boolean;
  /** Já foi feito: repetir vira opção, não o próximo passo. */
  feita?: boolean;
  children?: ReactNode;
}) {
  const { anuncio, ia, textos, andamento, ligarIA, manual: aberto, abrirManual } = useMontagem();
  const fotos = fotosDoPedido ?? (semFotos ? [] : [anuncio.fotoPrincipal, ...anuncio.fotos.map((f) => f.id).filter((f) => f !== anuncio.fotoPrincipal)].filter(Boolean).slice(0, 3));
  const manual = aberto === tarefa, [recebido, setRecebido] = useState(false);
  const rodando = textos.rodando.includes(tarefa) || textos.esperando.includes(tarefa);
  const falha = andamento.falhas[tarefa];
  const { automatico, plano } = useAutomatico(ia), semAutomatico = !automatico, noPlano = plano === "ligado", aviso = AVISO_DO_PROGRAMA[plano];

  return (
    <div id={idDaAcao(tarefa)} className={`${s.ia} ${compacta ? s.iaCompacta : ""}`}>
      <div className={s.iaLinha}>
        <div className={s.iaTexto}>
          <p className={s.iaTitulo}>{titulo}</p>
          {texto && <p className={s.explica}>{texto}</p>}
        </div>
        {!rodando && (
          <div className={s.botoes}>
            {!semAutomatico && <button type="button" className={`btn ${feita ? "btn-ghost" : "btn-primary"}`} onClick={() => { setRecebido(false); aoRodar(); }} disabled={Boolean(falta)} title={falta}>{rotulo}</button>}
            <button type="button" className={`btn ${semAutomatico && !feita ? "btn-primary" : "btn-ghost"}`} aria-expanded={manual} disabled={Boolean(falta)} title={falta} onClick={() => { setRecebido(false); abrirManual(manual ? "" : tarefa); }}>
              {semAutomatico ? `${rotulo} pelo ChatGPT` : noPlano ? "Copiar e colar" : "Fazer pelo ChatGPT"}
            </button>
            {semAutomatico && !aviso && ligarIA && !compacta && !feita && <button type="button" className="btn btn-quiet btn-sm" onClick={ligarIA}>Fazer o Dash gerar sozinho</button>}
          </div>
        )}
      </div>
      {aviso && !rodando && !compacta && !feita && (
        <p className={s.vazio}>{aviso} {ia.ligada ? "Por enquanto sai pela chave, que é cobrada." : "Por enquanto, dá pra copiar e colar."} {ligarIA && <button type="button" className="btn btn-ghost btn-xs" onClick={ligarIA}>Resolver</button>}</p>
      )}
      {noPlano && !compacta && <UsandoOPlano />}
      {recebido && !rodando && <p className={s.ok} role="status">{copiar.deuCerto}</p>}
      {children}
      {falta && !rodando && <p className={s.vazio}>{falta}</p>}
      {rodando && <Andando texto={textos.esperando.includes(tarefa) ? "Na fila…" : andando} desde={andamento.desde[tarefa]} costuma={costuma} />}
      {rodando && noPlano && <p className={s.plano}>Deixe esta aba do Dash aberta até terminar.</p>}
      {falha && !rodando && <p className={s.falha} role="alert">{falha.texto} <SaidaDoPlano codigo={falha.codigo} /></p>}
      {manual && !rodando && !falta && <PeloChatGPT {...copiar} fotos={fotos} aoReceber={() => { setRecebido(true); abrirManual(""); }} aoFechar={() => abrirManual("")} />}
    </div>
  );
}
